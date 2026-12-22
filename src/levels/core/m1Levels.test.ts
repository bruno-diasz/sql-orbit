import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { getLevelLockState, m1Levels } from './m1Levels';
import { compareQueryResults, translatePgError } from '../../engines/validator';
import { evaluateBonusContract } from '../../engines/telemetryBenchmarks';

async function runInSchema(
  db: PGlite,
  schema: string,
  seedSql: string,
  query: string,
  dmlVerifyQuery?: string,
) {
  await db.exec(`DROP SCHEMA IF EXISTS ${schema} CASCADE;`);
  await db.exec(`CREATE SCHEMA ${schema};`);
  await db.exec(`SET search_path TO ${schema}, public;`);
  await db.exec(seedSql);
  if (dmlVerifyQuery) {
    await db.exec(query);
    const res = await db.query(dmlVerifyQuery, undefined, { rowMode: 'array' });
    const columns = res.fields.map((f) => f.name);
    const rows = res.rows as unknown[][];
    return { columns, rows };
  }
  const res = await db.query(query, undefined, { rowMode: 'array' });
  const columns = res.fields.map((f) => f.name);
  const rows = res.rows as unknown[][];
  return { columns, rows };
}

describe('Core levels end-to-end against real PGlite WASM', () => {
  it('validates all reference queries on both visible and hidden seeds', async () => {
    const db = new PGlite();
    await db.waitReady;

    try {
      for (const level of m1Levels) {
        const visible = await runInSchema(
          db,
          'test_vis',
          level.seedSql,
          level.referenceQuery,
          level.dmlVerifyQuery,
        );
        const visibleCheck = compareQueryResults(visible, visible, level.validationOptions);
        expect(visibleCheck.passed, `${level.id} visible seed`).toBe(true);
        expect(visible.rows.length, `${level.id} should return rows`).toBeGreaterThan(0);

        if (level.hiddenSeedSql) {
          const hidden = await runInSchema(
            db,
            'test_hid',
            level.hiddenSeedSql,
            level.referenceQuery,
            level.dmlVerifyQuery,
          );
          const hiddenCheck = compareQueryResults(hidden, hidden, level.validationOptions);
          expect(hiddenCheck.passed, `${level.id} hidden seed`).toBe(true);
        }
      }
    } finally {
      await db.close();
    }
  });

  it('catches wrong order on core-03 and translates missing column error on core-01', async () => {
    const db = new PGlite();
    await db.waitReady;

    try {
      const core03 = m1Levels.find((l) => l.id === 'core-03')!;
      const expected = await runInSchema(db, 't03', core03.seedSql, core03.referenceQuery);
      const wrongOrder = await runInSchema(
        db,
        't03_wrong',
        core03.seedSql,
        'SELECT callsign, delay_minutes FROM incoming_ships WHERE delay_minutes >= 95 ORDER BY delay_minutes ASC LIMIT 3;',
      );
      const check = compareQueryResults(wrongOrder, expected, core03.validationOptions);
      expect(check.passed).toBe(false);
      expect(check.reason).toBe('order_mismatch');

      const core01 = m1Levels.find((l) => l.id === 'core-01')!;
      await expect(
        runInSchema(db, 't01_err', core01.seedSql, 'SELECT nope FROM sensors;'),
      ).rejects.toSatisfy((err: unknown) => {
        const translated = translatePgError(err);
        return translated.friendlyHintPtBr.includes('nope');
      });

      const hardcoded = "SELECT 'O2-ALPHA', 98.40 UNION ALL SELECT 'O2-BETA', 96.15 UNION ALL SELECT 'O2-GAMMA', 99.10 UNION ALL SELECT 'O2-DELTA', 91.80 UNION ALL SELECT 'O2-EPSILON', 94.25";
      const visExpected = await runInSchema(db, 't01_v', core01.seedSql, core01.referenceQuery);
      const visHardcoded = await runInSchema(db, 't01_vh', core01.seedSql, hardcoded);
      expect(compareQueryResults(visHardcoded, visExpected, core01.validationOptions).passed).toBe(true);

      const hidExpected = await runInSchema(db, 't01_h', core01.hiddenSeedSql!, core01.referenceQuery);
      const hidHardcoded = await runInSchema(db, 't01_hh', core01.hiddenSeedSql!, hardcoded);
      expect(compareQueryResults(hidHardcoded, hidExpected, core01.validationOptions).passed).toBe(false);
    } finally {
      await db.close();
    }
  });

  it('validates core-04 debug starter fails, core-06 DML deletes only resolved alerts, and core-07 joins correctly', async () => {
    const db = new PGlite();
    await db.waitReady;

    try {
      const core04 = m1Levels.find((l) => l.id === 'core-04')!;
      const expected04 = await runInSchema(db, 't04_e', core04.seedSql, core04.referenceQuery);
      const broken04 = await runInSchema(db, 't04_b', core04.seedSql, core04.starterQuery!);
      expect(broken04.rows.length).toBe(0);
      expect(compareQueryResults(broken04, expected04, core04.validationOptions).passed).toBe(false);

      const core06 = m1Levels.find((l) => l.id === 'core-06')!;
      const after06 = await runInSchema(
        db,
        't06_v',
        core06.seedSql,
        core06.referenceQuery,
        core06.dmlVerifyQuery,
      );
      expect(after06.rows.length).toBe(3);

      const after06Hidden = await runInSchema(
        db,
        't06_h',
        core06.hiddenSeedSql!,
        core06.referenceQuery,
        core06.dmlVerifyQuery,
      );
      expect(after06Hidden.rows.length).toBe(2);

      const core07 = m1Levels.find((l) => l.id === 'core-07')!;
      const joined07 = await runInSchema(db, 't07_v', core07.seedSql, core07.referenceQuery);
      expect(joined07.columns.length).toBe(3);
      expect(joined07.rows.length).toBe(4);

      const joined07Hidden = await runInSchema(
        db,
        't07_h',
        core07.hiddenSeedSql!,
        core07.referenceQuery,
      );
      const leftJoin07Hidden = await runInSchema(
        db,
        't07_hl',
        core07.hiddenSeedSql!,
        'SELECT c.name, c.role, m.module_name FROM crew_members c LEFT JOIN station_modules m ON c.module_id = m.id;',
      );
      expect(joined07Hidden.rows.length).toBe(2);
      expect(leftJoin07Hidden.rows.length).toBe(3);
      expect(compareQueryResults(leftJoin07Hidden, joined07Hidden, core07.validationOptions).passed).toBe(false);
    } finally {
      await db.close();
    }
  });

  it('validates core-08 debug starter fails, core-09 HAVING sums, and core-10 CTE equals subquery', async () => {
    const db = new PGlite();
    await db.waitReady;

    try {
      const core08 = m1Levels.find((l) => l.id === 'core-08')!;
      const exp08 = await runInSchema(db, 't08_e', core08.seedSql, core08.referenceQuery);
      const broken08 = await runInSchema(db, 't08_b', core08.seedSql, core08.starterQuery!);
      expect(exp08.rows.length).toBe(2);
      expect(broken08.rows.length).toBe(3);
      expect(compareQueryResults(broken08, exp08, core08.validationOptions).passed).toBe(false);

      const core09 = m1Levels.find((l) => l.id === 'core-09')!;
      const vis09 = await runInSchema(db, 't09_v', core09.seedSql, core09.referenceQuery);
      const hid09 = await runInSchema(db, 't09_h', core09.hiddenSeedSql!, core09.referenceQuery);
      const hid09Gte = await runInSchema(
        db,
        't09_h_gte',
        core09.hiddenSeedSql!,
        'SELECT sector, COUNT(*) AS units, SUM(power_kw) AS total_kw FROM power_loads GROUP BY sector HAVING SUM(power_kw) >= 500;',
      );
      expect(vis09.columns.length).toBe(3);
      expect(vis09.rows.length).toBe(2);
      expect(hid09.rows.length).toBe(1);
      expect(hid09Gte.rows.length).toBe(2);
      expect(compareQueryResults(hid09Gte, hid09, core09.validationOptions).passed).toBe(false);

      const core10 = m1Levels.find((l) => l.id === 'core-10')!;
      const sub10 = await runInSchema(db, 't10_sub', core10.seedSql, core10.referenceQuery);
      const cte10 = await runInSchema(
        db,
        't10_cte',
        core10.seedSql,
        'WITH avg_power AS (SELECT AVG(power_kw) AS media FROM power_loads) SELECT p.unit_name, p.power_kw FROM power_loads p CROSS JOIN avg_power a WHERE p.power_kw > a.media;',
      );
      expect(compareQueryResults(cte10, sub10, core10.validationOptions).passed).toBe(true);

      const sub10Hidden = await runInSchema(db, 't10_hs', core10.hiddenSeedSql!, core10.referenceQuery);
      const cte10Hidden = await runInSchema(
        db,
        't10_hc',
        core10.hiddenSeedSql!,
        'WITH avg_power AS (SELECT AVG(power_kw) AS media FROM power_loads) SELECT p.unit_name, p.power_kw FROM power_loads p CROSS JOIN avg_power a WHERE p.power_kw > a.media;',
      );
      const gte10Hidden = await runInSchema(
        db,
        't10_hg',
        core10.hiddenSeedSql!,
        'SELECT unit_name, power_kw FROM power_loads WHERE power_kw >= (SELECT AVG(power_kw) FROM power_loads);',
      );
      expect(compareQueryResults(cte10Hidden, sub10Hidden, core10.validationOptions).passed).toBe(true);
      expect(sub10Hidden.rows.length).toBe(2);
      expect(gte10Hidden.rows.length).toBe(3);
      expect(compareQueryResults(gte10Hidden, sub10Hidden, core10.validationOptions).passed).toBe(false);
    } finally {
      await db.close();
    }
  });

  it('validates wave unlocking and core-update / core-groupby bridge levels', async () => {
    expect(m1Levels.length).toBe(14);
    expect(m1Levels.map((l) => l.order)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14,
    ]);
    for (const level of m1Levels) {
      expect(level.takeawayPtBr?.trim().length, `${level.id} takeawayPtBr`).toBeGreaterThan(0);
      expect(level.takeawayPtBr?.includes('—'), `${level.id} no em dash`).toBe(false);
    }

    expect(getLevelLockState('core-01', m1Levels, {}).unlocked).toBe(true);
    const lock05 = getLevelLockState('core-like-between', m1Levels, {});
    expect(lock05.unlocked).toBe(false);
    expect(lock05.reasonPtBr).toContain('Onda 1 (S01-S04)');
    expect(
      getLevelLockState('core-like-between', m1Levels, { 'core-01': 'ok', 'core-02': 'ok' }).unlocked,
    ).toBe(true);
    expect(
      getLevelLockState('core-05', m1Levels, { 'core-01': 'ok', 'core-02': 'ok' }).unlocked,
    ).toBe(true);
    const lock07 = getLevelLockState('core-07', m1Levels, { 'core-01': 'ok', 'core-02': 'ok' });
    expect(lock07.unlocked).toBe(false);
    expect(lock07.reasonPtBr).toContain('Onda 2 (S05-S09)');
    expect(
      getLevelLockState('core-07', m1Levels, {
        'core-01': 'ok',
        'core-02': 'ok',
        'core-05': 'ok',
        'core-update': 'ok',
      }).unlocked,
    ).toBe(true);
    const lockGrp = getLevelLockState('core-groupby', m1Levels, {
      'core-05': 'ok',
      'core-update': 'ok',
    });
    expect(lockGrp.unlocked).toBe(false);
    expect(lockGrp.reasonPtBr).toContain('Onda 3 (S10-S11)');
    expect(
      getLevelLockState('core-groupby', m1Levels, { 'core-07': 'ok', 'core-08': 'ok' }).unlocked,
    ).toBe(true);

    const db = new PGlite();
    await db.waitReady;
    try {
      const upd = m1Levels.find((l) => l.id === 'core-update')!;
      const updRes = await runInSchema(db, 't_upd', upd.seedSql, upd.referenceQuery, upd.dmlVerifyQuery);
      const criticalAfter = updRes.rows.filter((r) => r[2] === 'CRITICO');
      expect(criticalAfter.every((r) => Number(r[3]) === 100)).toBe(true);

      const updHiddenExpected = await runInSchema(
        db,
        't_upd_h',
        upd.hiddenSeedSql!,
        upd.referenceQuery,
        upd.dmlVerifyQuery,
      );
      const updHiddenCheat = await runInSchema(
        db,
        't_upd_hc',
        upd.hiddenSeedSql!,
        'UPDATE valve_pressure SET pressure_kpa = 100.0 WHERE pressure_kpa < 95;',
        upd.dmlVerifyQuery,
      );
      expect(compareQueryResults(updHiddenCheat, updHiddenExpected, upd.validationOptions).passed).toBe(false);

      const grp = m1Levels.find((l) => l.id === 'core-groupby')!;
      const grpRes = await runInSchema(db, 't_grp', grp.seedSql, grp.referenceQuery);
      expect(grpRes.rows.length).toBe(3);

      const grpHidden = await runInSchema(db, 't_grp_h', grp.hiddenSeedSql!, grp.referenceQuery);
      const grpCounts = grpHidden.rows.map((r) => Number(r[1])).sort((a, b) => a - b);
      expect(grpCounts).toEqual([1, 3]);
    } finally {
      await db.close();
    }
  });

  it('validates core-like-between boundaries and core-insert DML on both seeds', async () => {
    const db = new PGlite();
    await db.waitReady;
    try {
      const likeBetween = m1Levels.find((l) => l.id === 'core-like-between')!;
      const lbVis = await runInSchema(db, 't_lb_v', likeBetween.seedSql, likeBetween.referenceQuery);
      expect(lbVis.columns.length).toBe(3);
      expect(lbVis.rows.length).toBe(3);
      expect(lbVis.rows.map((r) => r[0]).sort()).toEqual(['TH-101', 'TH-104', 'TH-109']);

      const lbVisExclusive = await runInSchema(
        db,
        't_lb_vx',
        likeBetween.seedSql,
        "SELECT sensor_code, zone, temp_c FROM thermal_nodes WHERE sensor_code LIKE 'TH-%' AND temp_c > 20 AND temp_c < 30;",
      );
      expect(lbVisExclusive.rows.length).toBe(1);
      expect(compareQueryResults(lbVisExclusive, lbVis, likeBetween.validationOptions).passed).toBe(false);

      const lbHid = await runInSchema(
        db,
        't_lb_h',
        likeBetween.hiddenSeedSql!,
        likeBetween.referenceQuery,
      );
      expect(lbHid.rows.length).toBe(2);
      expect(lbHid.rows.map((r) => r[0]).sort()).toEqual(['TH-301', 'TH-302']);

      const lbHidWildcard = await runInSchema(
        db,
        't_lb_hw',
        likeBetween.hiddenSeedSql!,
        "SELECT sensor_code, zone, temp_c FROM thermal_nodes WHERE sensor_code LIKE '%TH-%' AND temp_c BETWEEN 20 AND 30;",
      );
      expect(lbHidWildcard.rows.length).toBe(3);
      expect(compareQueryResults(lbHidWildcard, lbHid, likeBetween.validationOptions).passed).toBe(false);

      const ins = m1Levels.find((l) => l.id === 'core-insert')!;
      const insVis = await runInSchema(
        db,
        't_ins_v',
        ins.seedSql,
        ins.referenceQuery,
        ins.dmlVerifyQuery,
      );
      expect(insVis.rows.length).toBe(4);
      expect(insVis.rows[insVis.rows.length - 1]).toEqual(['SOS-09', 'Doca', true]);

      const insHid = await runInSchema(
        db,
        't_ins_h',
        ins.hiddenSeedSql!,
        ins.referenceQuery,
        ins.dmlVerifyQuery,
      );
      expect(insHid.rows.length).toBe(3);
      expect(insHid.rows[insHid.rows.length - 1]).toEqual(['SOS-09', 'Doca', true]);

      const insWrongActive = await runInSchema(
        db,
        't_ins_hf',
        ins.hiddenSeedSql!,
        "INSERT INTO emergency_beacons (code, sector, active) VALUES ('SOS-09', 'Doca', false);",
        ins.dmlVerifyQuery,
      );
      expect(compareQueryResults(insWrongActive, insHid, ins.validationOptions).passed).toBe(false);
    } finally {
      await db.close();
    }
  });

  it('validates speakers, Protocolo Eclipse copy hygiene, and bonus contracts across all 14 levels', () => {
    expect(m1Levels.length).toBe(14);

    for (const lvl of m1Levels) {
      expect(lvl.speakerId, `${lvl.id} speakerId`).toBeDefined();
      expect(lvl.briefingSpeakerId, `${lvl.id} briefingSpeakerId`).toBe(lvl.speakerId);
      expect(lvl.bonusContract, `${lvl.id} bonusContract`).toBeDefined();
      expect(lvl.bonusContract!.energyBonus, `${lvl.id} energyBonus`).toBeGreaterThan(0);

      const textFields: Array<[string, string | undefined]> = [
        ['briefingPtBr', lvl.briefingPtBr],
        ['objectivePtBr', lvl.objectivePtBr],
        ['crisisLinePtBr', lvl.crisisLinePtBr],
        ['victoryLinePtBr', lvl.victoryLinePtBr],
        ['victoryNextHookPtBr', lvl.victoryNextHookPtBr],
        ['takeawayPtBr', lvl.takeawayPtBr],
        ['bonusContract.descriptionPtBr', lvl.bonusContract?.descriptionPtBr],
      ];

      for (const [field, value] of textFields) {
        expect(value?.includes('—') ?? false, `${lvl.id} ${field} no em dash`).toBe(false);
      }

      if (lvl.introDialoguePtBr) {
        for (const [idx, line] of lvl.introDialoguePtBr.entries()) {
          expect(line.includes('—'), `${lvl.id} introDialoguePtBr[${idx}] no em dash`).toBe(false);
        }
      }

      if (lvl.id !== 'core-10') {
        expect(
          evaluateBonusContract(lvl.referenceQuery, lvl.bonusContract),
          `${lvl.id} referenceQuery should satisfy bonusContract`,
        ).toBe(true);
      }
    }

    const core10 = m1Levels.find((l) => l.id === 'core-10')!;
    const cteQuery =
      'WITH avg_power AS (SELECT AVG(power_kw) AS media FROM power_loads) SELECT p.unit_name, p.power_kw FROM power_loads p CROSS JOIN avg_power a WHERE p.power_kw > a.media;';
    expect(evaluateBonusContract(cteQuery, core10.bonusContract)).toBe(true);
    expect(evaluateBonusContract(core10.referenceQuery, core10.bonusContract)).toBe(false);
  });
});
