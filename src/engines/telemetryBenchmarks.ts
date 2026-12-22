import type { BonusContractDefinition } from './types';

export interface HistogramMetric {
  labelPtBr: string;
  unitLabel: string;
  playerValue: number;
  referenceValue: number;
  bins: number[];
  playerBinIndex: number;
  summaryPtBr: string;
}

export interface TelemetryComparison {
  tokenMetric: HistogramMetric;
  latencyMetric: HistogramMetric;
}

const TOKEN_BINS = [22, 54, 100, 78, 46, 26, 14];
const LATENCY_BINS = [38, 100, 82, 48, 28, 18, 12];
const REFERENCE_LATENCY_MS = 5;

const SQL_RESERVED_AFTER_TABLE = new Set([
  'WHERE',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'CROSS',
  'NATURAL',
  'ON',
  'USING',
  'GROUP',
  'ORDER',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'UNION',
  'INTERSECT',
  'EXCEPT',
  'SET',
  'VALUES',
  'INTO',
  'SELECT',
  'FROM',
  'WITH',
  'AS',
  'AND',
  'OR',
  'NOT',
  'WINDOW',
  'FETCH',
  'FOR',
  'LATERAL',
  'RETURNING',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
]);

const MULTI_CHAR_OPERATORS = ['->>', '->', '<=', '>=', '<>', '!=', '@>'];
const SINGLE_CHAR_TOKENS = new Set(['*', ',', '(', ')', '=', '<', '>', '+', '-', '/', '.']);

function isIdentStart(ch: string): boolean {
  return /[a-zA-Z_]/.test(ch);
}

