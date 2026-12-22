import type {
  QueryError,
  StarEvaluation,
  ValidationOptions,
  ValidationResult,
} from './types';

export interface ComparableResult {
  columns: string[];
  rows: unknown[][];
}

const DEFAULT_EPSILON = 1e-4;
const NUMERIC_STRING_RE = /^-?\d+(\.\d+)?$/;

function normalizeCellValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : String(value);
  }
  if (typeof value === 'bigint') {
    const asNumber = Number(value);
    return Number.isSafeInteger(asNumber) ? asNumber : value.toString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (NUMERIC_STRING_RE.test(trimmed)) {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
    return value;
  }
  return value;
}

function cellsEqual(a: unknown, b: unknown, epsilon: number): boolean {
  const normA = normalizeCellValue(a);
  const normB = normalizeCellValue(b);

  if (normA === null && normB === null) {
    return true;
  }
  if (normA === null || normB === null) {
    return false;
  }
  if (typeof normA === 'number' && typeof normB === 'number') {
    return Math.abs(normA - normB) <= epsilon;
  }
  if (Array.isArray(normA) && Array.isArray(normB)) {
    if (normA.length !== normB.length) return false;
    return normA.every((item, idx) => cellsEqual(item, normB[idx], epsilon));
  }
  if (typeof normA === 'object' && typeof normB === 'object') {
    return stableStringify(normA) === stableStringify(normB);
  }
  return normA === normB;
}

function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(record[k])}`).join(',')}}`;
}

function rowsEqual(a: unknown[], b: unknown[], epsilon: number): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!cellsEqual(a[i], b[i], epsilon)) {
      return false;
    }
  }
  return true;
}

function exactCellKey(norm: unknown): string {
  if (norm === null) return 'n';
  if (typeof norm === 'boolean') return norm ? 'b:1' : 'b:0';
  if (typeof norm === 'number') return `num:${norm === 0 ? '0' : String(norm)}`;
  if (typeof norm === 'string') return `s:${JSON.stringify(norm)}`;
  if (Array.isArray(norm)) return `a:[${norm.map(exactCellKey).join(',')}]`;
  if (typeof norm === 'object') return `o:${stableStringify(norm)}`;
  return `u:${String(norm)}`;
}

function nonNumericCellKey(norm: unknown): string {
  if (typeof norm === 'number') return '#';
  if (Array.isArray(norm)) return `a:[${norm.map(nonNumericCellKey).join(',')}]`;
  return exactCellKey(norm);
}

function buildRowKey(normRow: unknown[], cellKeyFn: (cell: unknown) => string): string {
  return `${normRow.length}\x1f${normRow.map(cellKeyFn).join('\x1f')}`;
}

function normalizedCellsEqual(normA: unknown, normB: unknown, epsilon: number): boolean {
  if (normA === null && normB === null) return true;
  if (normA === null || normB === null) return false;
  if (typeof normA === 'number' && typeof normB === 'number') {
    return Math.abs(normA - normB) <= epsilon;
  }
  if (Array.isArray(normA) && Array.isArray(normB)) {
    if (normA.length !== normB.length) return false;
    for (let i = 0; i < normA.length; i += 1) {
      if (!normalizedCellsEqual(normA[i], normB[i], epsilon)) return false;
    }
    return true;
  }
  if (typeof normA === 'object' && typeof normB === 'object') {
    return stableStringify(normA) === stableStringify(normB);
  }
  return normA === normB;
}

function normalizedRowsEqual(normA: unknown[], normB: unknown[], epsilon: number): boolean {
  if (normA.length !== normB.length) return false;
  for (let i = 0; i < normA.length; i += 1) {
    if (!normalizedCellsEqual(normA[i], normB[i], epsilon)) return false;
  }
  return true;
}

const BUCKET_LINEAR_THRESHOLD = 32;
const MAX_SAFE_SCALED_BUCKET = 1e14;

