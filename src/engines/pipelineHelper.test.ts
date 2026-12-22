import { describe, expect, it } from 'vitest';
import {
  computeRejectedSampleRows,
  getRowShortLabel,
  parseLiveDraftStages,
} from './pipelineHelper';

describe('computeRejectedSampleRows', () => {
  it('identifies rows rejected by WHERE using common projected columns', () => {
    const input = [
      { id: 1, name: 'Cabine Norte', pressure_kpa: '101.3' },
      { id: 2, name: 'Câmara de Ar B', pressure_kpa: '88.4' },
      { id: 3, name: 'Porão de Carga', pressure_kpa: '92.0' },
    ];
    const output = [
      { name: 'Câmara de Ar B', pressure_kpa: 88.4 },
      { name: 'Porão de Carga', pressure_kpa: 92 },
    ];

    const rejected = computeRejectedSampleRows(input, output);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].name).toBe('Cabine Norte');
  });

  it('returns all input rows when output is empty', () => {
    const input = [{ id: 1, name: 'A' }, { id: 2, name: 'B' }];
    expect(computeRejectedSampleRows(input, [])).toEqual(input);
  });

  it('returns empty array when no common column names exist (aliased projection)', () => {
    const input = [{ id: 1, name: 'A' }];
    const output = [{ renamed_col: 'A' }];
    expect(computeRejectedSampleRows(input, output)).toEqual([]);
  });

  it('handles duplicate values using multiset counts', () => {
    const input = [
      { sector: 'A', val: 10 },
      { sector: 'A', val: 10 },
      { sector: 'B', val: 20 },
    ];
    const output = [{ sector: 'A', val: 10 }];
    const rejected = computeRejectedSampleRows(input, output);
    expect(rejected).toHaveLength(2);
    expect(rejected.map((r) => r.sector)).toEqual(['A', 'B']);
  });
});

describe('getRowShortLabel', () => {
  it('prefers name or callsign and truncates long values', () => {
    expect(getRowShortLabel({ id: 1, name: 'O2-ALPHA' })).toBe('O2-ALPHA');
    expect(getRowShortLabel({ id: 2, callsign: 'KRONOS-01' })).toBe('KRONOS-01');
    expect(getRowShortLabel({ name: 'Estufa Hidropônica Sul' })).toBe('Estufa Hidro..');
  });
});

describe('parseLiveDraftStages', () => {
  it('returns default FROM and SELECT stages for empty query', () => {
    const stages = parseLiveDraftStages('', 'sensors');
    expect(stages.map((s) => s.label)).toEqual(['FROM sensors', 'SELECT']);
  });

  it('dynamically spawns WHERE, JOIN, GROUP BY, and ORDER BY + LIMIT as typed', () => {
    const stages = parseLiveDraftStages(
      'SELECT a.name FROM modules a JOIN crew c ON c.id = a.id WHERE a.pressure_kpa < 95 GROUP BY a.name ORDER BY a.name LIMIT 3',
      'modules',
    );
    expect(stages.map((s) => s.type)).toEqual([
      'from',
      'join',
      'where',
      'group',
      'order',
      'select',
    ]);
    expect(stages[0].label).toBe('FROM modules');
    expect(stages[4].label).toBe('ORDER BY + LIMIT');
  });

  it('ignores clauses inside SQL comments', () => {
    const stages = parseLiveDraftStages('SELECT name FROM sensors -- WHERE fake', 'sensors');
    expect(stages.map((s) => s.type)).toEqual(['from', 'select']);
  });
});
