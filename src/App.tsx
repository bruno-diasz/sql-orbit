import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sqlEngine } from './engines/pgliteEngine';
import { evaluateBonusContract } from './engines/telemetryBenchmarks';
import { calculateLevelStars } from './engines/validator';
import type {
  QueryResult,
  StarEvaluation,
  TablePreview,
  ValidationResult,
} from './engines/types';
import { BLACK_BOX_LOGS, getUnlockedBlackBoxWaves } from './levels/core/blackBoxLogs';
import { getLevelById, getLevelLockState, m1Levels } from './levels/core/m1Levels';
import { useProgressStore } from './store/progressStore';
import { GameHudBar, type WorldMode } from './components/GameHudBar';
import { MissionCockpit, type CockpitTab } from './components/MissionCockpit';
import { BriefingOverlay } from './components/BriefingOverlay';
import { BlackBoxModal } from './components/BlackBoxModal';
import { StationWorldCanvas } from './game/world/StationWorldCanvas';
import { soundEngine } from './game/audio/soundEngine';

const PROLOGUE_LINES = [
  'Uma tempestade solar severa acabou de atingir a estação OrbitSQL. O reator central entrou em modo de emergência e nossos sistemas de ar, pressão e doca estão danificados.',
  'Os painéis manuais queimaram, mas os silos de dados ainda respondem via SQL. Comece pelo Biolab de Oxigênio (S01) e traga cada setor de volta para online.',
];

