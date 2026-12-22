import { describe, expect, it } from 'vitest';
import {
  buildTelemetryComparison,
  countSqlTokens,
  evaluateBonusContract,
  stripCommentsAndStrings,
} from './telemetryBenchmarks';
import type { BonusContractDefinition } from './types';

describe('stripCommentsAndStrings', () => {
  it('removes line and block comments and replaces string literals with spaces', () => {
    const sql = `
      -- comentario com 'aspas'
      SELECT name, 'O''Brien -- fake' /* bloco */
      FROM sensors
      WHERE status = 'active';
    `;
    const stripped = stripCommentsAndStrings(sql);
    expect(stripped).not.toContain('comentario');
    expect(stripped).not.toContain('bloco');
    expect(stripped).not.toContain('Brien');
    expect(stripped).not.toContain('active');
    expect(stripped).toContain('SELECT name');
    expect(stripped).toContain('FROM sensors');
  });
});

describe('countSqlTokens', () => {
  it('counts string literals as a single token and ignores comments and semicolons', () => {
    const withoutSemi = "SELECT name FROM sensors WHERE status = 'ok -- not comment' AND val >= 10.5";
    const withSemi = `${withoutSemi}; -- trailing note`;

    expect(countSqlTokens(withoutSemi)).toBe(12);
    expect(countSqlTokens(withSemi)).toBe(12);
  });

  it('handles escaped quotes inside literals and multi-char json/comparison operators', () => {
    const sql = "SELECT payload->>'code' FROM logs WHERE meta @> '{}' AND code <> 'a''b'";
    expect(countSqlTokens(sql)).toBe(14);
  });
});

describe('evaluateBonusContract', () => {
  it('returns false when no contract is provided', () => {
    expect(evaluateBonusContract('SELECT id FROM sensors;', undefined)).toBe(false);
  });

  it('rejects SELECT * variants even when rule would pass, while allowing COUNT(*)', () => {
    const maxTokensContract: BonusContractDefinition = {
      descriptionPtBr: 'Query enxuta',
      energyBonus: 25,
      rule: { kind: 'max_tokens', maxTokens: 20 },
    };

    expect(evaluateBonusContract('SELECT * FROM sensors;', maxTokensContract)).toBe(false);
    expect(evaluateBonusContract('SELECT DISTINCT * FROM sensors;', maxTokensContract)).toBe(false);
    expect(evaluateBonusContract('SELECT name, * FROM sensors;', maxTokensContract)).toBe(false);
    expect(evaluateBonusContract('SELECT s.* FROM sensors s;', maxTokensContract)).toBe(false);
    expect(evaluateBonusContract('WITH c AS (SELECT * FROM sensors) SELECT id FROM c;', maxTokensContract)).toBe(false);
    expect(evaluateBonusContract('SELECT COUNT(*) FROM sensors;', maxTokensContract)).toBe(true);
    expect(evaluateBonusContract('SELECT COUNT(*) AS total FROM sensors;', maxTokensContract)).toBe(true);
  });

  it('evaluates max_tokens accurately and rejects empty queries', () => {
    const contract: BonusContractDefinition = {
      descriptionPtBr: 'No maximo 6 tokens',
      energyBonus: 25,
      rule: { kind: 'max_tokens', maxTokens: 6 },
    };

    expect(evaluateBonusContract('', contract)).toBe(false);
    expect(evaluateBonusContract('SELECT name, val FROM sensors;', contract)).toBe(true);
    expect(evaluateBonusContract('SELECT name, val FROM sensors WHERE val > 1;', contract)).toBe(false);
  });

  it('evaluates require_cte rule', () => {
    const contract: BonusContractDefinition = {
      descriptionPtBr: 'Use CTE',
      energyBonus: 25,
      rule: { kind: 'require_cte' },
    };

    expect(evaluateBonusContract('SELECT name FROM sensors;', contract)).toBe(false);
    expect(
      evaluateBonusContract(
        'WITH ativos AS (SELECT name FROM sensors) SELECT name FROM ativos;',
        contract,
      ),
    ).toBe(true);
  });

  it('evaluates require_table_alias rule including JOIN after unaliased FROM', () => {
    const contract: BonusContractDefinition = {
      descriptionPtBr: 'Use alias de tabela',
      energyBonus: 25,
      rule: { kind: 'require_table_alias' },
    };

    expect(evaluateBonusContract('SELECT name FROM sensors WHERE id = 1;', contract)).toBe(false);
    expect(evaluateBonusContract('SELECT sensors.name FROM sensors WHERE sensors.id = 1;', contract)).toBe(false);
    expect(evaluateBonusContract('SELECT name FROM sensors s WHERE id = 1;', contract)).toBe(false);
    expect(evaluateBonusContract('SELECT s.name FROM sensors s WHERE s.id = 1;', contract)).toBe(true);
    expect(
      evaluateBonusContract(
        'SELECT c.name FROM modules JOIN crew c ON c.module_id = modules.id;',
        contract,
      ),
    ).toBe(true);
  });

  it('evaluates require_as_alias rule without false positive from CTE syntax', () => {
    const contract: BonusContractDefinition = {
      descriptionPtBr: 'Projete alias com AS',
      energyBonus: 25,
      rule: { kind: 'require_as_alias' },
    };

    expect(evaluateBonusContract('SELECT COUNT(*) FROM sensors;', contract)).toBe(false);
    expect(
      evaluateBonusContract('WITH c AS (SELECT id FROM sensors) SELECT id FROM c;', contract),
    ).toBe(false);
    expect(evaluateBonusContract('SELECT COUNT(*) AS total FROM sensors;', contract)).toBe(true);
  });
});

