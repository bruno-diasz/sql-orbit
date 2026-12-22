import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { m1Levels } from '../levels/core/m1Levels';

export type StarCount = 1 | 2 | 3;

export interface SavePayload {
  version: 1;
  completedLevels: Record<string, string>;
  levelStars?: Record<string, StarCount>;
  bonusCompletedLevels?: Record<string, boolean>;
  draftQueries: Record<string, string>;
  activeLevelId: string;
  totalEnergy: number;
  firstTryStreak?: number;
  soundEnabled?: boolean;
  musicEnabled?: boolean;
  hasSeenIntro?: boolean;
}

interface ProgressState {
  version: 1;
  completedLevels: Record<string, string>;
  levelStars: Record<string, StarCount>;
  bonusCompletedLevels: Record<string, boolean>;
  draftQueries: Record<string, string>;
  activeLevelId: string;
  totalEnergy: number;
  firstTryStreak: number;
  soundEnabled: boolean;
  musicEnabled: boolean;
  hasSeenIntro: boolean;
  setActiveLevel: (levelId: string) => void;
  setDraftQuery: (levelId: string, query: string) => void;
  completeLevel: (
    levelId: string,
    query: string,
    energyReward: number,
    stars?: StarCount,
    isFirstTry?: boolean,
    bonusAchieved?: boolean,
    bonusEnergy?: number,
  ) => void;
  toggleSound: () => void;
  toggleMusic: () => void;
  markIntroSeen: () => void;
  resetProgress: () => void;
  exportSaveJson: () => string;
  importSaveJson: (rawJson: string) => { ok: boolean; messagePtBr: string };
}

const VALID_LEVEL_IDS = new Set(m1Levels.map((lvl) => lvl.id));

function computeEnergyFromCompleted(
  completedLevels: Record<string, string>,
  bonusCompletedLevels: Record<string, boolean> = {},
): number {
  return m1Levels.reduce((sum, lvl) => {
    const base = completedLevels[lvl.id] ? lvl.energyReward : 0;
    const bonus = bonusCompletedLevels[lvl.id] === true ? (lvl.bonusContract?.energyBonus ?? 0) : 0;
    return sum + base + bonus;
  }, 0);
}

