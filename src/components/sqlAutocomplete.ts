import type {
  Completion,
  CompletionContext,
  CompletionSource,
} from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import type { TableSchema } from '../engines/types';

const SQL_RESERVED_WORDS = new Set([
  'WHERE',
  'ON',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'OUTER',
  'CROSS',
  'JOIN',
  'GROUP',
  'ORDER',
  'HAVING',
  'LIMIT',
  'SET',
  'VALUES',
  'AND',
  'OR',
  'USING',
  'UNION',
  'EXCEPT',
  'INTERSECT',
  'AS',
  'SELECT',
  'FROM',
]);

const STRIP_COMMENTS_AND_STRINGS_RE =
  /'(?:''|[^'])*'|--[^\r\n]*|\/\*[\s\S]*?\*\//g;

const TABLE_CLAUSE_RE =
  /\b(?:FROM|JOIN)\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\s+(?:AS\s+)?([a-zA-Z_][a-zA-Z0-9_]*))?/gi;

const IGNORED_SYNTAX_NODES = new Set([
  'String',
  'LineComment',
  'BlockComment',
]);

const QUALIFIED_RE = /\b[a-zA-Z_][a-zA-Z0-9_]*\.[a-zA-Z0-9_]*$/;
const WORD_RE = /[a-zA-Z_][a-zA-Z0-9_]*$/;
const VALID_FOR_RE = /^[a-zA-Z0-9_]*$/;

export function extractTableAliases(
  sqlText: string,
  schemas: TableSchema[],
): Map<string, TableSchema> {
  const schemaByLower = new Map<string, TableSchema>();
  for (const table of schemas) {
    schemaByLower.set(table.name.toLowerCase(), table);
  }

  const sanitized = sqlText.replace(STRIP_COMMENTS_AND_STRINGS_RE, ' ');
  const aliases = new Map<string, TableSchema>();

  TABLE_CLAUSE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TABLE_CLAUSE_RE.exec(sanitized)) !== null) {
    const rawTable = match[1];
    const rawAlias = match[2];
    const tableSchema = schemaByLower.get(rawTable.toLowerCase());
    if (!tableSchema) continue;

    aliases.set(rawTable.toLowerCase(), tableSchema);

    if (rawAlias && !SQL_RESERVED_WORDS.has(rawAlias.toUpperCase())) {
      aliases.set(rawAlias.toLowerCase(), tableSchema);
    }
  }

  return aliases;
}

interface AggregatedColumn {
  name: string;
  types: string[];
  tables: string[];
  descriptions: string[];
}

function buildUnqualifiedOptions(schemas: TableSchema[]): Completion[] {
  const columnMap = new Map<string, AggregatedColumn>();

  for (const table of schemas) {
    for (const col of table.columns) {
      const key = col.name.toLowerCase();
      const existing = columnMap.get(key);
      if (existing) {
        if (!existing.tables.includes(table.name)) {
          existing.tables.push(table.name);
        }
        if (!existing.types.includes(col.type)) {
          existing.types.push(col.type);
        }
        if (col.descriptionPtBr && !existing.descriptions.includes(col.descriptionPtBr)) {
          existing.descriptions.push(col.descriptionPtBr);
        }
      } else {
        columnMap.set(key, {
          name: col.name,
          types: [col.type],
          tables: [table.name],
          descriptions: col.descriptionPtBr ? [col.descriptionPtBr] : [],
        });
      }
    }
  }

  const options: Completion[] = [];

  for (const col of columnMap.values()) {
    const typeLabel = col.types.join('/');
    const isShared = col.tables.length > 1;
    const detail = isShared
      ? `${typeLabel} (${col.tables.join(', ')})`
      : `${typeLabel} · ${col.tables[0]}`;
    const info =
      col.descriptions.length > 0 ? col.descriptions.join('; ') : undefined;

    options.push({
      label: col.name,
      type: 'property',
      detail,
      info,
      boost: 35,
    });
  }

  for (const table of schemas) {
    options.push({
      label: table.name,
      type: 'type',
      detail: 'tabela',
      info: table.descriptionPtBr,
      boost: 25,
    });
  }

  return options;
}

export function createOrbitSqlCompletionSource(
  schemas: TableSchema[],
): CompletionSource {
  const unqualifiedOptions = buildUnqualifiedOptions(schemas);

  return (context: CompletionContext) => {
    const nodeName = syntaxTree(context.state).resolveInner(context.pos, -1).name;
    if (IGNORED_SYNTAX_NODES.has(nodeName)) {
      return null;
    }

    const qualified = context.matchBefore(QUALIFIED_RE);
    if (qualified) {
      const dotIndex = qualified.text.indexOf('.');
      const prefix = qualified.text.slice(0, dotIndex).toLowerCase();
      const aliases = extractTableAliases(context.state.doc.toString(), schemas);
      const table = aliases.get(prefix);
      if (!table) {
        return null;
      }

      return {
        from: qualified.from + dotIndex + 1,
        validFor: VALID_FOR_RE,
        options: table.columns.map((col) => ({
          label: col.name,
          type: 'property',
          detail: col.type,
          info: col.descriptionPtBr,
          boost: 50,
        })),
      };
    }

    const word = context.matchBefore(WORD_RE);
    if (!word && !context.explicit) {
      return null;
    }

    return {
      from: word ? word.from : context.pos,
      validFor: VALID_FOR_RE,
      options: unqualifiedOptions,
    };
  };
}
