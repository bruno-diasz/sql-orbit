import { PGlite } from '@electric-sql/pglite';
import type {
  EngineExecutionResponse,
  ExecutionStage,
  LevelDefinition,
  PlanSummary,
  QueryResult,
  TablePreview,
  TableSchema,
  ValidationResult,
} from './types';
import { compareQueryResults, translatePgError } from './validator';
import { computeRejectedSampleRows } from './pipelineHelper';

type WorkerRequest =
  | { id: number; type: 'preload' }
  | { id: number; type: 'init'; seedSql: string; schemas?: TableSchema[] }
  | { id: number; type: 'execute'; query: string }
  | { id: number; type: 'executeAndValidate'; query: string; level: LevelDefinition }
  | { id: number; type: 'reset' };

type WorkerResponse =
  | { id: number; ok: true; payload: unknown }
  | { id: number; ok: false; error: string };

const PREVIEW_ROW_LIMIT = 200;
const SAMPLE_ROW_LIMIT = 12;
const STATEMENT_TIMEOUT_MS = 2000;

let dbInstance: PGlite | null = null;
let dbInitPromise: Promise<PGlite> | null = null;
let activeSeedSql = '';
let activeSchemas: TableSchema[] = [];

async function getDb(): Promise<PGlite> {
  if (dbInstance) return dbInstance;
  if (!dbInitPromise) {
    dbInitPromise = (async () => {
      try {
        const db = new PGlite();
        await db.waitReady;
        dbInstance = db;
        return db;
      } catch (err) {
        dbInitPromise = null;
        throw err;
      }
    })();
  }
  return dbInitPromise;
}

