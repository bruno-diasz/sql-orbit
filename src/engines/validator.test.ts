import { describe, expect, it } from 'vitest';
import { calculateLevelStars, compareQueryResults, translatePgError } from './validator';

describe('compareQueryResults', () => {
  it('accepts an exact match with identical columns and rows', () => {
    const result = compareQueryResults(
      {
        columns: ['name', 'oxygen_pct'],
        rows: [
          ['O2-Alpha', 98.5],
          ['O2-Beta', 92.0],
        ],
      },
      {
        columns: ['name', 'oxygen_pct'],
        rows: [
          ['O2-Alpha', 98.5],
          ['O2-Beta', 92.0],
        ],
      },
    );

    expect(result.passed).toBe(true);
    expect(result.missingRows).toHaveLength(0);
    expect(result.extraRows).toHaveLength(0);
  });

  it('ignores column alias differences by default', () => {
    const result = compareQueryResults(
      { columns: ['sensor', 'nivel'], rows: [['O2-Alpha', 98.5]] },
      { columns: ['name', 'oxygen_pct'], rows: [['O2-Alpha', 98.5]] },
    );

    expect(result.passed).toBe(true);
  });

  it('rejects column alias mismatch when requireExactColumnNames is true', () => {
    const result = compareQueryResults(
      { columns: ['sensor', 'oxygen_pct'], rows: [['O2-Alpha', 98.5]] },
      { columns: ['name', 'oxygen_pct'], rows: [['O2-Alpha', 98.5]] },
      { requireExactColumnNames: true },
    );

    expect(result.passed).toBe(false);
    expect(result.reason).toBe('column_name_mismatch');
  });

  it('handles floating point and numeric string tolerance using epsilon', () => {
    const result = compareQueryResults(
      { columns: ['avg_val'], rows: [['33.33333']] },
      { columns: ['avg_val'], rows: [[33.3333]] },
      { epsilon: 1e-4 },
    );

    expect(result.passed).toBe(true);
  });

  it('accepts different row order when orderMatters is false', () => {
    const result = compareQueryResults(
      {
        columns: ['name', 'pressure_kpa'],
        rows: [
          ['Airlock B', 88],
          ['Cargo Bay', 91],
        ],
      },
      {
        columns: ['name', 'pressure_kpa'],
        rows: [
          ['Cargo Bay', 91],
          ['Airlock B', 88],
        ],
      },
      { orderMatters: false },
    );

    expect(result.passed).toBe(true);
  });

  it('rejects wrong row order when orderMatters is true', () => {
    const result = compareQueryResults(
      {
        columns: ['callsign', 'delay_minutes'],
        rows: [
          ['Ares-2', 45],
          ['Nova-7', 90],
        ],
      },
      {
        columns: ['callsign', 'delay_minutes'],
        rows: [
          ['Nova-7', 90],
          ['Ares-2', 45],
        ],
      },
      { orderMatters: true },
    );

    expect(result.passed).toBe(false);
    expect(result.reason).toBe('order_mismatch');
  });

  it('counts missingRows and extraRows accurately', () => {
    const result = compareQueryResults(
      {
        columns: ['name'],
        rows: [['Alpha'], ['Gamma'], ['Delta']],
      },
      {
        columns: ['name'],
        rows: [['Alpha'], ['Beta']],
      },
    );

    expect(result.passed).toBe(false);
    expect(result.reason).toBe('row_mismatch');
    expect(result.missingRows).toEqual([['Beta']]);
    expect(result.extraRows).toEqual([['Gamma'], ['Delta']]);
  });

  it('fails when column counts differ', () => {
    const result = compareQueryResults(
      { columns: ['name'], rows: [['Alpha']] },
      { columns: ['name', 'oxygen_pct'], rows: [['Alpha', 98]] },
    );

    expect(result.passed).toBe(false);
    expect(result.reason).toBe('column_count_mismatch');
  });
});

describe('translatePgError', () => {
  it('translates missing table error (42P01)', () => {
    const err = translatePgError({
      code: '42P01',
      message: 'relation "sensor" does not exist',
    });
    expect(err.friendlyHintPtBr).toContain('sensor');
    expect(err.friendlyHintPtBr).toContain('Schema');
  });

  it('translates missing column error (42703)', () => {
    const err = translatePgError({
      code: '42703',
      message: 'column "oxigen" does not exist',
    });
    expect(err.friendlyHintPtBr).toContain('oxigen');
  });

  it('translates syntax error (42601)', () => {
    const err = translatePgError({
      code: '42601',
      message: 'syntax error at or near "FORM"',
    });
    expect(err.friendlyHintPtBr).toContain('FORM');
  });

  it('translates statement timeout error (57014)', () => {
    const err = translatePgError({
      code: '57014',
      message: 'canceling statement due to statement timeout',
    });
    expect(err.friendlyHintPtBr).toContain('2 segundos');
  });
});

describe('calculateLevelStars', () => {
  it('awards 3 stars for clean explicit projection without revealing final hint', () => {
    const res = calculateLevelStars('SELECT name, oxygen_pct FROM sensors;', 1, 3);
    expect(res.stars).toBe(3);
  });

  it('awards 2 stars when SELECT * is used unnecessarily', () => {
    const res = calculateLevelStars('SELECT * FROM sensors;', 0, 3);
    expect(res.stars).toBe(2);
  });

  it('awards 1 star when final solution hint was revealed', () => {
    const res = calculateLevelStars('SELECT name, oxygen_pct FROM sensors;', 3, 3);
    expect(res.stars).toBe(1);
  });

  it('awards 2 stars when index is required by level but not used', () => {
    const res = calculateLevelStars('SELECT id FROM logs WHERE code = 5;', 0, 3, {
      requiresIndex: true,
      usesIndex: false,
    });
    expect(res.stars).toBe(2);
  });

  it('awards 2 stars when 2 of 3 hints were revealed', () => {
    const res = calculateLevelStars('SELECT name, oxygen_pct FROM sensors;', 2, 3);
    expect(res.stars).toBe(2);
  });

  it('does not penalize SELECT * inside a clean CTE query', () => {
    const res = calculateLevelStars(
      'WITH filtered AS (SELECT unit_name, power_kw FROM power_loads) SELECT * FROM filtered;',
      0,
      3,
    );
    expect(res.stars).toBe(3);
  });

  it('matches bigint and number values equally and flags inverted 2-column order', () => {
    const bigintMatch = compareQueryResults(
      { columns: ['sector', 'total_kw'], rows: [['Casco', 600]] },
      { columns: ['sector', 'total_kw'], rows: [['Casco', 600n]] },
    );
    expect(bigintMatch.passed).toBe(true);

    const swapped = compareQueryResults(
      { columns: ['oxygen_pct', 'name'], rows: [[98.4, 'O2-ALPHA']] },
      { columns: ['name', 'oxygen_pct'], rows: [['O2-ALPHA', 98.4]] },
    );
    expect(swapped.passed).toBe(false);
    expect(swapped.messagePtBr).toContain('invertida');
  });

  it('translates ambiguous column (42702) and invalid syntax type (22P02)', () => {
    const amb = translatePgError({
      code: '42702',
      message: 'column reference "id" is ambiguous',
    });
    expect(amb.friendlyHintPtBr).toContain('mais de uma tabela');

    const badType = translatePgError({
      code: '22P02',
      message: 'invalid input syntax for type boolean: "sim"',
    });
    expect(badType.friendlyHintPtBr).toContain('true ou false');
  });
});