function pickBestNumericColumn(
  groupIndices: number[],
  normExpected: unknown[][],
  bucketSize: number,
): number {
  const sampleRow = normExpected[groupIndices[0]];
  if (!sampleRow) return -1;

  const numericCols: number[] = [];
  for (let col = 0; col < sampleRow.length; col += 1) {
    if (typeof sampleRow[col] === 'number') {
      numericCols.push(col);
    }
  }
  if (numericCols.length === 0) return -1;
  if (numericCols.length === 1) return numericCols[0];

  const sampleSize = Math.min(groupIndices.length, 32);
  let bestCol = numericCols[0];
  let bestCardinality = -1;

  for (const col of numericCols) {
    const seen = new Set<number>();
    for (let i = 0; i < sampleSize; i += 1) {
      const val = normExpected[groupIndices[i]][col];
      if (typeof val === 'number') {
        const scaled = val / bucketSize;
        if (Number.isFinite(scaled) && Math.abs(scaled) <= MAX_SAFE_SCALED_BUCKET) {
          seen.add(Math.floor(scaled));
        }
      }
    }
    if (seen.size > bestCardinality) {
      bestCardinality = seen.size;
      bestCol = col;
    }
  }

  return bestCol;
}

function computeRowDiff(
  actualRows: unknown[][],
  expectedRows: unknown[][],
  epsilon: number,
): { missingRows: unknown[][]; extraRows: unknown[][] } {
  const normActual = actualRows.map((row) => row.map(normalizeCellValue));
  const normExpected = expectedRows.map((row) => row.map(normalizeCellValue));

  const matchedActual = new Array<boolean>(actualRows.length).fill(false);
  const matchedExpected = new Array<boolean>(expectedRows.length).fill(false);

  const exactBuckets = new Map<string, number[]>();
  for (let j = 0; j < normExpected.length; j += 1) {
    const key = buildRowKey(normExpected[j], exactCellKey);
    const list = exactBuckets.get(key);
    if (list) {
      list.push(j);
    } else {
      exactBuckets.set(key, [j]);
    }
  }

  const unmatchedActualIndices: number[] = [];
  for (let i = 0; i < normActual.length; i += 1) {
    const key = buildRowKey(normActual[i], exactCellKey);
    const list = exactBuckets.get(key);
    if (list && list.length > 0) {
      const expectedIdx = list.pop()!;
      matchedActual[i] = true;
      matchedExpected[expectedIdx] = true;
    } else {
      unmatchedActualIndices.push(i);
    }
  }

  if (unmatchedActualIndices.length > 0 && epsilon > 0) {
    const expectedByNonNumeric = new Map<string, number[]>();
    for (let j = 0; j < normExpected.length; j += 1) {
      if (matchedExpected[j]) continue;
      const key = buildRowKey(normExpected[j], nonNumericCellKey);
      const list = expectedByNonNumeric.get(key);
      if (list) {
        list.push(j);
      } else {
        expectedByNonNumeric.set(key, [j]);
      }
    }

    if (expectedByNonNumeric.size > 0) {
      const bucketSize = epsilon * 2;
      const numericGroupCache = new Map<
        string,
        {
          col: number;
          buckets: Map<number, number[]>;
          unsafe: number[];
        }
      >();

      const matchAgainstList = (actualIdx: number, list: number[]): boolean => {
        const aRow = normActual[actualIdx];
        for (let k = list.length - 1; k >= 0; k -= 1) {
          const expectedIdx = list[k];
          if (matchedExpected[expectedIdx]) {
            list[k] = list[list.length - 1];
            list.pop();
            continue;
          }
          if (normalizedRowsEqual(aRow, normExpected[expectedIdx], epsilon)) {
            matchedActual[actualIdx] = true;
            matchedExpected[expectedIdx] = true;
            list[k] = list[list.length - 1];
            list.pop();
            return true;
          }
        }
        return false;
      };

      for (const actualIdx of unmatchedActualIndices) {
        const aRow = normActual[actualIdx];
        const key = buildRowKey(aRow, nonNumericCellKey);
        const group = expectedByNonNumeric.get(key);
        if (!group || group.length === 0) continue;

        if (group.length <= BUCKET_LINEAR_THRESHOLD) {
          matchAgainstList(actualIdx, group);
          continue;
        }

        let index = numericGroupCache.get(key);
        if (!index) {
          const col = pickBestNumericColumn(group, normExpected, bucketSize);
          const buckets = new Map<number, number[]>();
          const unsafe: number[] = [];
          if (col >= 0) {
            for (const expectedIdx of group) {
              const val = normExpected[expectedIdx][col];
              if (typeof val === 'number') {
                const scaled = val / bucketSize;
                if (Number.isFinite(scaled) && Math.abs(scaled) <= MAX_SAFE_SCALED_BUCKET) {
                  const bucketId = Math.floor(scaled);
                  const bucket = buckets.get(bucketId);
                  if (bucket) {
                    bucket.push(expectedIdx);
                  } else {
                    buckets.set(bucketId, [expectedIdx]);
                  }
                  continue;
                }
              }
              unsafe.push(expectedIdx);
            }
          }
          index = { col, buckets, unsafe };
          numericGroupCache.set(key, index);
        }

        if (index.col < 0) {
          matchAgainstList(actualIdx, group);
          continue;
        }

        const actualVal = aRow[index.col];
        if (typeof actualVal === 'number') {
          const scaled = actualVal / bucketSize;
          if (Number.isFinite(scaled) && Math.abs(scaled) <= MAX_SAFE_SCALED_BUCKET) {
            const center = Math.floor(scaled);
            let matched = false;
            for (let delta = -1; delta <= 1 && !matched; delta += 1) {
              const bucket = index.buckets.get(center + delta);
              if (bucket && bucket.length > 0) {
                matched = matchAgainstList(actualIdx, bucket);
              }
            }
            if (!matched && index.unsafe.length > 0) {
              matchAgainstList(actualIdx, index.unsafe);
            }
            continue;
          }
        }

        matchAgainstList(actualIdx, group);
      }
    }
  }

  const missingRows = expectedRows.filter((_, idx) => !matchedExpected[idx]);
  const extraRows = actualRows.filter((_, idx) => !matchedActual[idx]);
  return { missingRows, extraRows };
}