export default function App() {
  const activeLevelId = useProgressStore((s) => s.activeLevelId);
  const completedLevels = useProgressStore((s) => s.completedLevels);
  const levelStars = useProgressStore((s) => s.levelStars);
  const bonusCompletedLevels = useProgressStore((s) => s.bonusCompletedLevels);
  const draftQueries = useProgressStore((s) => s.draftQueries);
  const totalEnergy = useProgressStore((s) => s.totalEnergy);
  const firstTryStreak = useProgressStore((s) => s.firstTryStreak);
  const soundEnabled = useProgressStore((s) => s.soundEnabled);
  const musicEnabled = useProgressStore((s) => s.musicEnabled);
  const hasSeenIntro = useProgressStore((s) => s.hasSeenIntro);
  const setActiveLevel = useProgressStore((s) => s.setActiveLevel);
  const setDraftQuery = useProgressStore((s) => s.setDraftQuery);
  const completeLevel = useProgressStore((s) => s.completeLevel);
  const toggleSound = useProgressStore((s) => s.toggleSound);
  const toggleMusic = useProgressStore((s) => s.toggleMusic);
  const markIntroSeen = useProgressStore((s) => s.markIntroSeen);
  const resetProgress = useProgressStore((s) => s.resetProgress);
  const exportSaveJson = useProgressStore((s) => s.exportSaveJson);
  const importSaveJson = useProgressStore((s) => s.importSaveJson);

  const activeLevel = getLevelById(activeLevelId);
  const currentQuery = draftQueries[activeLevel.id] ?? activeLevel.starterQuery ?? '';
  const activeIndex = m1Levels.findIndex((lvl) => lvl.id === activeLevel.id);
  const nextLevel = activeIndex >= 0 && activeIndex < m1Levels.length - 1
    ? m1Levels[activeIndex + 1]
    : null;
  const hasNextLevel = Boolean(
    nextLevel && getLevelLockState(nextLevel.id, m1Levels, completedLevels).unlocked,
  );
  const maxEnergy = useMemo(
    () =>
      m1Levels.reduce(
        (sum, lvl) => sum + lvl.energyReward + (lvl.bonusContract?.energyBonus ?? 0),
        0,
      ),
    [],
  );
  const unlockedBlackBoxWaves = useMemo(
    () => getUnlockedBlackBoxWaves(m1Levels, completedLevels),
    [completedLevels],
  );
  const unlockedLogsCount = unlockedBlackBoxWaves.size;
  const bonusCount = useMemo(
    () => Object.values(bonusCompletedLevels).filter(Boolean).length,
    [bonusCompletedLevels],
  );

  const [mode, setMode] = useState<WorldMode>('orbital');
  const [cockpitTab, setCockpitTab] = useState<CockpitTab>('input');
  const [menuOpen, setMenuOpen] = useState(false);
  const [blackBoxOpen, setBlackBoxOpen] = useState(false);
  const [highlightedRowKey, setHighlightedRowKey] = useState<string | null>(null);
  const [briefingLevelId, setBriefingLevelId] = useState<string | null>(null);
  const [seenSessionBriefings, setSeenSessionBriefings] = useState<Record<string, boolean>>({});
  const [focusEditorNonce, setFocusEditorNonce] = useState(0);
  const [engineReady, setEngineReady] = useState(false);
  const [engineInitError, setEngineInitError] = useState<string | null>(null);
  const [tablePreviews, setTablePreviews] = useState<TablePreview[]>([]);
  const [isExecuting, setIsExecuting] = useState(false);
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null);
  const [lastExecutedQuery, setLastExecutedQuery] = useState<string | null>(null);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [lastStarEval, setLastStarEval] = useState<StarEvaluation | null>(null);
  const [lastSolveFirstTry, setLastSolveFirstTry] = useState(false);
  const [runNonce, setRunNonce] = useState(0);
  const [revealedHints, setRevealedHints] = useState(0);
  const [saveFeedback, setSaveFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const attemptsByLevelRef = useRef<Record<string, number>>({});
  const successSoundTimerRef = useRef<number | null>(null);
  const initVersionRef = useRef(0);
  const execVersionRef = useRef(0);
  const activeLevelIdRef = useRef(activeLevel.id);
  activeLevelIdRef.current = activeLevel.id;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const clearSuccessSoundTimer = useCallback(() => {
    if (successSoundTimerRef.current !== null) {
      window.clearTimeout(successSoundTimerRef.current);
      successSoundTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearSuccessSoundTimer();
    };
  }, [clearSuccessSoundTimer]);

  useEffect(() => {
    soundEngine.setEnabled(soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    soundEngine.setMusicEnabled(musicEnabled);
  }, [musicEnabled]);

  useEffect(() => {
    const sectorInCrisis =
      mode === 'sector' &&
      !completedLevels[activeLevel.id] &&
      !validation?.passed;

    if (sectorInCrisis) {
      soundEngine.setSceneAudio('crisis', activeLevel.crisisAudioType ?? 'sparks');
    } else {
      soundEngine.setSceneAudio('calm');
    }

    return () => {
      soundEngine.setSceneAudio('calm');
    };
  }, [activeLevel.crisisAudioType, activeLevel.id, completedLevels, mode, validation?.passed]);

  // Unlock subtle ambient music on the very first user gesture
  useEffect(() => {
    const unlock = () => {
      soundEngine.unlockAndStartAmbient();
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const initEngineForLevel = useCallback(async () => {
    const version = ++initVersionRef.current;
    setEngineReady(false);
    setEngineInitError(null);
    try {
      const previews = await sqlEngine.init(activeLevel.seedSql, activeLevel.schemas);
      if (version !== initVersionRef.current) return;
      setTablePreviews(previews);
      setEngineReady(true);
    } catch (err) {
      if (version !== initVersionRef.current) return;
      setEngineReady(false);
      setEngineInitError(
        err instanceof Error ? err.message : 'Erro desconhecido ao inicializar o banco.',
      );
    }
  }, [activeLevel.seedSql, activeLevel.schemas]);

  useEffect(() => {
    clearSuccessSoundTimer();
    setQueryResult(null);
    setLastExecutedQuery(null);
    setValidation(null);
    setLastStarEval(null);
    setLastSolveFirstTry(false);
    setRevealedHints(0);
    setHighlightedRowKey(null);
    setCockpitTab('input');
    initEngineForLevel();
  }, [activeLevel.id, clearSuccessSoundTimer, initEngineForLevel]);

  useEffect(() => {
    if (mode !== 'sector') {
      clearSuccessSoundTimer();
      setHighlightedRowKey(null);
    }
  }, [clearSuccessSoundTimer, mode]);

  // Auto-open centered Eng. Vance briefing on first entry to an unfinished sector this session
  useEffect(() => {
    if (mode !== 'sector') return;
    if (completedLevels[activeLevel.id]) return;
    if (seenSessionBriefings[activeLevel.id]) return;
    setBriefingLevelId(activeLevel.id);
    setSeenSessionBriefings((prev) => ({ ...prev, [activeLevel.id]: true }));
  }, [activeLevel.id, completedLevels, mode, seenSessionBriefings]);

  const handleExecute = useCallback(async () => {
    if (!engineReady || isExecuting) return;
    const execVer = ++execVersionRef.current;
    const startedLevelId = activeLevel.id;
    attemptsByLevelRef.current[startedLevelId] =
      (attemptsByLevelRef.current[startedLevelId] ?? 0) + 1;
    setIsExecuting(true);
    setSaveFeedback(null);
    setCockpitTab('telemetry');
    soundEngine.playLaunch();
    try {
      const response = await sqlEngine.executeAndValidate(currentQuery, activeLevel);
      if (
        execVer !== execVersionRef.current ||
        activeLevelIdRef.current !== startedLevelId ||
        modeRef.current !== 'sector'
      ) {
        return;
      }
      setQueryResult(response.queryResult);
      setLastExecutedQuery(currentQuery);
      setValidation(response.validation);
      setRunNonce((prev) => prev + 1);
      if (response.validation.passed) {
        const starEval = calculateLevelStars(
          currentQuery,
          revealedHints,
          activeLevel.hintsPtBr.length,
          { usesIndex: response.queryResult.planSummary?.usesIndex },
        );
        const isFirstTry =
          attemptsByLevelRef.current[startedLevelId] === 1 &&
          !completedLevels[startedLevelId];
        const bonusNow = evaluateBonusContract(currentQuery, activeLevel.bonusContract);
        const nextStreak =
          attemptsByLevelRef.current[startedLevelId] === 1 && !completedLevels[startedLevelId]
            ? firstTryStreak + 1
            : completedLevels[startedLevelId]
              ? firstTryStreak
              : 0;
        setLastSolveFirstTry(isFirstTry);
        setLastStarEval(starEval);
        completeLevel(
          activeLevel.id,
          currentQuery,
          activeLevel.energyReward,
          starEval.stars,
          isFirstTry,
          bonusNow,
          activeLevel.bonusContract?.energyBonus ?? 0,
        );
        soundEngine.playStagePass();
        if (successSoundTimerRef.current !== null) {
          window.clearTimeout(successSoundTimerRef.current);
        }
        successSoundTimerRef.current = window.setTimeout(() => {
          successSoundTimerRef.current = null;
          soundEngine.playSuccess(starEval.stars, nextStreak);
        }, 850);
      } else {
        setLastSolveFirstTry(false);
        setLastStarEval(null);
        if (response.validation.reason === 'dml_unsafe_no_where') {
          soundEngine.playSiren();
        } else {
          soundEngine.playError();
        }
      }
    } finally {
      if (execVer === execVersionRef.current) {
        setIsExecuting(false);
      }
    }
  }, [
    activeLevel,
    completedLevels,
    completeLevel,
    currentQuery,
    engineReady,
    firstTryStreak,
    isExecuting,
    revealedHints,
  ]);

  const handleClear = () => {
    clearSuccessSoundTimer();
    setDraftQuery(activeLevel.id, '');
    setQueryResult(null);
    setLastExecutedQuery(null);
    setValidation(null);
    setLastStarEval(null);
  };

  const handleNextLevel = useCallback(() => {
    if (!nextLevel) return;
    if (!getLevelLockState(nextLevel.id, m1Levels, completedLevels).unlocked) {
      soundEngine.playError();
      return;
    }
    setActiveLevel(nextLevel.id);
    setMode('sector');
  }, [completedLevels, nextLevel, setActiveLevel]);

  const handleSelectLevel = (levelId: string) => {
    if (!getLevelLockState(levelId, m1Levels, completedLevels).unlocked) {
      soundEngine.playError();
      return;
    }
    setActiveLevel(levelId);
    setMode('sector');
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    toggleSound();
    soundEngine.setEnabled(next);
    if (next) soundEngine.playClick();
  };

  const handleToggleMusic = () => {
    const next = !musicEnabled;
    toggleMusic();
    soundEngine.setMusicEnabled(next);
    if (next) soundEngine.unlockAndStartAmbient();
  };

  const handleExportSave = () => {
    soundEngine.playClick();
    const json = exportSaveJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'orbitsql-save.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setSaveFeedback({ ok: true, text: 'Save exportado como orbitsql-save.json.' });
  };

  const handleImportSaveFile = async (file: File) => {
    const rawText = await file.text();
    const res = importSaveJson(rawText);
    setSaveFeedback({ ok: res.ok, text: res.messagePtBr });
    if (res.ok) {
      clearSuccessSoundTimer();
      setQueryResult(null);
      setLastExecutedQuery(null);
      setValidation(null);
      setLastStarEval(null);
      setRevealedHints(0);
      setBriefingLevelId(null);
      setHighlightedRowKey(null);
      setBlackBoxOpen(false);
      soundEngine.playSuccess(3, 0);
    } else {
      soundEngine.playError();
    }
  };

  const handleResetProgress = () => {
    clearSuccessSoundTimer();
    resetProgress();
    attemptsByLevelRef.current = {};
    setLastSolveFirstTry(false);
    setQueryResult(null);
    setLastExecutedQuery(null);
    setValidation(null);
    setLastStarEval(null);
    setRevealedHints(0);
    setSeenSessionBriefings({});
    setBriefingLevelId(null);
    setHighlightedRowKey(null);
    setBlackBoxOpen(false);
    setMenuOpen(false);
    setMode('orbital');
    setSaveFeedback({ ok: true, text: 'Memória zerada. Todos os setores voltaram ao estado inicial.' });
  };

  const completedCount = m1Levels.filter((lvl) => Boolean(completedLevels[lvl.id])).length;
  const showPrologue =
    mode === 'orbital' && !hasSeenIntro && completedCount === 0 && !menuOpen && !blackBoxOpen;
  const activeBriefingLevel =
    mode === 'sector' && briefingLevelId === activeLevel.id && !menuOpen && !blackBoxOpen
      ? activeLevel
      : null;

  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      const isNextShortcut =
        (event.altKey && event.key === 'Enter') ||
        (event.ctrlKey && event.shiftKey && event.key === 'Enter');
      if (!isNextShortcut) return;
      if (
        mode === 'sector' &&
        validation?.passed &&
        hasNextLevel &&
        !menuOpen &&
        !activeBriefingLevel &&
        !blackBoxOpen
      ) {
        event.preventDefault();
        soundEngine.playClick();
        handleNextLevel();
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [activeBriefingLevel, blackBoxOpen, handleNextLevel, hasNextLevel, menuOpen, mode, validation?.passed]);

  const activeSavedStars =
    levelStars[activeLevel.id] ?? (completedLevels[activeLevel.id] ? 3 : 0);
  const activeBonusAchieved =
    Boolean(bonusCompletedLevels[activeLevel.id]) ||
    (Boolean(validation?.passed) &&
      evaluateBonusContract(lastExecutedQuery ?? currentQuery, activeLevel.bonusContract));

  return (
    <div className="flex min-h-screen flex-col bg-[#06090d] text-[#e8eff7] lg:h-screen lg:overflow-hidden">
      <GameHudBar
        mode={mode}
        levels={m1Levels}
        activeLevelId={activeLevel.id}
        completedLevels={completedLevels}
        levelStars={levelStars}
        firstTryStreak={firstTryStreak}
        totalEnergy={totalEnergy}
        maxEnergy={maxEnergy}
        unlockedLogsCount={unlockedLogsCount}
        totalLogsCount={BLACK_BOX_LOGS.length}
        bonusCount={bonusCount}
        onOpenBlackBox={() => setBlackBoxOpen(true)}
        soundEnabled={soundEnabled}
        musicEnabled={musicEnabled}
        menuOpen={menuOpen}
        saveFeedback={saveFeedback}
        onSetMode={setMode}
        onSelectLevel={handleSelectLevel}
        onToggleSound={handleToggleSound}
        onToggleMusic={handleToggleMusic}
        onToggleMenu={(open) => {
          setMenuOpen(open);
          if (!open) setSaveFeedback(null);
        }}
        onExportSave={handleExportSave}
        onImportSaveFile={handleImportSaveFile}
        onResetProgress={handleResetProgress}
      />

      <main className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {mode === 'sector' && (
          <MissionCockpit
            level={activeLevel}
            query={currentQuery}
            isCompleted={Boolean(completedLevels[activeLevel.id])}
            savedStars={activeSavedStars}
            lastStarEval={lastStarEval}
            tablePreviews={tablePreviews}
            engineReady={engineReady}
            engineInitError={engineInitError}
            isExecuting={isExecuting}
            queryResult={queryResult}
            validation={validation}
            revealedHints={revealedHints}
            activeTab={cockpitTab}
            focusEditorNonce={focusEditorNonce}
            bonusCompleted={Boolean(bonusCompletedLevels[activeLevel.id])}
            highlightedRowKey={highlightedRowKey}
            onHoverRowKey={setHighlightedRowKey}
            onChangeTab={setCockpitTab}
            onChangeQuery={(val) => setDraftQuery(activeLevel.id, val)}
            onExecute={handleExecute}
            onClear={handleClear}
            onRevealHint={() =>
              setRevealedHints((prev) => Math.min(prev + 1, activeLevel.hintsPtBr.length))
            }
            onReplayBriefing={() => setBriefingLevelId(activeLevel.id)}
            onRetryEngine={initEngineForLevel}
          />
        )}

        <StationWorldCanvas
          mode={mode}
          levels={m1Levels}
          activeLevel={activeLevel}
          completedLevels={completedLevels}
          levelStars={levelStars}
          lastStarEval={lastStarEval}
          lastSolveFirstTry={lastSolveFirstTry}
          totalEnergy={totalEnergy}
          draftQuery={currentQuery}
          lastExecutedQuery={lastExecutedQuery}
          queryResult={queryResult}
          validation={validation}
          tablePreviews={tablePreviews}
          runNonce={runNonce}
          hasNextLevel={hasNextLevel}
          highlightedRowKey={highlightedRowKey}
          onHoverRowKey={setHighlightedRowKey}
          bonusAchieved={activeBonusAchieved}
          onSelectLevel={handleSelectLevel}
          onEnterOrbital={() => setMode('orbital')}
          onNextLevel={handleNextLevel}
          onInspectSilo={() => setCockpitTab('input')}
        />
      </main>

      {showPrologue && (
        <BriefingOverlay
          headerTag="TRANSMISSÃO DE EMERGÊNCIA // ORBITSQL"
          title="Tempestade Solar na Estação"
          lines={PROLOGUE_LINES}
          finalButtonLabel="Assumir console"
          onComplete={() => {
            soundEngine.unlockAndStartAmbient();
            markIntroSeen();
          }}
        />
      )}

      {activeBriefingLevel && (
        <BriefingOverlay
          headerTag={`S${String(activeBriefingLevel.order).padStart(2, '0')} // MISSÃO DO SETOR`}
          title={activeBriefingLevel.title}
          lines={
            activeBriefingLevel.introDialoguePtBr && activeBriefingLevel.introDialoguePtBr.length > 0
              ? activeBriefingLevel.introDialoguePtBr
              : [activeBriefingLevel.briefingPtBr]
          }
          objectiveText={activeBriefingLevel.objectivePtBr}
          speakerId={activeBriefingLevel.briefingSpeakerId ?? activeBriefingLevel.speakerId}
          finalButtonLabel="Iniciar reparo"
          onComplete={() => {
            setBriefingLevelId(null);
            setFocusEditorNonce((n) => n + 1);
          }}
        />
      )}

      <BlackBoxModal
        open={blackBoxOpen}
        levels={m1Levels}
        completedLevels={completedLevels}
        onClose={() => setBlackBoxOpen(false)}
      />
    </div>
  );
}