describe('buildTelemetryComparison', () => {
  const ref = 'SELECT name, val FROM sensors;';

  it('places matching token count at reference bin index 2 with 7 bins', () => {
    const cmp = buildTelemetryComparison(ref, ref, 5);
    expect(cmp.tokenMetric.bins).toHaveLength(7);
    expect(cmp.latencyMetric.bins).toHaveLength(7);
    expect(cmp.tokenMetric.playerBinIndex).toBe(2);
    expect(cmp.tokenMetric.summaryPtBr).toBe('No alvo de referência');
    expect(cmp.tokenMetric.labelPtBr).toBe('Concisão SQL');
    expect(cmp.tokenMetric.unitLabel).toBe('tokens');
    expect(cmp.latencyMetric.labelPtBr).toBe('Pulso de Execução');
    expect(cmp.latencyMetric.unitLabel).toBe('ms');
    expect(cmp.latencyMetric.referenceValue).toBe(5);
  });

  it('maps token diffs across all 7 bins (0..6)', () => {
    const refQuery = 'SELECT a, b, c FROM t WHERE x = 1;';
    expect(buildTelemetryComparison('SELECT a FROM t;', refQuery, 4).tokenMetric.playerBinIndex).toBe(0);
    expect(
      buildTelemetryComparison('SELECT a, b, c FROM t WHERE x 1;', refQuery, 4).tokenMetric.playerBinIndex,
    ).toBe(1);
    expect(
      buildTelemetryComparison('SELECT a, b, c FROM t WHERE x = 1 AND y;', refQuery, 4).tokenMetric.playerBinIndex,
    ).toBe(3);
    expect(
      buildTelemetryComparison('SELECT a, b, c FROM t WHERE x = 1 AND y = 2;', refQuery, 4).tokenMetric.playerBinIndex,
    ).toBe(4);
    expect(
      buildTelemetryComparison('SELECT a, b, c FROM t WHERE x = 1 AND y = 2 AND z = 3;', refQuery, 4).tokenMetric.playerBinIndex,
    ).toBe(5);
    expect(
      buildTelemetryComparison(
        'SELECT a, b, c FROM t WHERE x = 1 AND y = 2 AND z = 3 AND w = 4 AND k = 5;',
        refQuery,
        4,
      ).tokenMetric.playerBinIndex,
    ).toBe(6);
  });

  it('maps latency values across all 7 bins and clamps negative values to 0', () => {
    expect(buildTelemetryComparison(ref, ref, -3).latencyMetric.playerValue).toBe(0);
    expect(buildTelemetryComparison(ref, ref, 1.8).latencyMetric.playerBinIndex).toBe(0);
    expect(buildTelemetryComparison(ref, ref, 5).latencyMetric.playerBinIndex).toBe(1);
    expect(buildTelemetryComparison(ref, ref, 8.5).latencyMetric.playerBinIndex).toBe(2);
    expect(buildTelemetryComparison(ref, ref, 14).latencyMetric.playerBinIndex).toBe(3);
    expect(buildTelemetryComparison(ref, ref, 22).latencyMetric.playerBinIndex).toBe(4);
    expect(buildTelemetryComparison(ref, ref, 39).latencyMetric.playerBinIndex).toBe(5);
    expect(buildTelemetryComparison(ref, ref, 65).latencyMetric.playerBinIndex).toBe(6);
  });
});
