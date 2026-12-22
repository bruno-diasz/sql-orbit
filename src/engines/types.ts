export type EngineKind =
  | 'postgres'
  | 'mongodb'
  | 'mysql-dialect'
  | 'oracle-dialect'
  | 'bi-dax';

export interface TableColumn {
  name: string;
  type: string;
  descriptionPtBr?: string;
}

export interface TableSchema {
  name: string;
  descriptionPtBr?: string;
  columns: TableColumn[];
}

export interface TablePreview {
  tableName: string;
  columns: string[];
  rows: unknown[][];
  totalRows: number;
}

export interface StarEvaluation {
  stars: 1 | 2 | 3;
  reasonPtBr: string;
}

export type ExecutionStageType =
  | 'from'
  | 'join'
  | 'where'
  | 'group'
  | 'order'
  | 'select'
  | 'index';

export interface ExecutionStage {
  type: ExecutionStageType;
  label: string;
  inputRows: number;
  outputRows: number;
  sampleRows: Record<string, unknown>[];
  rejectedRows?: Record<string, unknown>[];
}

export interface PlanSummary {
  usesIndex: boolean;
  estimatedCost?: number;
  rawPlan?: unknown;
}

export interface QueryError {
  code?: string;
  message: string;
  friendlyHintPtBr: string;
  line?: number;
}

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  rowValues: unknown[][];
  rowCount: number;
  truncated: boolean;
  executionTimeMs: number;
  planSummary?: PlanSummary;
  stages: ExecutionStage[];
  error?: QueryError;
  dmlUnsafeAllRows?: boolean;
}

export interface ValidationOptions {
  orderMatters?: boolean;
  requireExactColumnNames?: boolean;
  epsilon?: number;
}

export type ValidationFailureReason =
  | 'execution_error'
  | 'column_count_mismatch'
  | 'column_name_mismatch'
  | 'row_mismatch'
  | 'order_mismatch'
  | 'hidden_seed_mismatch'
  | 'dml_unsafe_no_where';

export interface ValidationResult {
  passed: boolean;
  reason?: ValidationFailureReason;
  messagePtBr: string;
  missingRows: unknown[][];
  extraRows: unknown[][];
  expectedRowCount: number;
  actualRowCount: number;
  usedHiddenSeed: boolean;
}

export interface LevelChip {
  label: string;
  insertText: string;
  kind: 'keyword' | 'table' | 'column' | 'operator';
}

export type SceneArchetype =
  | 'conveyor'
  | 'docking-bays'
  | 'join-chamber'
  | 'fusion-reactor'
  | 'mutation-rack';

export type RadioSpeakerId = 'vance' | 'kronos' | 'mako';

export type BonusContractRule =
  | { kind: 'max_tokens'; maxTokens: number }
  | { kind: 'require_cte' }
  | { kind: 'require_table_alias' }
  | { kind: 'require_as_alias' };

export interface BonusContractDefinition {
  descriptionPtBr: string;
  energyBonus: number;
  rule: BonusContractRule;
}

export interface LevelDefinition {
  id: string;
  order: number;
  wave?: 1 | 2 | 3 | 4;
  wing?: 'core' | 'postgres' | 'mongo' | 'bi';
  compactLabel?: string;
  crisisAudioType?: 'sparks' | 'steam' | 'radar';
  liveClauseRegex?: string;
  speakerId?: RadioSpeakerId;
  briefingSpeakerId?: RadioSpeakerId;
  bonusContract?: BonusContractDefinition;
  sector: string;
  title: string;
  difficulty: 'iniciante' | 'basico' | 'intermediario';
  sceneArchetype?: SceneArchetype;
  briefingPtBr: string;
  objectivePtBr: string;
  crisisLinePtBr?: string;
  introDialoguePtBr?: string[];
  liveClauseHintPtBr?: string;
  victoryLinePtBr?: string;
  victoryNextHookPtBr?: string;
  takeawayPtBr?: string;
  hintsPtBr: [string, string, string];
  chips: LevelChip[];
  schemas: TableSchema[];
  seedSql: string;
  hiddenSeedSql?: string;
  starterQuery?: string;
  dmlVerifyQuery?: string;
  referenceQuery: string;
  energyReward: number;
  validationOptions: ValidationOptions;
}

export interface EngineExecutionResponse {
  queryResult: QueryResult;
  validation: ValidationResult;
}

export interface QueryEngine {
  kind: EngineKind;
  preload(): Promise<void>;
  init(seedSqlOrData: string, schemas?: TableSchema[]): Promise<TablePreview[]>;
  execute(query: string): Promise<QueryResult>;
  executeAndValidate(query: string, level: LevelDefinition): Promise<EngineExecutionResponse>;
  reset(): Promise<void>;
}
