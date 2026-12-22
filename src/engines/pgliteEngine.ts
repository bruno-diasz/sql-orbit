import type {
  EngineExecutionResponse,
  LevelDefinition,
  QueryEngine,
  QueryResult,
  TablePreview,
  TableSchema,
} from './types';

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: number;
}

const WATCHDOG_TIMEOUT_MS = 12000;
const EXECUTION_TIMEOUT_MS = 4000;

export class PGliteWorkerEngine implements QueryEngine {
  readonly kind = 'postgres' as const;
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private lastSeedSql = '';
  private lastSchemas: TableSchema[] = [];

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;

    const worker = new Worker(new URL('./pglite.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<{ id: number; ok: boolean; payload?: unknown; error?: string }>) => {
      const msg = event.data;
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      window.clearTimeout(entry.timer);

      if (msg.ok) {
        entry.resolve(msg.payload);
      } else {
        entry.reject(new Error(msg.error ?? 'Erro desconhecido no Worker SQL.'));
      }
    };

    worker.onerror = (event) => {
      const error = new Error(event.message || 'Falha crítica no Worker do PGlite.');
      this.terminateAndRejectAll(error);
    };

    this.worker = worker;
    return worker;
  }

  private terminateAndRejectAll(error: Error): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const [, entry] of this.pending) {
      window.clearTimeout(entry.timer);
      entry.reject(error);
    }
    this.pending.clear();
  }

  private send<T>(message: Record<string, unknown>, timeoutMs = WATCHDOG_TIMEOUT_MS): Promise<T> {
    const worker = this.ensureWorker();
    const id = this.nextId++;

    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        this.terminateAndRejectAll(
          new Error(
            'A execução excedeu o tempo limite de segurança e o motor SQL foi reiniciado. Verifique se há algum JOIN sem condição ON.',
          ),
        );
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer,
      });

      worker.postMessage({ ...message, id });
    });
  }

  async preload(): Promise<void> {
    await this.send<{ ready: boolean }>({ type: 'preload' }, 30000);
  }

  async init(seedSql: string, schemas: TableSchema[] = []): Promise<TablePreview[]> {
    this.lastSeedSql = seedSql;
    this.lastSchemas = schemas;
    const res = await this.send<{ ready: boolean; previews?: TablePreview[] }>(
      { type: 'init', seedSql, schemas },
      30000,
    );
    return res.previews ?? [];
  }

  async execute(query: string): Promise<QueryResult> {
    try {
      return await this.send<QueryResult>({ type: 'execute', query }, EXECUTION_TIMEOUT_MS);
    } catch (err) {
      if (this.lastSeedSql) {
        this.init(this.lastSeedSql, this.lastSchemas).catch(() => {});
      }
      return {
        columns: [],
        rows: [],
        rowValues: [],
        rowCount: 0,
        truncated: false,
        executionTimeMs: EXECUTION_TIMEOUT_MS,
        stages: [],
        error: {
          code: '57014',
          message: err instanceof Error ? err.message : String(err),
          friendlyHintPtBr:
            err instanceof Error
              ? err.message
              : 'O motor SQL precisou ser reiniciado após timeout.',
        },
      };
    }
  }

  async executeAndValidate(
    query: string,
    level: LevelDefinition,
  ): Promise<EngineExecutionResponse> {
    this.lastSeedSql = level.seedSql;
    this.lastSchemas = level.schemas;
    try {
      return await this.send<EngineExecutionResponse>(
        { type: 'executeAndValidate', query, level },
        EXECUTION_TIMEOUT_MS + 4000,
      );
    } catch (err) {
      const friendlyMessage =
        err instanceof Error
          ? err.message
          : 'O motor SQL precisou ser reiniciado após erro de tempo limite.';
      return {
        queryResult: {
          columns: [],
          rows: [],
          rowValues: [],
          rowCount: 0,
          truncated: false,
          executionTimeMs: EXECUTION_TIMEOUT_MS,
          stages: [],
          error: {
            code: '57014',
            message: friendlyMessage,
            friendlyHintPtBr: friendlyMessage,
          },
        },
        validation: {
          passed: false,
          reason: 'execution_error',
          messagePtBr: friendlyMessage,
          missingRows: [],
          extraRows: [],
          expectedRowCount: 0,
          actualRowCount: 0,
          usedHiddenSeed: false,
        },
      };
    }
  }

  async reset(): Promise<void> {
    await this.send<{ ready: boolean }>({ type: 'reset' });
  }
}

export const sqlEngine = new PGliteWorkerEngine();