export function compareQueryResults(
  actual: ComparableResult,
  expected: ComparableResult,
  options: ValidationOptions = {},
): ValidationResult {
  const epsilon = options.epsilon ?? DEFAULT_EPSILON;
  const orderMatters = options.orderMatters ?? false;
  const requireExactColumnNames = options.requireExactColumnNames ?? false;

  if (actual.columns.length !== expected.columns.length) {
    return {
      passed: false,
      reason: 'column_count_mismatch',
      messagePtBr: `Esperava ${expected.columns.length} coluna(s), mas sua consulta retornou ${actual.columns.length}.`,
      missingRows: expected.rows,
      extraRows: actual.rows,
      expectedRowCount: expected.rows.length,
      actualRowCount: actual.rows.length,
      usedHiddenSeed: false,
    };
  }

  if (requireExactColumnNames) {
    const mismatchIdx = expected.columns.findIndex(
      (col, idx) => col.toLowerCase() !== (actual.columns[idx] ?? '').toLowerCase(),
    );
    if (mismatchIdx >= 0) {
      return {
        passed: false,
        reason: 'column_name_mismatch',
        messagePtBr: `A coluna ${mismatchIdx + 1} deveria se chamar "${expected.columns[mismatchIdx]}", mas retornou "${actual.columns[mismatchIdx]}".`,
        missingRows: [],
        extraRows: [],
        expectedRowCount: expected.rows.length,
        actualRowCount: actual.rows.length,
        usedHiddenSeed: false,
      };
    }
  }

  const { missingRows, extraRows } = computeRowDiff(actual.rows, expected.rows, epsilon);

  if (missingRows.length > 0 || extraRows.length > 0) {
    if (
      actual.columns.length === 2 &&
      actual.rows.length === expected.rows.length &&
      missingRows.length > 0
    ) {
      const swapped = actual.rows.map((r) => [r[1], r[0]]);
      const swappedDiff = computeRowDiff(swapped, expected.rows, epsilon);
      if (swappedDiff.missingRows.length === 0 && swappedDiff.extraRows.length === 0) {
        return {
          passed: false,
          reason: 'row_mismatch',
          messagePtBr:
            'Os valores parecem certos, mas a ordem das colunas está invertida. Revise a ordem dos campos no SELECT.',
          missingRows,
          extraRows,
          expectedRowCount: expected.rows.length,
          actualRowCount: actual.rows.length,
          usedHiddenSeed: false,
        };
      }
    }

    const parts: string[] = [];
    if (missingRows.length > 0) {
      parts.push(`faltam ${missingRows.length} linha(s) esperada(s)`);
    }
    if (extraRows.length > 0) {
      parts.push(`há ${extraRows.length} linha(s) fora do esperado`);
    }
    return {
      passed: false,
      reason: 'row_mismatch',
      messagePtBr: `Resultado divergente: ${parts.join(' e ')}.`,
      missingRows,
      extraRows,
      expectedRowCount: expected.rows.length,
      actualRowCount: actual.rows.length,
      usedHiddenSeed: false,
    };
  }

  if (orderMatters) {
    for (let i = 0; i < expected.rows.length; i += 1) {
      if (!rowsEqual(actual.rows[i], expected.rows[i], epsilon)) {
        return {
          passed: false,
          reason: 'order_mismatch',
          messagePtBr:
            'As linhas estão corretas, mas a ordem diverge do objetivo. Confira o ORDER BY.',
          missingRows: [],
          extraRows: [],
          expectedRowCount: expected.rows.length,
          actualRowCount: actual.rows.length,
          usedHiddenSeed: false,
        };
      }
    }
  }

  return {
    passed: true,
    messagePtBr: 'Telemetria validada. Os dados entregues batem com o objetivo do módulo.',
    missingRows: [],
    extraRows: [],
    expectedRowCount: expected.rows.length,
    actualRowCount: actual.rows.length,
    usedHiddenSeed: false,
  };
}