async function setupSchema(db: PGlite, schemaName: string, seedSql: string): Promise<void> {
  await db.exec(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE;`);
  await db.exec(`CREATE SCHEMA ${schemaName};`);
  await db.exec(`SET search_path TO ${schemaName}, public;`);
  if (seedSql.trim().length > 0) {
    await db.exec(seedSql);
  }
}

function stripTrailingSemicolons(sql: string): string {
  return sql.trim().replace(/;+$/, '');
}

function isReadLikeQuery(sql: string): boolean {
  const cleaned = sql
    .replace(/--.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim()
    .toUpperCase();
  return cleaned.startsWith('SELECT') || cleaned.startsWith('WITH') || cleaned.startsWith('VALUES');
}

interface RawPgResult {
  fields: Array<{ name: string }>;
  rows: unknown[];
}

function normalizeRows(
  fields: Array<{ name: string }>,
  rows: unknown[],
): { columns: string[]; objectRows: Record<string, unknown>[]; rowValues: unknown[][] } {
  const columns = fields.map((f) => f.name);
  const objectRows: Record<string, unknown>[] = [];
  const rowValues: unknown[][] = [];

  for (const rawRow of rows) {
    if (Array.isArray(rawRow)) {
      const obj: Record<string, unknown> = {};
      columns.forEach((col, i) => {
        obj[col] = rawRow[i];
      });
      objectRows.push(obj);
      rowValues.push(rawRow);
    } else if (typeof rawRow === 'object' && rawRow !== null) {
      const rec = rawRow as Record<string, unknown>;
      objectRows.push(rec);
      rowValues.push(columns.map((col) => rec[col]));
    }
  }

  return { columns, objectRows, rowValues };
}

interface PlanNode {
  'Node Type'?: string;
  'Relation Name'?: string;
  'Total Cost'?: number;
  'Actual Rows'?: number;
  'Rows Removed by Filter'?: number;
  Filter?: string;
  'Sort Key'?: string[];
  Plans?: PlanNode[];
}

function flattenPlanNodes(node: PlanNode, acc: PlanNode[] = []): PlanNode[] {
  acc.push(node);
  if (Array.isArray(node.Plans)) {
    for (const child of node.Plans) {
      flattenPlanNodes(child, acc);
    }
  }
  return acc;
}

function extractPlanSummary(rawPlan: unknown): PlanSummary | undefined {
  if (!Array.isArray(rawPlan) || rawPlan.length === 0) return undefined;
  const first = rawPlan[0] as { Plan?: PlanNode };
  if (!first.Plan) return undefined;

  const nodes = flattenPlanNodes(first.Plan);
  const usesIndex = nodes.some((n) =>
    (n['Node Type'] ?? '').toLowerCase().includes('index'),
  );
  return {
    usesIndex,
    estimatedCost: first.Plan['Total Cost'],
    rawPlan,
  };
}

function buildStagesFromPlan(
  query: string,
  outputRows: number,
  sampleInputRows: Record<string, unknown>[],
  sampleOutputRows: Record<string, unknown>[],
  rawPlan: unknown,
): ExecutionStage[] {
  const stages: ExecutionStage[] = [];
  const upper = stripSqlComments(query).toUpperCase();

  let inputCount = sampleInputRows.length;
  let filteredCount = outputRows;
  let usesIndex = false;
  let hasJoinNode = false;
  let hasSortNode = false;
  let hasGroupNode = false;
  let hasLimitNode = false;
  let scanRelation = '';

  if (Array.isArray(rawPlan) && rawPlan.length > 0) {
    const root = (rawPlan[0] as { Plan?: PlanNode }).Plan;
    if (root) {
      const nodes = flattenPlanNodes(root);
      const scanNode = nodes.find((n) => (n['Node Type'] ?? '').includes('Scan'));
      if (scanNode) {
        scanRelation = scanNode['Relation Name'] ?? '';
        const actual = scanNode['Actual Rows'] ?? 0;
        const removed = scanNode['Rows Removed by Filter'] ?? 0;
        inputCount = actual + removed;
        filteredCount = actual;
        usesIndex = (scanNode['Node Type'] ?? '').toLowerCase().includes('index');
      }
      hasJoinNode = nodes.some((n) => (n['Node Type'] ?? '').includes('Join'));
      hasGroupNode = nodes.some((n) => (n['Node Type'] ?? '').includes('Aggregate'));
      hasSortNode = nodes.some((n) => (n['Node Type'] ?? '').includes('Sort'));
      hasLimitNode = nodes.some((n) => (n['Node Type'] ?? '').includes('Limit'));
    }
  }

  stages.push({
    type: usesIndex ? 'index' : 'from',
    label: scanRelation ? `FROM ${scanRelation}` : 'FROM',
    inputRows: inputCount,
    outputRows: inputCount,
    sampleRows: sampleInputRows.slice(0, SAMPLE_ROW_LIMIT),
  });

  if (hasJoinNode || /\bJOIN\b/.test(upper)) {
    stages.push({
      type: 'join',
      label: 'JOIN',
      inputRows: inputCount,
      outputRows: filteredCount,
      sampleRows: sampleOutputRows.slice(0, SAMPLE_ROW_LIMIT),
    });
  }

  if (/\bWHERE\b/.test(upper)) {
    const rejectedRows = computeRejectedSampleRows(sampleInputRows, sampleOutputRows);
    stages.push({
      type: 'where',
      label: 'WHERE',
      inputRows: inputCount,
      outputRows: filteredCount,
      sampleRows: sampleOutputRows.slice(0, SAMPLE_ROW_LIMIT),
      rejectedRows,
    });
  }

  if (hasGroupNode || /\bGROUP\s+BY\b/.test(upper)) {
    stages.push({
      type: 'group',
      label: 'GROUP BY',
      inputRows: filteredCount,
      outputRows: outputRows,
      sampleRows: sampleOutputRows.slice(0, SAMPLE_ROW_LIMIT),
    });
  }

  if (hasSortNode || hasLimitNode || /\bORDER\s+BY\b/.test(upper) || /\bLIMIT\b/.test(upper)) {
    const parts: string[] = [];
    if (hasSortNode || /\bORDER\s+BY\b/.test(upper)) parts.push('ORDER BY');
    if (hasLimitNode || /\bLIMIT\b/.test(upper)) parts.push('LIMIT');
    stages.push({
      type: 'order',
      label: parts.join(' + '),
      inputRows: Math.max(filteredCount, outputRows),
      outputRows,
      sampleRows: sampleOutputRows.slice(0, SAMPLE_ROW_LIMIT),
    });
  }

  stages.push({
    type: 'select',
    label: 'SELECT',
    inputRows: outputRows,
    outputRows,
    sampleRows: sampleOutputRows.slice(0, SAMPLE_ROW_LIMIT),
  });

  return stages;
}

async function sampleFirstTable(
  db: PGlite,
  schemas: TableSchema[],
): Promise<Record<string, unknown>[]> {
  const firstTable = schemas[0]?.name;
  if (!firstTable) return [];
  try {
    const res = (await db.query(
      `SELECT * FROM "${firstTable.replace(/"/g, '""')}" LIMIT ${SAMPLE_ROW_LIMIT};`,
      undefined,
      { rowMode: 'array' },
    )) as RawPgResult;
    return normalizeRows(res.fields, res.rows).objectRows;
  } catch {
    return [];
  }
}

function stripSqlComments(sql: string): string {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();
}

interface InternalQueryExecution {
  queryResult: QueryResult;
  fullRowValues: unknown[][];
}