function isIdentPart(ch: string): boolean {
  return /[a-zA-Z0-9_]/.test(ch);
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

export function stripCommentsAndStrings(sql: string): string {
  let out = '';
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (ch === '-' && next === '-') {
      i += 2;
      while (i < sql.length && sql[i] !== '\n') {
        i += 1;
      }
      out += ' ';
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) {
        i += 1;
      }
      i += i < sql.length ? 2 : 0;
      out += ' ';
      continue;
    }

    if (ch === "'") {
      i += 1;
      while (i < sql.length) {
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      out += ' ';
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

export function countSqlTokens(sql: string): number {
  let count = 0;
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (/\s/.test(ch) || ch === ';') {
      i += 1;
      continue;
    }

    if (ch === '-' && next === '-') {
      i += 2;
      while (i < sql.length && sql[i] !== '\n') {
        i += 1;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) {
        i += 1;
      }
      i += i < sql.length ? 2 : 0;
      continue;
    }

    if (ch === "'") {
      count += 1;
      i += 1;
      while (i < sql.length) {
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    const matchedMulti = MULTI_CHAR_OPERATORS.find((op) => sql.startsWith(op, i));
    if (matchedMulti) {
      count += 1;
      i += matchedMulti.length;
      continue;
    }

    if (isIdentStart(ch)) {
      count += 1;
      i += 1;
      while (i < sql.length && isIdentPart(sql[i])) {
        i += 1;
      }
      continue;
    }

    if (isDigit(ch)) {
      count += 1;
      i += 1;
      while (i < sql.length && isDigit(sql[i])) {
        i += 1;
      }
      if (sql[i] === '.' && i + 1 < sql.length && isDigit(sql[i + 1])) {
        i += 1;
        while (i < sql.length && isDigit(sql[i])) {
          i += 1;
        }
      }
      continue;
    }

    if (SINGLE_CHAR_TOKENS.has(ch)) {
      count += 1;
      i += 1;
      continue;
    }

    i += 1;
  }

  return count;
}

function splitTopLevelCommas(segment: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;

  for (let i = 0; i < segment.length; i += 1) {
    const ch = segment[i];
    if (ch === '(') {
      depth += 1;
    } else if (ch === ')' && depth > 0) {
      depth -= 1;
    } else if (ch === ',' && depth === 0) {
      parts.push(segment.slice(start, i));
      start = i + 1;
    }
  }

  parts.push(segment.slice(start));
  return parts;
}

function extractSelectProjection(stripped: string, afterSelectIndex: number): string {
  let depth = 0;
  let i = afterSelectIndex;

  while (i < stripped.length) {
    const ch = stripped[i];
    if (ch === '(') {
      depth += 1;
      i += 1;
      continue;
    }
    if (ch === ')') {
      if (depth === 0) {
        return stripped.slice(afterSelectIndex, i);
      }
      depth -= 1;
      i += 1;
      continue;
    }
    if (depth === 0 && ch === ';') {
      return stripped.slice(afterSelectIndex, i);
    }
    if (depth === 0 && isIdentStart(ch)) {
      let end = i + 1;
      while (end < stripped.length && isIdentPart(stripped[end])) {
        end += 1;
      }
      const word = stripped.slice(i, end).toUpperCase();
      if (word === 'FROM' || word === 'UNION' || word === 'INTERSECT' || word === 'EXCEPT') {
        return stripped.slice(afterSelectIndex, i);
      }
      i = end;
      continue;
    }
    i += 1;
  }

  return stripped.slice(afterSelectIndex);
}

function hasWildcardProjection(stripped: string): boolean {
  const selectRegex = /\bSELECT\b/gi;
  let match: RegExpExecArray | null;

  while ((match = selectRegex.exec(stripped)) !== null) {
    const rawProjection = extractSelectProjection(stripped, match.index + match[0].length);
    const sanitized = rawProjection
      .replace(/\bCOUNT\s*\(\s*\*\s*\)/gi, 'COUNT(1)')
      .replace(/^\s*DISTINCT\s+/i, '');

    const items = splitTopLevelCommas(sanitized);
    for (const item of items) {
      const trimmed = item.trim();
      if (/^(?:[a-zA-Z_][a-zA-Z0-9_]*\s*\.\s*)?\*(?:\s|$)/.test(trimmed)) {
        return true;
      }
    }
  }

  return false;
}

function hasProjectionAsAlias(stripped: string): boolean {
  const selectRegex = /\bSELECT\b/gi;
  let match: RegExpExecArray | null;

  while ((match = selectRegex.exec(stripped)) !== null) {
    const rawProjection = extractSelectProjection(stripped, match.index + match[0].length);
    if (/\bAS\s+[a-zA-Z_][a-zA-Z0-9_]*\b/i.test(rawProjection)) {
      return true;
    }
  }

  return false;
}

function hasDeclaredAndUsedTableAlias(stripped: string): boolean {
  if (!/\b[a-zA-Z_][a-zA-Z0-9_]*\.[a-zA-Z_][a-zA-Z0-9_]*\b/.test(stripped)) {
    return false;
  }

  const fromJoinRegex = /\b(?:FROM|JOIN)\b/gi;
  const declaredAliases: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = fromJoinRegex.exec(stripped)) !== null) {
    const tail = stripped.slice(match.index + match[0].length);
    const aliasMatch = /^\s+(?:[a-zA-Z_][a-zA-Z0-9_]*\.)?[a-zA-Z_][a-zA-Z0-9_]*(?:\s+AS)?\s+([a-zA-Z_][a-zA-Z0-9_]*)\b/i.exec(
      tail,
    );
    if (!aliasMatch) {
      continue;
    }
    const candidate = aliasMatch[1];
    if (!SQL_RESERVED_AFTER_TABLE.has(candidate.toUpperCase())) {
      declaredAliases.push(candidate);
    }
  }

  return declaredAliases.some((alias) =>
    new RegExp(`\\b${alias}\\s*\\.\\s*[a-zA-Z_][a-zA-Z0-9_]*\\b`, 'i').test(stripped),
  );
}

export function evaluateBonusContract(sql: string, contract?: BonusContractDefinition): boolean {
  if (!contract) {
    return false;
  }

  const stripped = stripCommentsAndStrings(sql);
  if (hasWildcardProjection(stripped)) {
    return false;
  }

  switch (contract.rule.kind) {
    case 'max_tokens': {
      const tokens = countSqlTokens(sql);
      return tokens > 0 && tokens <= contract.rule.maxTokens;
    }
    case 'require_cte':
      return /\bWITH\s+[a-zA-Z_][a-zA-Z0-9_]*\s+AS\s*\(/i.test(stripped);
    case 'require_table_alias':
      return hasDeclaredAndUsedTableAlias(stripped);
    case 'require_as_alias':
      return hasProjectionAsAlias(stripped);
    default:
      return false;
  }
}

function classifyTokenMetric(playerTokens: number, referenceTokens: number): {
  playerBinIndex: number;
  summaryPtBr: string;
} {
  const diff = playerTokens - referenceTokens;
  if (diff <= -2) {
    return { playerBinIndex: 0, summaryPtBr: 'Bem mais enxuta que a referência' };
  }
  if (diff === -1) {
    return { playerBinIndex: 1, summaryPtBr: 'Mais enxuta que a referência' };
  }
  if (diff === 0) {
    return { playerBinIndex: 2, summaryPtBr: 'No alvo de referência' };
  }
  if (diff <= 2) {
    return { playerBinIndex: 3, summaryPtBr: 'Boa concisão' };
  }
  if (diff <= 5) {
    return { playerBinIndex: 4, summaryPtBr: 'Ligeiramente verbosa' };
  }
  if (diff <= 9) {
    return { playerBinIndex: 5, summaryPtBr: 'Verbosidade acima da média' };
  }
  return { playerBinIndex: 6, summaryPtBr: 'Dá para enxugar bastante' };
}

function classifyLatencyMetric(safeMs: number): {
  playerBinIndex: number;
  summaryPtBr: string;
} {
  if (safeMs <= 2) {
    return { playerBinIndex: 0, summaryPtBr: 'Resposta imediata' };
  }
  if (safeMs <= 5) {
    return { playerBinIndex: 1, summaryPtBr: 'Resposta rápida' };
  }
  if (safeMs <= 9) {
    return { playerBinIndex: 2, summaryPtBr: 'Execução ágil' };
  }
  if (safeMs <= 15) {
    return { playerBinIndex: 3, summaryPtBr: 'Dentro do esperado' };
  }
  if (safeMs <= 25) {
    return { playerBinIndex: 4, summaryPtBr: 'Um pouco mais lenta' };
  }
  if (safeMs <= 40) {
    return { playerBinIndex: 5, summaryPtBr: 'Mais lenta nesta execução' };
  }
  return { playerBinIndex: 6, summaryPtBr: 'Bem mais lenta nesta execução' };
}

export function buildTelemetryComparison(
  playerQuery: string,
  referenceQuery: string,
  executionTimeMs: number,
): TelemetryComparison {
  const playerTokens = countSqlTokens(playerQuery);
  const referenceTokens = countSqlTokens(referenceQuery);
  const tokenClass = classifyTokenMetric(playerTokens, referenceTokens);

  const safeMs = Number(
    Math.max(0, Number.isFinite(executionTimeMs) ? executionTimeMs : 0).toFixed(1),
  );
  const latencyClass = classifyLatencyMetric(safeMs);

  return {
    tokenMetric: {
      labelPtBr: 'Concisão SQL',
      unitLabel: 'tokens',
      playerValue: playerTokens,
      referenceValue: referenceTokens,
      bins: [...TOKEN_BINS],
      playerBinIndex: tokenClass.playerBinIndex,
      summaryPtBr: tokenClass.summaryPtBr,
    },
    latencyMetric: {
      labelPtBr: 'Pulso de Execução',
      unitLabel: 'ms',
      playerValue: safeMs,
      referenceValue: REFERENCE_LATENCY_MS,
      bins: [...LATENCY_BINS],
      playerBinIndex: latencyClass.playerBinIndex,
      summaryPtBr: latencyClass.summaryPtBr,
    },
  };
}