interface PgErrorLike {
  code?: string;
  message?: string;
  position?: string;
}

export function translatePgError(err: unknown): QueryError {
  const pgErr = (typeof err === 'object' && err !== null ? err : {}) as PgErrorLike;
  const rawMessage =
    typeof pgErr.message === 'string' && pgErr.message.length > 0
      ? pgErr.message
      : String(err);
  const code = typeof pgErr.code === 'string' ? pgErr.code : undefined;

  if (code === '42P01' || /relation ".*" does not exist/i.test(rawMessage)) {
    const match = rawMessage.match(/relation "([^"]+)" does not exist/i);
    const tableName = match?.[1] ?? 'informada';
    return {
      code,
      message: rawMessage,
      friendlyHintPtBr: `A tabela "${tableName}" não existe neste módulo. Confira o nome exato no painel de Schema ao lado.`,
    };
  }

  if (code === '42702' || /column reference ".*" is ambiguous/i.test(rawMessage)) {
    return {
      code,
      message: rawMessage,
      friendlyHintPtBr:
        'A coluna aparece em mais de uma tabela do JOIN. Especifique a tabela antes do nome (ex.: tabela.id).',
    };
  }

  if (code === '22P02' || /invalid input syntax for type/i.test(rawMessage)) {
    return {
      code,
      message: rawMessage,
      friendlyHintPtBr:
        'Tipo de dado inválido na comparação. Números não levam aspas e booleanos usam true ou false.',
    };
  }

  if (code === '42703' || /column .* does not exist/i.test(rawMessage)) {
    const match = rawMessage.match(/column "?([^"\s]+)"? does not exist/i);
    const columnName = match?.[1] ?? 'informada';
    return {
      code,
      message: rawMessage,
      friendlyHintPtBr: `A coluna "${columnName}" não foi encontrada. Confira a grafia nas abas Entrada ou Schema.`,
    };
  }

  if (code === '42601' || /syntax error/i.test(rawMessage)) {
    const nearMatch = rawMessage.match(/at or near "([^"]+)"/i);
    const near = nearMatch?.[1];
    return {
      code,
      message: rawMessage,
      friendlyHintPtBr: near
        ? `Erro de sintaxe perto de "${near}". Revise vírgulas, aspas simples e a ordem das cláusulas SQL.`
        : 'Erro de sintaxe SQL. Revise vírgulas, aspas simples e a ordem das cláusulas (SELECT, FROM, WHERE, ORDER BY, LIMIT).',
    };
  }

  if (code === '57014' || /statement timeout|canceling statement due to/i.test(rawMessage)) {
    return {
      code: code ?? '57014',
      message: rawMessage,
      friendlyHintPtBr:
        'A consulta ultrapassou o limite de 2 segundos e foi interrompida por segurança. Verifique se há algum JOIN sem condição ON.',
    };
  }

  if (code === '42803') {
    return {
      code,
      message: rawMessage,
      friendlyHintPtBr:
        'Uma coluna selecionada precisa aparecer no GROUP BY ou dentro de uma função de agregação (COUNT, SUM, AVG).',
    };
  }

  if (code === '42883') {
    return {
      code,
      message: rawMessage,
      friendlyHintPtBr:
        'Operador ou função incompatível com o tipo de dado. Textos usam aspas simples (\'valor\') e números não usam aspas.',
    };
  }

  return {
    code,
    message: rawMessage,
    friendlyHintPtBr:
      'Não foi possível executar esta consulta. Confira o detalhe técnico abaixo e revise a instrução SQL.',
  };
}