async function runQueryInSchemaInternal(
  db: PGlite,
  schemaName: string,
  query: string,
  schemas: TableSchema[],
  dmlVerifyQuery?: string,
): Promise<InternalQueryExecution> {
  const cleanSql = stripTrailingSemicolons(query);
  if (!cleanSql) {
    return {
      queryResult: {
        columns: [],
        rows: [],
        rowValues: [],
        rowCount: 0,
        truncated: false,
        executionTimeMs: 0,
        stages: [],
        error: {
          message: 'Empty query',
          friendlyHintPtBr: 'Digite uma consulta SQL ou clique nos chips abaixo do editor para começar.',
        },
      },
      fullRowValues: [],
    };
  }

  const start = performance.now();
  await db.exec(`BEGIN;`);
  try {
    await db.exec(`SET LOCAL search_path TO ${schemaName}, public;`);
    await db.exec(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT_MS}';`);

    if (dmlVerifyQuery) {
      const sampleInputRows = await sampleFirstTable(db, schemas);
      const noComments = stripSqlComments(cleanSql);
      const isInsert = /^\s*INSERT\s+INTO\b/i.test(noComments);
      const isDeleteOrUpdate = /^\s*(DELETE\s+FROM|UPDATE)\b/i.test(noComments);
      const isMutating = /^\s*(DELETE\s+FROM|UPDATE|INSERT\s+INTO)\b/i.test(noComments);
      const missingWhere = isDeleteOrUpdate && !/\bWHERE\b/i.test(noComments);

      if (!isMutating) {
        await db.exec(`ROLLBACK;`);
        const elapsed = Math.round((performance.now() - start) * 100) / 100;
        return {
          queryResult: {
            columns: [],
            rows: [],
            rowValues: [],
            rowCount: 0,
            truncated: false,
            executionTimeMs: elapsed,
            stages: [],
            error: {
              message: 'DML required',
              friendlyHintPtBr:
                'Este módulo exige uma instrução de alteração (INSERT, UPDATE ou DELETE), não apenas leitura (SELECT).',
            },
          },
          fullRowValues: [],
        };
      }

      if (missingWhere) {
        await db.exec(`ROLLBACK;`);
        const elapsed = Math.round((performance.now() - start) * 100) / 100;
        return {
          queryResult: {
            columns: [],
            rows: sampleInputRows,
            rowValues: [],
            rowCount: 0,
            truncated: false,
            executionTimeMs: elapsed,
            dmlUnsafeAllRows: true,
            stages: [
              {
                type: 'from',
                label: 'DELETE/UPDATE',
                inputRows: sampleInputRows.length,
                outputRows: 0,
                sampleRows: sampleInputRows,
              },
            ],
          },
          fullRowValues: [],
        };
      }

      if (isMutating) {
        await db.exec(cleanSql);
        const verifyRes = (await db.query(dmlVerifyQuery, undefined, {
          rowMode: 'array',
        })) as RawPgResult;
        const elapsed = Math.round((performance.now() - start) * 100) / 100;
        const normalized = normalizeRows(verifyRes.fields ?? [], verifyRes.rows ?? []);
        await db.exec(`ROLLBACK;`);

        const previewRows = normalized.objectRows.slice(0, PREVIEW_ROW_LIMIT);
        const previewValues = normalized.rowValues.slice(0, PREVIEW_ROW_LIMIT);
        const tableName = schemas[0]?.name ?? 'tabela';
        const stages: ExecutionStage[] = [
          {
            type: 'from',
            label: `FROM ${tableName}`,
            inputRows: sampleInputRows.length,
            outputRows: sampleInputRows.length,
            sampleRows: sampleInputRows,
          },
        ];

        if (!isInsert && /\bWHERE\b/i.test(noComments)) {
          const removedRows = computeRejectedSampleRows(sampleInputRows, previewRows);
          stages.push({
            type: 'where',
            label: 'WHERE',
            inputRows: sampleInputRows.length,
            outputRows: previewRows.length,
            sampleRows: previewRows,
            rejectedRows: removedRows,
          });
        }

        stages.push({
          type: 'select',
          label: 'ESTADO FINAL',
          inputRows: previewRows.length,
          outputRows: previewRows.length,
          sampleRows: previewRows,
        });

        return {
          queryResult: {
            columns: normalized.columns,
            rows: previewRows,
            rowValues: previewValues,
            rowCount: normalized.rowValues.length,
            truncated: normalized.rowValues.length > PREVIEW_ROW_LIMIT,
            executionTimeMs: elapsed,
            stages,
          },
          fullRowValues: normalized.rowValues,
        };
      }
    }

    const rawResult = (await db.query(cleanSql, undefined, { rowMode: 'array' })) as RawPgResult;
    const elapsed = Math.round((performance.now() - start) * 100) / 100;
    const normalized = normalizeRows(rawResult.fields ?? [], rawResult.rows ?? []);
    const truncated = normalized.rowValues.length > PREVIEW_ROW_LIMIT;

    let planSummary: PlanSummary | undefined;
    let rawPlan: unknown;
    let sampleInputRows: Record<string, unknown>[] = [];

    if (isReadLikeQuery(cleanSql)) {
      try {
        const explainRes = (await db.query(
          `EXPLAIN (ANALYZE, FORMAT JSON) ${cleanSql}`,
        )) as RawPgResult;
        const firstRow = explainRes.rows[0] as Record<string, unknown> | undefined;
        rawPlan = firstRow?.['QUERY PLAN'];
        planSummary = extractPlanSummary(rawPlan);
      } catch {
        // Non-explainable statement or nested syntax: skip plan silently.
      }
      sampleInputRows = await sampleFirstTable(db, schemas);
    }

    await db.exec(`ROLLBACK;`);

    const previewRows = truncated
      ? normalized.objectRows.slice(0, PREVIEW_ROW_LIMIT)
      : normalized.objectRows;
    const previewValues = truncated
      ? normalized.rowValues.slice(0, PREVIEW_ROW_LIMIT)
      : normalized.rowValues;

    const stages = buildStagesFromPlan(
      cleanSql,
      normalized.rowValues.length,
      sampleInputRows,
      previewRows,
      rawPlan,
    );

    return {
      queryResult: {
        columns: normalized.columns,
        rows: previewRows,
        rowValues: previewValues,
        rowCount: normalized.rowValues.length,
        truncated,
        executionTimeMs: elapsed,
        planSummary,
        stages,
      },
      fullRowValues: normalized.rowValues,
    };
  } catch (err) {
    try {
      await db.exec(`ROLLBACK;`);
    } catch {
      // Ignore rollback failure when transaction is already aborted.
    }
    const elapsed = Math.round((performance.now() - start) * 100) / 100;
    return {
      queryResult: {
        columns: [],
        rows: [],
        rowValues: [],
        rowCount: 0,
        truncated: false,
        executionTimeMs: elapsed,
        stages: [],
        error: translatePgError(err),
      },
      fullRowValues: [],
    };
  }
}

