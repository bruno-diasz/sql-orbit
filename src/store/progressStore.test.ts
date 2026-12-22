import { beforeEach, describe, expect, it, vi } from 'vitest';

const storageMap = vi.hoisted(() => {
  const map = new Map<string, string>();
  const localStorageStub = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => {
      map.clear();
    },
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    get length() {
      return map.size;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: localStorageStub,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: localStorageStub },
    configurable: true,
    writable: true,
  });
  return map;
});

import { m1Levels } from '../levels/core/m1Levels';
import { useProgressStore, type SavePayload } from './progressStore';

const level1 = m1Levels[0];
const level2 = m1Levels[1];

describe('progressStore save export/import', () => {
  beforeEach(() => {
    storageMap.clear();
    useProgressStore.getState().resetProgress();
    useProgressStore.setState({
      soundEnabled: true,
      musicEnabled: true,
    });
  });

  it('exportSaveJson produces a valid v1 payload with completedLevels, levelStars, soundEnabled and musicEnabled', () => {
    const store = useProgressStore.getState();
    store.completeLevel(level1.id, 'SELECT name, oxygen_pct FROM sensors;', level1.energyReward, 2);
    store.setDraftQuery(level2.id, 'SELECT * FROM modules;');
    store.setActiveLevel(level2.id);
    store.toggleSound();
    store.markIntroSeen();

    const raw = useProgressStore.getState().exportSaveJson();
    const parsed = JSON.parse(raw) as SavePayload;

    expect(parsed.version).toBe(1);
    expect(parsed.completedLevels).toEqual({
      [level1.id]: 'SELECT name, oxygen_pct FROM sensors;',
    });
    expect(parsed.levelStars).toEqual({
      [level1.id]: 2,
    });
    expect(parsed.draftQueries).toEqual({
      [level2.id]: 'SELECT * FROM modules;',
    });
    expect(parsed.activeLevelId).toBe(level2.id);
    expect(parsed.totalEnergy).toBe(level1.energyReward);
    expect(parsed.soundEnabled).toBe(false);
    expect(parsed.musicEnabled).toBe(true);
    expect(parsed.hasSeenIntro).toBe(true);
  });

  it('importSaveJson rejects corrupted JSON without mutating existing state', () => {
    useProgressStore.getState().completeLevel(level1.id, 'SELECT 1;', level1.energyReward, 3);
    const result = useProgressStore.getState().importSaveJson('{ invalid json');

    expect(result.ok).toBe(false);
    expect(result.messagePtBr.length).toBeGreaterThan(0);
    expect(useProgressStore.getState().completedLevels).toEqual({ [level1.id]: 'SELECT 1;' });
    expect(useProgressStore.getState().totalEnergy).toBe(level1.energyReward);
  });

  it('importSaveJson rejects version different from 1 and non-object payloads', () => {
    const cases = [
      'null',
      '[]',
      '"hello"',
      '42',
      JSON.stringify({ completedLevels: {} }),
      JSON.stringify({ version: 2, completedLevels: {} }),
      JSON.stringify({ version: 0, completedLevels: {} }),
    ];

    for (const raw of cases) {
      const result = useProgressStore.getState().importSaveJson(raw);
      expect(result.ok).toBe(false);
    }

    expect(useProgressStore.getState().completedLevels).toEqual({});
    expect(useProgressStore.getState().totalEnergy).toBe(0);
  });

  it('importSaveJson rejects missing or invalid completedLevels', () => {
    const cases = [
      JSON.stringify({ version: 1 }),
      JSON.stringify({ version: 1, completedLevels: null }),
      JSON.stringify({ version: 1, completedLevels: [] }),
      JSON.stringify({ version: 1, completedLevels: 'bad' }),
      JSON.stringify({ version: 1, completedLevels: 123 }),
    ];

    for (const raw of cases) {
      const result = useProgressStore.getState().importSaveJson(raw);
      expect(result.ok).toBe(false);
    }
  });

  it('importSaveJson restores valid state, recalculates totalEnergy, sanitizes invalid IDs/values and restores audio preferences', () => {
    const payload = {
      version: 1,
      completedLevels: {
        [level1.id]: 'SELECT name, oxygen_pct FROM sensors;',
        [level2.id]: 'SELECT * FROM modules;',
        'fake-level-99': 'SELECT 1;',
        [m1Levels[2].id]: 999,
      },
      levelStars: {
        [level1.id]: 2,
        [level2.id]: 5,
        'fake-level-99': 1,
      },
      draftQueries: {
        [level1.id]: 'SELECT name FROM sensors;',
        'ghost-id': 'DROP TABLE users;',
        [level2.id]: 42,
      },
      activeLevelId: 'invalid-level',
      totalEnergy: 999999,
      soundEnabled: false,
      musicEnabled: false,
    };

    const result = useProgressStore.getState().importSaveJson(JSON.stringify(payload));
    expect(result.ok).toBe(true);

    const state = useProgressStore.getState();
    expect(state.completedLevels).toEqual({
      [level1.id]: 'SELECT name, oxygen_pct FROM sensors;',
      [level2.id]: 'SELECT * FROM modules;',
    });
    expect(state.levelStars).toEqual({
      [level1.id]: 2,
      [level2.id]: 3,
    });
    expect(state.draftQueries).toEqual({
      [level1.id]: 'SELECT name FROM sensors;',
    });
    expect(state.activeLevelId).toBe(level1.id);
    expect(state.totalEnergy).toBe(level1.energyReward + level2.energyReward);
    expect(state.soundEnabled).toBe(false);
    expect(state.musicEnabled).toBe(false);
    expect(state.hasSeenIntro).toBe(true);
  });

  it('importSaveJson preserves current soundEnabled/musicEnabled when omitted in payload', () => {
    useProgressStore.setState({ soundEnabled: false, musicEnabled: true });
    const payload = {
      version: 1,
      completedLevels: {},
      draftQueries: {},
      activeLevelId: level2.id,
      totalEnergy: 0,
    };

    const result = useProgressStore.getState().importSaveJson(JSON.stringify(payload));
    expect(result.ok).toBe(true);

    const state = useProgressStore.getState();
    expect(state.soundEnabled).toBe(false);
    expect(state.musicEnabled).toBe(true);
    expect(state.activeLevelId).toBe(level2.id);
    expect(state.hasSeenIntro).toBe(false);
  });

  it('completeLevel awards base energy plus bonus energy on first completion when bonus contract is achieved', () => {
    const bonusEnergy = level1.bonusContract?.energyBonus ?? 25;
    useProgressStore
      .getState()
      .completeLevel(
        level1.id,
        'SELECT name, oxygen_pct FROM sensors;',
        level1.energyReward,
        3,
        true,
        true,
        bonusEnergy,
      );

    const state = useProgressStore.getState();
    expect(state.bonusCompletedLevels[level1.id]).toBe(true);
    expect(state.totalEnergy).toBe(level1.energyReward + bonusEnergy);
  });

  it('completeLevel adds only bonusEnergy when upgrading a previously completed level and never duplicates bonus energy', () => {
    const bonusEnergy = level1.bonusContract?.energyBonus ?? 25;
    const store = useProgressStore.getState();

    // First completion without bonus
    store.completeLevel(
      level1.id,
      'SELECT * FROM sensors;',
      level1.energyReward,
      2,
      true,
      false,
      bonusEnergy,
    );
    expect(useProgressStore.getState().totalEnergy).toBe(level1.energyReward);
    expect(useProgressStore.getState().bonusCompletedLevels[level1.id]).toBeUndefined();

    // Replay achieving bonus: must add only +bonusEnergy
    store.completeLevel(
      level1.id,
      'SELECT name, oxygen_pct FROM sensors;',
      level1.energyReward,
      3,
      false,
      true,
      bonusEnergy,
    );
    expect(useProgressStore.getState().totalEnergy).toBe(level1.energyReward + bonusEnergy);
    expect(useProgressStore.getState().bonusCompletedLevels[level1.id]).toBe(true);

    // Repeat with bonus again: must not duplicate base or bonus energy
    store.completeLevel(
      level1.id,
      'SELECT name, oxygen_pct FROM sensors;',
      level1.energyReward,
      3,
      false,
      true,
      bonusEnergy,
    );
    expect(useProgressStore.getState().totalEnergy).toBe(level1.energyReward + bonusEnergy);
  });

  it('exportSaveJson and importSaveJson preserve bonusCompletedLevels, sanitize invalid entries and recompute totalEnergy', () => {
    const bonus1 = level1.bonusContract?.energyBonus ?? 0;

    useProgressStore
      .getState()
      .completeLevel(level1.id, 'SELECT name, oxygen_pct FROM sensors;', level1.energyReward, 3, true, true, bonus1);

    const exportedRaw = useProgressStore.getState().exportSaveJson();
    const exported = JSON.parse(exportedRaw) as SavePayload;
    expect(exported.bonusCompletedLevels).toEqual({ [level1.id]: true });

    const dirtyPayload = {
      version: 1,
      completedLevels: {
        [level1.id]: 'SELECT name, oxygen_pct FROM sensors;',
        [level2.id]: 'SELECT name FROM modules;',
      },
      bonusCompletedLevels: {
        [level1.id]: true,
        [level2.id]: 'yes',
        [m1Levels[2].id]: true, // not completed, must be stripped
        'invalid-id': true,
      },
      draftQueries: {},
      activeLevelId: level1.id,
      totalEnergy: 999999,
    };

    const result = useProgressStore.getState().importSaveJson(JSON.stringify(dirtyPayload));
    expect(result.ok).toBe(true);

    const state = useProgressStore.getState();
    expect(state.bonusCompletedLevels).toEqual({ [level1.id]: true });
    expect(state.totalEnergy).toBe(level1.energyReward + level2.energyReward + bonus1);
  });
});