export interface StarCalcOptions {
  requiresIndex?: boolean;
  usesIndex?: boolean;
  expectsAllColumns?: boolean;
}

const SELECT_STAR_RE = /\bSELECT\s+(?:(?:DISTINCT|ALL)\s+)?(?:"?\w+"?\.)?\*/i;

function stripSqlCommentsAndStrings(sql: string): string {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/'(?:''|[^'])*'/g, "''")
    .trim();
}

function skipWhitespace(sql: string, index: number): number {
  let i = index;
  while (i < sql.length && /\s/.test(sql[i])) i += 1;
  return i;
}

function findMatchingParen(sql: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < sql.length; i += 1) {
    if (sql[i] === '(') depth += 1;
    else if (sql[i] === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function readSqlIdentifier(sql: string, index: number): { name: string; nextIndex: number } | null {
  const i = skipWhitespace(sql, index);
  if (i >= sql.length) return null;
  if (sql[i] === '"') {
    const end = sql.indexOf('"', i + 1);
    if (end === -1) return null;
    return { name: sql.slice(i + 1, end).toLowerCase(), nextIndex: end + 1 };
  }
  const match = sql.slice(i).match(/^[A-Za-z_][A-Za-z0-9_$]*/);
  if (!match) return null;
  return { name: match[0].toLowerCase(), nextIndex: i + match[0].length };
}

function readRelationRef(segment: string): string | null {
  const trimmed = segment
    .trim()
    .replace(/^(?:ONLY|LATERAL)\s+/i, '')
    .trim();
  if (!trimmed) return null;

  const first = readSqlIdentifier(trimmed, 0);
  if (!first) return null;
  const afterFirst = skipWhitespace(trimmed, first.nextIndex);
  if (trimmed[afterFirst] === '.' || trimmed[afterFirst] === '(') {
    // Schema-qualified relation or table-valued function cannot be a declared CTE.
    return null;
  }
  return first.name;
}

function hasDisallowedSelectStar(query: string): boolean {
  const cleaned = stripSqlCommentsAndStrings(query);
  if (!SELECT_STAR_RE.test(cleaned)) {
    return false;
  }

  const withMatch = cleaned.match(/^WITH(?:\s+RECURSIVE)?\b/i);
  if (!withMatch) {
    return true;
  }

  const cteNames = new Set<string>();
  let pos = withMatch[0].length;

  while (pos < cleaned.length) {
    const ident = readSqlIdentifier(cleaned, pos);
    if (!ident) return true;
    pos = skipWhitespace(cleaned, ident.nextIndex);

    if (cleaned[pos] === '(') {
      const colClose = findMatchingParen(cleaned, pos);
      if (colClose === -1) return true;
      pos = skipWhitespace(cleaned, colClose + 1);
    }

    const asMatch = cleaned.slice(pos).match(/^AS(?:\s+(?:NOT\s+)?MATERIALIZED)?\b/i);
    if (!asMatch) return true;
    pos = skipWhitespace(cleaned, pos + asMatch[0].length);

    if (cleaned[pos] !== '(') return true;
    const bodyClose = findMatchingParen(cleaned, pos);
    if (bodyClose === -1) return true;

    const cteBody = cleaned.slice(pos + 1, bodyClose);
    if (SELECT_STAR_RE.test(cteBody)) {
      return true;
    }

    cteNames.add(ident.name);
    pos = skipWhitespace(cleaned, bodyClose + 1);

    if (cleaned[pos] === ',') {
      pos += 1;
      continue;
    }
    break;
  }

  if (cteNames.size === 0) {
    return true;
  }

  const mainQuery = cleaned.slice(pos).trim();
  let topLevelMain = '';
  let depth = 0;
  let nestedStart = -1;

  for (let i = 0; i < mainQuery.length; i += 1) {
    const ch = mainQuery[i];
    if (ch === '(') {
      if (depth === 0) {
        topLevelMain += '(';
        nestedStart = i + 1;
      }
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth < 0) return true;
      if (depth === 0) {
        const nested = mainQuery.slice(nestedStart, i);
        if (SELECT_STAR_RE.test(nested)) {
          return true;
        }
        topLevelMain += ')';
        nestedStart = -1;
      }
    } else if (depth === 0) {
      topLevelMain += ch;
    }
  }

  if (depth !== 0) {
    return true;
  }

  const branches = topLevelMain.split(/\b(?:UNION|INTERSECT|EXCEPT)(?:\s+(?:ALL|DISTINCT))?\b/i);
  for (const branch of branches) {
    if (!SELECT_STAR_RE.test(branch)) continue;

    const fromMatch = branch.match(
      /\bFROM\b([\s\S]*?)(?=\b(?:WHERE|GROUP\s+BY|HAVING|WINDOW|ORDER\s+BY|LIMIT|OFFSET|FETCH)\b|;|$)/i,
    );
    if (!fromMatch) return true;

    const fromClause = fromMatch[1];
    const relationSegments = fromClause.split(
      /,|\b(?:(?:INNER|LEFT|RIGHT|FULL|CROSS|NATURAL)(?:\s+OUTER)?\s+)?JOIN\b/i,
    );
    if (relationSegments.length === 0) return true;

    for (const seg of relationSegments) {
      const ref = readRelationRef(seg);
      if (!ref || !cteNames.has(ref)) {
        return true;
      }
    }
  }

  return false;
}

export function calculateLevelStars(
  query: string,
  revealedHints: number,
  totalHints: number,
  options: StarCalcOptions = {},
): StarEvaluation {
  if (totalHints > 0 && revealedHints >= totalHints) {
    return {
      stars: 1,
      reasonPtBr:
        '1 estrela: setor energizado usando a dica final. Rejogue sem abrir o gabarito para subir a classificação.',
    };
  }

  if (totalHints >= 3 && revealedHints === totalHints - 1) {
    return {
      stars: 2,
      reasonPtBr:
        '2 estrelas: concluído com ajuda da dica de colunas. Rejogue usando no máximo 1 dica para alcançar 3 estrelas.',
    };
  }

  const usesSelectStar = !options.expectsAllColumns && hasDisallowedSelectStar(query);
  if (usesSelectStar) {
    return {
      stars: 2,
      reasonPtBr:
        '2 estrelas: concluído sem gabarito. Evite SELECT * e projete apenas as colunas pedidas para ganhar 3 estrelas.',
    };
  }

  if (options.requiresIndex && !options.usesIndex) {
    return {
      stars: 2,
      reasonPtBr:
        '2 estrelas: resultado correto, mas sem Index Scan. Otimize com índice para alcançar 3 estrelas.',
    };
  }

  return {
    stars: 3,
    reasonPtBr: '3 estrelas: engenharia impecável, consulta limpa e sem consulta ao gabarito.',
  };
}