async function runQueryInSchema(
  db: PGlite,
  schemaName: string,
  query: string,
  schemas: TableSchema[],
  dmlVerifyQuery?: string,
): Promise<QueryResult> {
  const { queryResult } = await runQueryInSchemaInternal(
    db,
    schemaName,
    query,
    schemas,
    dmlVerifyQuery,
  );
  return queryResult;
}

async function handleExecuteAndValidate(
  query: string,
  level: LevelDefinition,
): Promise<EngineExecutionResponse> {
  const db = await getDb();
  await setupSchema(db, 'level_env', level.seedSql);
  activeSeedSql = level.seedSql;
  activeSchemas = level.schemas;

  const { queryResult, fullRowValues: actualFullRowValues } = await runQueryInSchemaInternal(
    db,
    'level_env',
    query,
    level.schemas,
    level.dmlVerifyQuery,
  );

  if (queryResult.dmlUnsafeAllRows) {
    return {
      queryResult,
      validation: {
        passed: false,
        reason: 'dml_unsafe_no_where',
        messagePtBr:
          'ALERTA VERMELHO! Você executou DELETE/UPDATE sem cláusula WHERE e quase apagou todos os registros. Auto-rollback executado!',
        missingRows: [],
        extraRows: [],
        expectedRowCount: 0,
        actualRowCount: 0,
        usedHiddenSeed: false,
      },
    };
  }

  if (queryResult.error) {
    const validation: ValidationResult = {
      passed: false,
      reason: 'execution_error',
      messagePtBr: queryResult.error.friendlyHintPtBr,
      missingRows: [],
      extraRows: [],
      expectedRowCount: 0,
      actualRowCount: 0,
      usedHiddenSeed: false,
    };
    return { queryResult, validation };
  }

  const { queryResult: expectedResult, fullRowValues: expectedFullRowValues } =
    await runQueryInSchemaInternal(
      db,
      'level_env',
      level.referenceQuery,
      level.schemas,
      level.dmlVerifyQuery,
    );

  const visibleValidation = compareQueryResults(
    { columns: queryResult.columns, rows: actualFullRowValues },
    { columns: expectedResult.columns, rows: expectedFullRowValues },
    level.validationOptions,
  );

  if (!visibleValidation.passed || !level.hiddenSeedSql) {
    return { queryResult, validation: visibleValidation };
  }

  await setupSchema(db, 'level_hidden', level.hiddenSeedSql);
  try {
    const { queryResult: hiddenActual, fullRowValues: hiddenActualRowValues } =
      await runQueryInSchemaInternal(
        db,
        'level_hidden',
        query,
        level.schemas,
        level.dmlVerifyQuery,
      );
    const { queryResult: hiddenExpected, fullRowValues: hiddenExpectedRowValues } =
      await runQueryInSchemaInternal(
        db,
        'level_hidden',
        level.referenceQuery,
        level.schemas,
        level.dmlVerifyQuery,
      );

    if (hiddenActual.error) {
      return {
        queryResult,
        validation: {
          passed: false,
          reason: 'hidden_seed_mismatch',
          messagePtBr:
            'Sua consulta funcionou nos dados visíveis, mas falhou em um cenário alternativo de teste. Revise se não há valores fixos (hardcoded).',
          missingRows: [],
          extraRows: [],
          expectedRowCount: hiddenExpected.rowCount,
          actualRowCount: 0,
          usedHiddenSeed: true,
        },
      };
    }

    const hiddenValidation = compareQueryResults(
      { columns: hiddenActual.columns, rows: hiddenActualRowValues },
      { columns: hiddenExpected.columns, rows: hiddenExpectedRowValues },
      level.validationOptions,
    );

    if (!hiddenValidation.passed) {
      return {
        queryResult,
        validation: {
          passed: false,
          reason: 'hidden_seed_mismatch',
          messagePtBr:
            'Sua consulta acertou os dados visíveis, mas não passou no teste com dados alternativos. Evite fixar valores na mão e consulte sempre a tabela.',
          missingRows: hiddenValidation.missingRows,
          extraRows: hiddenValidation.extraRows,
          expectedRowCount: hiddenValidation.expectedRowCount,
          actualRowCount: hiddenValidation.actualRowCount,
          usedHiddenSeed: true,
        },
      };
    }

    return {
      queryResult,
      validation: {
        ...visibleValidation,
        usedHiddenSeed: true,
      },
    };
  } finally {
    await db.exec(`DROP SCHEMA IF EXISTS level_hidden CASCADE;`);
    await db.exec(`SET search_path TO level_env, public;`);
  }
}