export const useProgressStore = create<ProgressState>()(
  persist(
    (set, get) => ({
      version: 1,
      completedLevels: {},
      levelStars: {},
      bonusCompletedLevels: {},
      draftQueries: {},
      activeLevelId: m1Levels[0].id,
      totalEnergy: 0,
      firstTryStreak: 0,
      soundEnabled: true,
      musicEnabled: true,
      hasSeenIntro: false,

      setActiveLevel: (levelId) => {
        if (!VALID_LEVEL_IDS.has(levelId)) return;
        set({ activeLevelId: levelId });
      },

      setDraftQuery: (levelId, query) => {
        set((state) => ({
          draftQueries: {
            ...state.draftQueries,
            [levelId]: query,
          },
        }));
      },

      completeLevel: (
        levelId,
        query,
        energyReward,
        stars = 3,
        isFirstTry,
        bonusAchieved,
        bonusEnergy,
      ) => {
        set((state) => {
          const alreadyCompleted = Boolean(state.completedLevels[levelId]);
          const alreadyBonusCompleted = Boolean(state.bonusCompletedLevels[levelId]);
          const grantBonus = Boolean(bonusAchieved) && !alreadyBonusCompleted;
          const safeBonusEnergy = grantBonus ? Math.max(0, bonusEnergy ?? 0) : 0;
          const baseEnergyDelta = alreadyCompleted ? 0 : energyReward;
          const prevStars = state.levelStars[levelId] ?? 0;
          const bestStars = Math.max(prevStars, stars) as StarCount;
          const nextFirstTryStreak = alreadyCompleted
            ? state.firstTryStreak
            : isFirstTry === true
              ? state.firstTryStreak + 1
              : isFirstTry === false
                ? 0
                : state.firstTryStreak;
          return {
            completedLevels: {
              ...state.completedLevels,
              [levelId]: query,
            },
            levelStars: {
              ...state.levelStars,
              [levelId]: bestStars,
            },
            bonusCompletedLevels: grantBonus
              ? {
                  ...state.bonusCompletedLevels,
                  [levelId]: true,
                }
              : state.bonusCompletedLevels,
            totalEnergy: state.totalEnergy + baseEnergyDelta + safeBonusEnergy,
            firstTryStreak: nextFirstTryStreak,
          };
        });
      },

      toggleSound: () => {
        set((state) => ({ soundEnabled: !state.soundEnabled }));
      },

      toggleMusic: () => {
        set((state) => ({ musicEnabled: !state.musicEnabled }));
      },

      markIntroSeen: () => {
        set({ hasSeenIntro: true });
      },

      resetProgress: () => {
        set({
          completedLevels: {},
          levelStars: {},
          bonusCompletedLevels: {},
          draftQueries: {},
          activeLevelId: m1Levels[0].id,
          totalEnergy: 0,
          firstTryStreak: 0,
          hasSeenIntro: false,
        });
      },

      exportSaveJson: () => {
        const state = get();
        const payload: SavePayload = {
          version: 1,
          completedLevels: state.completedLevels,
          levelStars: state.levelStars,
          bonusCompletedLevels: state.bonusCompletedLevels,
          draftQueries: state.draftQueries,
          activeLevelId: state.activeLevelId,
          totalEnergy: state.totalEnergy,
          firstTryStreak: state.firstTryStreak,
          soundEnabled: state.soundEnabled,
          musicEnabled: state.musicEnabled,
          hasSeenIntro: state.hasSeenIntro,
        };
        return JSON.stringify(payload, null, 2);
      },

      importSaveJson: (rawJson) => {
        try {
          const parsed = JSON.parse(rawJson) as Partial<SavePayload>;
          if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) {
            return {
              ok: false,
              messagePtBr: 'Arquivo inválido: o formato não corresponde a um save OrbitSQL v1.',
            };
          }
          if (
            typeof parsed.completedLevels !== 'object' ||
            parsed.completedLevels === null ||
            Array.isArray(parsed.completedLevels)
          ) {
            return {
              ok: false,
              messagePtBr: 'Arquivo inválido: campo completedLevels ausente ou corrompido.',
            };
          }

          const sanitizedCompleted: Record<string, string> = {};
          for (const [key, val] of Object.entries(parsed.completedLevels)) {
            if (VALID_LEVEL_IDS.has(key) && typeof val === 'string') {
              sanitizedCompleted[key] = val;
            }
          }

          const sanitizedStars: Record<string, StarCount> = {};
          if (
            parsed.levelStars &&
            typeof parsed.levelStars === 'object' &&
            !Array.isArray(parsed.levelStars)
          ) {
            for (const [key, val] of Object.entries(parsed.levelStars)) {
              if (VALID_LEVEL_IDS.has(key) && (val === 1 || val === 2 || val === 3)) {
                sanitizedStars[key] = val;
              }
            }
          }
          for (const completedKey of Object.keys(sanitizedCompleted)) {
            if (!sanitizedStars[completedKey]) {
              sanitizedStars[completedKey] = 3;
            }
          }

          const sanitizedBonus: Record<string, boolean> = {};
          if (
            parsed.bonusCompletedLevels &&
            typeof parsed.bonusCompletedLevels === 'object' &&
            !Array.isArray(parsed.bonusCompletedLevels)
          ) {
            for (const [key, val] of Object.entries(parsed.bonusCompletedLevels)) {
              if (VALID_LEVEL_IDS.has(key) && val === true && sanitizedCompleted[key]) {
                sanitizedBonus[key] = true;
              }
            }
          }

          const sanitizedDrafts: Record<string, string> = {};
          if (
            parsed.draftQueries &&
            typeof parsed.draftQueries === 'object' &&
            !Array.isArray(parsed.draftQueries)
          ) {
            for (const [key, val] of Object.entries(parsed.draftQueries)) {
              if (VALID_LEVEL_IDS.has(key) && typeof val === 'string') {
                sanitizedDrafts[key] = val;
              }
            }
          }

          const activeLevelId =
            typeof parsed.activeLevelId === 'string' && VALID_LEVEL_IDS.has(parsed.activeLevelId)
              ? parsed.activeLevelId
              : m1Levels[0].id;

          const inferredSeenIntro =
            typeof parsed.hasSeenIntro === 'boolean'
              ? parsed.hasSeenIntro
              : Object.keys(sanitizedCompleted).length > 0;

          const sanitizedFirstTryStreak =
            typeof parsed.firstTryStreak === 'number' &&
            Number.isFinite(parsed.firstTryStreak) &&
            parsed.firstTryStreak >= 0
              ? Math.floor(parsed.firstTryStreak)
              : 0;

          set({
            version: 1,
            completedLevels: sanitizedCompleted,
            levelStars: sanitizedStars,
            bonusCompletedLevels: sanitizedBonus,
            draftQueries: sanitizedDrafts,
            activeLevelId,
            firstTryStreak: sanitizedFirstTryStreak,
            hasSeenIntro: inferredSeenIntro,
            soundEnabled:
              typeof parsed.soundEnabled === 'boolean'
                ? parsed.soundEnabled
                : get().soundEnabled,
            musicEnabled:
              typeof parsed.musicEnabled === 'boolean'
                ? parsed.musicEnabled
                : get().musicEnabled,
            totalEnergy: computeEnergyFromCompleted(sanitizedCompleted, sanitizedBonus),
          });

          return {
            ok: true,
            messagePtBr: 'Progresso importado com sucesso.',
          };
        } catch {
          return {
            ok: false,
            messagePtBr: 'Não foi possível ler o arquivo JSON. Verifique se não está corrompido.',
          };
        }
      },
    }),
    {
      name: 'orbitsql-progress-v1',
    },
  ),
);
