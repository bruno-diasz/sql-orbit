import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import {
  CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from '@codemirror/autocomplete';
import { PostgreSQL, sql } from '@codemirror/lang-sql';
import type { TableSchema } from '../engines/types';
import {
  createOrbitSqlCompletionSource,
  extractTableAliases,
} from './sqlAutocomplete';

const mockSchemas: TableSchema[] = [
  {
    name: 'crew_members',
    descriptionPtBr: 'Tripulação ativa da estação orbital',
    columns: [
      {
        name: 'id',
        type: 'INTEGER',
        descriptionPtBr: 'Identificador único do registro',
      },
      {
        name: 'name',
        type: 'TEXT',
        descriptionPtBr: 'Nome completo do tripulante',
      },
      {
        name: 'role',
        type: 'TEXT',
        descriptionPtBr: 'Função operacional a bordo',
      },
    ],
  },
  {
    name: 'station_modules',
    descriptionPtBr: 'Módulos pressurizados da estação',
    columns: [
      {
        name: 'id',
        type: 'INTEGER',
        descriptionPtBr: 'Identificador único do registro',
      },
      {
        name: 'sector',
        type: 'TEXT',
        descriptionPtBr: 'Setor estrutural do módulo',
      },
      {
        name: 'oxygen_pct',
        type: 'NUMERIC',
        descriptionPtBr: 'Percentual atual de oxigênio',
      },
    ],
  },
  {
    name: 'sensors',
    descriptionPtBr: 'Leituras de telemetria dos sensores',
    columns: [
      {
        name: 'sensor_code',
        type: 'TEXT',
        descriptionPtBr: 'Código técnico do sensor',
      },
      {
        name: 'reading',
        type: 'NUMERIC',
        descriptionPtBr: 'Última leitura capturada',
      },
    ],
  },
];

function runCompletion(
  doc: string,
  pos = doc.length,
  explicit = false,
  schemas: TableSchema[] = mockSchemas,
): CompletionResult | null {
  const source = createOrbitSqlCompletionSource(schemas);
  const state = EditorState.create({
    doc,
    extensions: [sql({ dialect: PostgreSQL, upperCaseKeywords: true })],
  });
  const context = new CompletionContext(state, pos, explicit);
  const result = source(context);
  if (result && 'then' in result) {
    throw new Error('CompletionSource não deveria retornar Promise');
  }
  return result;
}

describe('extractTableAliases', () => {
  it('resolve tabela direta, alias simples e alias com AS', () => {
    const query = `
      SELECT *
      FROM crew_members c
      INNER JOIN station_modules m ON c.id = m.id
      LEFT JOIN sensors AS s ON s.sensor_code = m.sector
    `;

    const aliases = extractTableAliases(query, mockSchemas);

    expect(aliases.get('crew_members')?.name).toBe('crew_members');
    expect(aliases.get('c')?.name).toBe('crew_members');
    expect(aliases.get('station_modules')?.name).toBe('station_modules');
    expect(aliases.get('m')?.name).toBe('station_modules');
    expect(aliases.get('sensors')?.name).toBe('sensors');
    expect(aliases.get('s')?.name).toBe('sensors');
  });

  it('ignora palavras reservadas SQL logo após o nome da tabela', () => {
    const query = 'SELECT * FROM sensors WHERE reading > 10';
    const aliases = extractTableAliases(query, mockSchemas);

    expect(aliases.get('sensors')?.name).toBe('sensors');
    expect(aliases.has('where')).toBe(false);
  });

  it('ignora tabelas desconhecidas e conteúdo em strings ou comentários', () => {
    const query = `
      -- FROM sensors fake_comment
      /* JOIN crew_members fake_block */
      SELECT 'FROM station_modules fake_str'
      FROM unknown_table u
      JOIN sensors s ON s.sensor_code = 'A''B'
    `;
    const aliases = extractTableAliases(query, mockSchemas);

    expect(aliases.size).toBe(2);
    expect(aliases.get('sensors')?.name).toBe('sensors');
    expect(aliases.get('s')?.name).toBe('sensors');
    expect(aliases.has('fake_comment')).toBe(false);
    expect(aliases.has('fake_block')).toBe(false);
    expect(aliases.has('fake_str')).toBe(false);
    expect(aliases.has('unknown_table')).toBe(false);
    expect(aliases.has('u')).toBe(false);
  });
});

describe('createOrbitSqlCompletionSource', () => {
  it('sugere colunas agrupadas e tabelas no autocomplete não qualificado', () => {
    const result = runCompletion('SELECT i');
    expect(result).not.toBeNull();
    expect(result?.from).toBe(7);

    const idOptions = result?.options.filter((opt) => opt.label === 'id') ?? [];
    expect(idOptions).toHaveLength(1);
    expect(idOptions[0]).toMatchObject({
      label: 'id',
      type: 'property',
      detail: 'INTEGER (crew_members, station_modules)',
      info: 'Identificador único do registro',
      boost: 35,
    });

    const roleOption = result?.options.find((opt) => opt.label === 'role');
    expect(roleOption).toMatchObject({
      label: 'role',
      type: 'property',
      detail: 'TEXT · crew_members',
      info: 'Função operacional a bordo',
      boost: 35,
    });

    const tableOption = result?.options.find(
      (opt) => opt.label === 'station_modules',
    );
    expect(tableOption).toMatchObject({
      label: 'station_modules',
      type: 'type',
      detail: 'tabela',
      info: 'Módulos pressurizados da estação',
      boost: 25,
    });
  });

  it('retorna apenas colunas da tabela correspondente no acesso qualificado', () => {
    const docAlias =
      'SELECT c. FROM crew_members c INNER JOIN station_modules m ON c.id = m.id';
    const aliasResult = runCompletion(docAlias, 'SELECT c.'.length);

    expect(aliasResult).not.toBeNull();
    expect(aliasResult?.from).toBe('SELECT c.'.length);
    expect(aliasResult?.options.map((o) => o.label)).toEqual([
      'id',
      'name',
      'role',
    ]);
    expect(aliasResult?.options[1]).toMatchObject({
      label: 'name',
      type: 'property',
      detail: 'TEXT',
      info: 'Nome completo do tripulante',
      boost: 50,
    });

    const docTable = 'SELECT station_modules.ox FROM station_modules';
    const tableResult = runCompletion(
      docTable,
      'SELECT station_modules.ox'.length,
    );

    expect(tableResult).not.toBeNull();
    expect(tableResult?.from).toBe('SELECT station_modules.'.length);
    expect(tableResult?.options.map((o) => o.label)).toEqual([
      'id',
      'sector',
      'oxygen_pct',
    ]);

    const docUnknown = 'SELECT unknown.id FROM sensors';
    const unknownResult = runCompletion(docUnknown, 'SELECT unknown.id'.length);
    expect(unknownResult).toBeNull();
  });

  it('retorna null dentro de string literal e comentário', () => {
    expect(runCompletion("SELECT * FROM station_modules WHERE sector = 'A")).toBeNull();
    expect(runCompletion('SELECT * FROM crew_members -- na')).toBeNull();
    expect(runCompletion('SELECT * FROM crew_members /* na')).toBeNull();
  });

  it('integra corretamente via PostgreSQL.language.data.of', () => {
    const source = createOrbitSqlCompletionSource(mockSchemas);
    const state = EditorState.create({
      doc: 'SELECT c. FROM crew_members c',
      extensions: [
        sql({ dialect: PostgreSQL, upperCaseKeywords: true }),
        PostgreSQL.language.data.of({
          autocomplete: source,
        }),
      ],
    });

    const sources = state.languageDataAt<CompletionSource>(
      'autocomplete',
      'SELECT c.'.length,
    );
    expect(sources).toContain(source);
  });
});
