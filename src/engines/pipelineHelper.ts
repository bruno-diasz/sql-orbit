import type { ExecutionStage } from './types';

const NUMERIC_STR_RE = /^-?\d+(\.\d+)?$/;

function canonicalValue(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(Number(value.toFixed(6))) : String(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (NUMERIC_STR_RE.test(trimmed)) {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed)) {
        return String(Number(parsed.toFixed(6)));
      }
    }
    return trimmed;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Computes which sampled input rows were filtered out by comparing their
 * common projected column values against sampled output rows.
 */
export function computeRejectedSampleRows(
  sampleInputRows: Record<string, unknown>[],
  sampleOutputRows: Record<string, unknown>[],
): Record<string, unknown>[] {
  if (sampleInputRows.length === 0) return [];
  if (sampleOutputRows.length === 0) return sampleInputRows;

  const inputKeys = Object.keys(sampleInputRows[0]);
  const outputKeySet = new Set(Object.keys(sampleOutputRows[0]));
  const commonKeys = inputKeys.filter((k) => outputKeySet.has(k));

  if (commonKeys.length === 0) {
    // Fallback when projection renamed all columns: cannot safely prove rejection per row.
    return [];
  }

  const remainingCounts = new Map<string, number>();
  for (const outRow of sampleOutputRows) {
    const sig = commonKeys.map((k) => canonicalValue(outRow[k])).join('|::|');
    remainingCounts.set(sig, (remainingCounts.get(sig) ?? 0) + 1);
  }

  const rejected: Record<string, unknown>[] = [];
  for (const inRow of sampleInputRows) {
    const sig = commonKeys.map((k) => canonicalValue(inRow[k])).join('|::|');
    const available = remainingCounts.get(sig) ?? 0;
    if (available > 0) {
      remainingCounts.set(sig, available - 1);
    } else {
      rejected.push(inRow);
    }
  }

  return rejected;
}

export function getRowShortLabel(row: Record<string, unknown>): string {
  const preferredKeys = ['name', 'callsign', 'title', 'label', 'sector', 'id'];
  for (const key of preferredKeys) {
    if (key in row && row[key] !== null && row[key] !== undefined) {
      const text = String(row[key]);
      return text.length > 14 ? `${text.slice(0, 12)}..` : text;
    }
  }
  const firstKey = Object.keys(row)[0];
  if (!firstKey) return 'row';
  const text = String(row[firstKey] ?? 'NULL');
  return text.length > 14 ? `${text.slice(0, 12)}..` : text;
}

/**
 * Parses a live SQL draft while the player types so the engine room
 * dynamically attaches/detaches machines (FROM, JOIN, WHERE, GROUP BY, ORDER BY/LIMIT, SELECT)
 * in real time before execution.
 */
export function parseLiveDraftStages(
  query: string,
  defaultTable: string,
): ExecutionStage[] {
  const cleaned = query
    .replace(/--.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();

  const fromMatch = cleaned.match(/\bFROM\s+([a-zA-Z_][a-zA-Z0-9_]*)/i);
  const tableName = fromMatch?.[1] ?? defaultTable;

  const stages: ExecutionStage[] = [
    {
      type: 'from',
      label: `FROM ${tableName}`,
      inputRows: 0,
      outputRows: 0,
      sampleRows: [],
    },
  ];

  if (/\bJOIN\b/i.test(cleaned)) {
    stages.push({
      type: 'join',
      label: 'JOIN',
      inputRows: 0,
      outputRows: 0,
      sampleRows: [],
    });
  }

  if (/\bWHERE\b/i.test(cleaned)) {
    stages.push({
      type: 'where',
      label: 'WHERE',
      inputRows: 0,
      outputRows: 0,
      sampleRows: [],
    });
  }

  if (/\bGROUP\s+BY\b/i.test(cleaned)) {
    stages.push({
      type: 'group',
      label: 'GROUP BY',
      inputRows: 0,
      outputRows: 0,
      sampleRows: [],
    });
  }

  const hasOrder = /\bORDER\s+BY\b/i.test(cleaned);
  const hasLimit = /\bLIMIT\b/i.test(cleaned);
  if (hasOrder || hasLimit) {
    const parts: string[] = [];
    if (hasOrder) parts.push('ORDER BY');
    if (hasLimit) parts.push('LIMIT');
    stages.push({
      type: 'order',
      label: parts.join(' + '),
      inputRows: 0,
      outputRows: 0,
      sampleRows: [],
    });
  }

  stages.push({
    type: 'select',
    label: 'SELECT',
    inputRows: 0,
    outputRows: 0,
    sampleRows: [],
  });

  return stages;
}