async function collectTablePreviews(
  db: PGlite,
  schemas: TableSchema[],
): Promise<TablePreview[]> {
  const previews: TablePreview[] = [];
  for (const table of schemas) {
    const quoted = `"${table.name.replace(/"/g, '""')}"`;
    try {
      const sampleRes = (await db.query(
        `SELECT * FROM ${quoted} LIMIT 10;`,
        undefined,
        { rowMode: 'array' },
      )) as RawPgResult;
      const countRes = (await db.query(
        `SELECT COUNT(*)::int FROM ${quoted};`,
        undefined,
        { rowMode: 'array' },
      )) as RawPgResult;
      const firstCountRow = countRes.rows[0] as unknown[] | undefined;
      const totalRows = Number(firstCountRow?.[0] ?? sampleRes.rows.length);
      previews.push({
        tableName: table.name,
        columns: sampleRes.fields.map((f) => f.name),
        rows: sampleRes.rows as unknown[][],
        totalRows: Number.isFinite(totalRows) ? totalRows : sampleRes.rows.length,
      });
    } catch {
      // Ignore preview error for tables not yet created.
    }
  }
  return previews;
}

let messageQueue: Promise<void> = Promise.resolve();

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  messageQueue = messageQueue.then(async () => {
    try {
      const db = await getDb();
      let payload: unknown = null;

      if (req.type === 'preload') {
        payload = { ready: true };
      } else if (req.type === 'init') {
        activeSeedSql = req.seedSql;
        activeSchemas = req.schemas ?? [];
        await setupSchema(db, 'level_env', req.seedSql);
        const previews = await collectTablePreviews(db, activeSchemas);
        payload = { ready: true, previews };
      } else if (req.type === 'execute') {
        payload = await runQueryInSchema(db, 'level_env', req.query, activeSchemas);
      } else if (req.type === 'executeAndValidate') {
        payload = await handleExecuteAndValidate(req.query, req.level);
      } else if (req.type === 'reset') {
        await setupSchema(db, 'level_env', activeSeedSql);
        payload = { ready: true };
      }

      const response: WorkerResponse = { id: req.id, ok: true, payload };
      self.postMessage(response);
    } catch (err) {
      const response: WorkerResponse = {
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
      self.postMessage(response);
    }
  });
};
