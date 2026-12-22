import { useEffect, useRef, useState } from 'react';
import type { LevelDefinition } from '../engines/types';
import { getLevelLockState } from '../levels/core/m1Levels';
import type { StarCount } from '../store/progressStore';
import { soundEngine } from '../game/audio/soundEngine';

export type WorldMode = 'orbital' | 'sector';

interface GameHudBarProps {
  mode: WorldMode;
  levels: LevelDefinition[];
  activeLevelId: string;
  completedLevels: Record<string, string>;
  levelStars: Record<string, StarCount>;
  firstTryStreak?: number;
  totalEnergy: number;
  maxEnergy: number;
  unlockedLogsCount?: number;
  totalLogsCount?: number;
  bonusCount?: number;
  onOpenBlackBox?: () => void;
  soundEnabled: boolean;
  musicEnabled: boolean;
  menuOpen: boolean;
  saveFeedback: { ok: boolean; text: string } | null;
  onSetMode: (mode: WorldMode) => void;
  onSelectLevel: (levelId: string) => void;
  onToggleSound: () => void;
  onToggleMusic: () => void;
  onToggleMenu: (open: boolean) => void;
  onExportSave: () => void;
  onImportSaveFile: (file: File) => void;
  onResetProgress: () => void;
}

const REACTOR_CELLS = 14;

export function GameHudBar({
  mode,
  levels,
  activeLevelId,
  completedLevels,
  levelStars,
  firstTryStreak = 0,
  totalEnergy,
  maxEnergy,
  unlockedLogsCount = 0,
  totalLogsCount = 4,
  bonusCount = 0,
  onOpenBlackBox,
  soundEnabled,
  musicEnabled,
  menuOpen,
  saveFeedback,
  onSetMode,
  onSelectLevel,
  onToggleSound,
  onToggleMusic,
  onToggleMenu,
  onExportSave,
  onImportSaveFile,
  onResetProgress,
}: GameHudBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const closeMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const wasMenuOpenRef = useRef(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);

  const completedCount = levels.filter((lvl) => Boolean(completedLevels[lvl.id])).length;
  const activeIdx = levels.findIndex((lvl) => lvl.id === activeLevelId);
  const getEffectiveStars = (levelId: string): number =>
    levelStars[levelId] ?? (completedLevels[levelId] ? 3 : 0);
  const earnedStarsTotal = levels.reduce(
    (sum, lvl) => sum + getEffectiveStars(lvl.id),
    0,
  );
  const maxStarsTotal = levels.length * 3;
  const filledCells =
    maxEnergy > 0
      ? Math.min(
          REACTOR_CELLS,
          Math.max(0, Math.round((totalEnergy / maxEnergy) * REACTOR_CELLS)),
        )
      : 0;

  const canGoPrev =
    activeIdx > 0 &&
    getLevelLockState(levels[activeIdx - 1].id, levels, completedLevels).unlocked;
  const canGoNext =
    activeIdx >= 0 &&
    activeIdx < levels.length - 1 &&
    getLevelLockState(levels[activeIdx + 1].id, levels, completedLevels).unlocked;

  useEffect(() => {
    setCanFullscreen(Boolean(document.fullscreenEnabled));
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  useEffect(() => {
    if (!menuOpen) {
      setConfirmingReset(false);
      if (wasMenuOpenRef.current) {
        wasMenuOpenRef.current = false;
        menuTriggerRef.current?.focus();
      }
      return;
    }
    wasMenuOpenRef.current = true;
    closeMenuBtnRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onToggleMenu(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen, onToggleMenu]);

  const handleToggleFullscreen = async () => {
    soundEngine.playClick();
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be blocked by browser policy; keep UI silent.
    }
  };

  return (
    <>
      <header className="relative z-30 flex min-h-[48px] shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[#263347] bg-[#0c1118] px-3 py-1.5 sm:px-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-mono text-sm font-bold tracking-[0.12em] text-[#e8eff7]">
            ORBIT<span className="text-[#f5a524]">SQL</span>
          </h1>

          <span className="hidden h-4 w-px bg-[#263347] sm:inline-block" aria-hidden="true" />

          {mode === 'sector' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onSetMode('orbital');
                }}
                className="min-h-[34px] rounded border border-[#263347] bg-[#161f2b] px-2.5 font-mono text-[11px] font-medium text-[#e8eff7] transition-colors hover:border-[#f5a524] hover:text-[#f5a524]"
              >
                Mapa Orbital
              </button>

              <div className="flex items-center gap-1" aria-label="Navegação entre setores">
                <button
                  type="button"
                  disabled={!canGoPrev}
                  aria-label="Setor anterior"
                  onClick={() => {
                    if (!canGoPrev) return;
                    soundEngine.playClick();
                    onSelectLevel(levels[activeIdx - 1].id);
                  }}
                  className="min-h-[38px] min-w-[38px] rounded border border-[#263347] bg-[#0b0f14] px-1.5 font-mono text-xs text-[#e8eff7] hover:border-[#f5a524] disabled:opacity-40"
                >
                  &lt;
                </button>

                <label htmlFor="hud-sector-select" className="sr-only">
                  Selecionar setor
                </label>
                <select
                  id="hud-sector-select"
                  value={activeLevelId}
                  onChange={(e) => {
                    soundEngine.playClick();
                    onSelectLevel(e.target.value);
                  }}
                  className="min-h-[34px] max-w-[180px] rounded border border-[#263347] bg-[#0b0f14] px-2 font-mono text-[11px] text-[#e8eff7] hover:border-[#9bb0c9] sm:max-w-[230px]"
                >
                  {levels.map((lvl) => {
                    const stars = getEffectiveStars(lvl.id);
                    const lock = getLevelLockState(lvl.id, levels, completedLevels);
                    const prefix = `S${String(lvl.order).padStart(2, '0')}`;
                    const statusSuffix = !lock.unlocked
                      ? ' [Bloqueado]'
                      : stars > 0
                        ? ` (${stars}/3)`
                        : '';
                    return (
                      <option key={lvl.id} value={lvl.id} disabled={!lock.unlocked}>
                        {prefix}: {lvl.title}
                        {statusSuffix}
                      </option>
                    );
                  })}
                </select>

                <button
                  type="button"
                  disabled={!canGoNext}
                  aria-label="Próximo setor"
                  onClick={() => {
                    if (!canGoNext) return;
                    soundEngine.playClick();
                    onSelectLevel(levels[activeIdx + 1].id);
                  }}
                  className="min-h-[38px] min-w-[38px] rounded border border-[#263347] bg-[#0b0f14] px-1.5 font-mono text-xs text-[#e8eff7] hover:border-[#f5a524] disabled:opacity-40"
                >
                  &gt;
                </button>
              </div>
            </>
          ) : (
            <span className="rounded border border-[#263347] bg-[#0b0f14] px-2.5 py-1 font-mono text-[11px] text-[#9bb0c9]">
              Mapa Orbital
            </span>
          )}
        </div>

        <div
          className="hidden items-center gap-3 md:flex"
          title="Energia gerada ao concluir setores. Alimenta o Núcleo e desbloqueia novas alas da estação."
          aria-label={`Energia do reator: ${totalEnergy} de ${maxEnergy}`}
        >
          <span className="font-mono text-[11px] text-[#9bb0c9]">Energia</span>
          <div className="flex items-center gap-1" aria-hidden="true">
            {Array.from({ length: REACTOR_CELLS }, (_, idx) => {
              const filled = idx < filledCells;
              return (
                <span
                  key={idx}
                  className={`h-3.5 w-2.5 rounded-[2px] border ${
                    filled
                      ? completedCount === levels.length
                        ? 'border-[#2dd4a0] bg-[#2dd4a0]'
                        : 'border-[#f5a524] bg-[#f5a524]'
                      : 'border-[#263347] bg-[#0b0f14]'
                  }`}
                />
              );
            })}
          </div>
          <span className="font-mono text-[11px] font-semibold text-[#f5a524]">
            {totalEnergy}/{maxEnergy}
          </span>
          <span className="h-3.5 w-px bg-[#263347]" aria-hidden="true" />
          <span className="font-mono text-[11px] text-[#e8eff7]">
            Estrelas <span className="font-semibold text-[#f5a524]">{earnedStarsTotal}/{maxStarsTotal}</span>
          </span>
          {bonusCount > 0 && (
            <span
              className="rounded border border-[#f5a524]/60 bg-[#241c10] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#f5a524]"
              title="Contratos opcionais de otimização concluídos"
            >
              Contratos {bonusCount}
            </span>
          )}
          {firstTryStreak >= 2 && (
            <span
              className="rounded border border-[#f5a524]/60 bg-[#2f271a] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#f5a524]"
              title="Reparos concluídos de primeira tentativa em sequência"
            >
              Sequência: {firstTryStreak}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="font-mono text-[11px] font-semibold text-[#f5a524] md:hidden"
            title="Energia gerada ao concluir setores"
          >
            {totalEnergy} Energia
          </span>

          {bonusCount > 0 && (
            <span
              className="rounded border border-[#f5a524]/60 bg-[#241c10] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#f5a524] md:hidden"
              title="Contratos opcionais concluídos"
            >
              Contratos {bonusCount}
            </span>
          )}

          {onOpenBlackBox && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                onOpenBlackBox();
              }}
              aria-label={`Abrir Caixa-Preta (${unlockedLogsCount} de ${totalLogsCount} registros)`}
              className="flex min-h-[34px] items-center gap-1.5 rounded border border-[#263347] bg-[#161f2b] px-2.5 font-mono text-[11px] font-medium text-[#e8eff7] transition-colors hover:border-[#f5a524]"
            >
              {unlockedLogsCount > 0 && (
                <span
                  aria-hidden="true"
                  className="inline-block h-1.5 w-1.5 rounded-full bg-[#f5a524]"
                />
              )}
              <span>
                Caixa-Preta ({unlockedLogsCount}/{totalLogsCount})
              </span>
            </button>
          )}

          <button
            type="button"
            aria-pressed={musicEnabled}
            aria-label={musicEnabled ? 'Música ambiente: ligada' : 'Música ambiente: mutada'}
            title={musicEnabled ? 'Música ambiente: ligada' : 'Música ambiente: mutada'}
            onClick={onToggleMusic}
            className={`flex min-h-[38px] min-w-[38px] items-center justify-center rounded border transition-colors ${
              musicEnabled
                ? 'border-[#263347] bg-[#161f2b] text-[#e8eff7] hover:border-[#f5a524]'
                : 'border-[#4a2b2f] bg-[#211316] text-[#f05d5e] hover:border-[#f05d5e]'
            }`}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M6.5 12V3.5L13 2.5V10.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="4.5" cy="12" r="2" stroke="currentColor" strokeWidth="1.5" />
              <circle cx="11" cy="10.5" r="2" stroke="currentColor" strokeWidth="1.5" />
              {!musicEnabled && (
                <path
                  d="M2.5 2.5L13.5 13.5"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                />
              )}
            </svg>
          </button>

          <button
            type="button"
            aria-pressed={soundEnabled}
            aria-label={soundEnabled ? 'Efeitos sonoros: ligados' : 'Efeitos sonoros: mutados'}
            title={soundEnabled ? 'Efeitos sonoros: ligados' : 'Efeitos sonoros: mutados'}
            onClick={onToggleSound}
            className={`flex min-h-[38px] min-w-[38px] items-center justify-center rounded border transition-colors ${
              soundEnabled
                ? 'border-[#263347] bg-[#161f2b] text-[#e8eff7] hover:border-[#f5a524]'
                : 'border-[#4a2b2f] bg-[#211316] text-[#f05d5e] hover:border-[#f05d5e]'
            }`}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M3 6H5.5L9 3V13L5.5 10H3V6Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              {soundEnabled ? (
                <>
                  <path
                    d="M11.3 5.5C12.2 6.4 12.2 9.6 11.3 10.5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                  <path
                    d="M13.2 3.8C14.8 5.6 14.8 10.4 13.2 12.2"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                </>
              ) : (
                <path
                  d="M11 6L14 10M14 6L11 10"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              )}
            </svg>
          </button>

          {canFullscreen && (
            <button
              type="button"
              aria-pressed={isFullscreen}
              aria-label={isFullscreen ? 'Sair da tela cheia' : 'Entrar em tela cheia'}
              title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              onClick={handleToggleFullscreen}
              className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded border border-[#263347] bg-[#161f2b] text-[#e8eff7] transition-colors hover:border-[#f5a524]"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                {isFullscreen ? (
                  <>
                    <path d="M6 2.5V6H2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M10 2.5V6H13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M6 13.5V10H2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M10 13.5V10H13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </>
                ) : (
                  <>
                    <path d="M2.5 6V2.5H6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M13.5 6V2.5H10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M2.5 10V13.5H6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M13.5 10V13.5H10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </>
                )}
              </svg>
            </button>
          )}

          <button
            ref={menuTriggerRef}
            type="button"
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            aria-label="Abrir menu do sistema"
            title="Menu do sistema"
            onClick={() => {
              soundEngine.playClick();
              onToggleMenu(!menuOpen);
            }}
            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded border border-[#263347] bg-[#161f2b] text-[#e8eff7] transition-colors hover:border-[#f5a524]"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M2.5 4.25H13.5M2.5 8H13.5M2.5 11.75H13.5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </header>

      {menuOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06090d]/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="system-menu-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) onToggleMenu(false);
          }}
        >
          <div className="w-full max-w-md space-y-5 rounded-md border border-[#263347] bg-[#121821] p-5">
            <div className="flex items-center justify-between border-b border-[#263347] pb-3">
              <h2 id="system-menu-title" className="font-mono text-sm font-bold tracking-wide text-[#e8eff7]">
                SISTEMA DA ESTAÇÃO
              </h2>
              <button
                ref={closeMenuBtnRef}
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onToggleMenu(false);
                }}
                className="min-h-[36px] rounded border border-[#263347] bg-[#192230] px-3 font-mono text-xs text-[#e8eff7] hover:border-[#f5a524]"
              >
                Fechar (Esc)
              </button>
            </div>

            <div className="space-y-2.5">
              <p className="font-mono text-[11px] text-[#9bb0c9]">PROGRESSO LOCAL</p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onExportSave}
                  className="min-h-[44px] rounded border border-[#263347] bg-[#192230] px-3 text-xs font-medium text-[#e8eff7] hover:border-[#f5a524]"
                >
                  Exportar save (.json)
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[44px] rounded border border-[#263347] bg-[#192230] px-3 text-xs font-medium text-[#e8eff7] hover:border-[#f5a524]"
                >
                  Importar save (.json)
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) onImportSaveFile(file);
                }}
                className="sr-only"
                aria-label="Selecionar arquivo de save JSON"
              />

              {!confirmingReset ? (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setConfirmingReset(true);
                  }}
                  className="min-h-[40px] w-full rounded border border-[#5a2a31] bg-[#211316] px-3 text-xs font-medium text-[#f05d5e] transition-colors hover:border-[#f05d5e]"
                >
                  Zerar memória (apagar progresso)
                </button>
              ) : (
                <div className="space-y-2 rounded border border-[#f05d5e] bg-[#241317] p-3">
                  <p className="text-xs text-[#e8eff7]">
                    Isso apagará todos os setores concluídos, estrelas, rascunhos SQL e energia acumulada neste navegador.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playError();
                        onResetProgress();
                        setConfirmingReset(false);
                      }}
                      className="min-h-[38px] flex-1 rounded bg-[#f05d5e] px-3 text-xs font-bold text-[#0b0f14] hover:bg-[#f47a7b]"
                    >
                      Confirmar: zerar tudo
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        setConfirmingReset(false);
                      }}
                      className="min-h-[38px] rounded border border-[#263347] bg-[#192230] px-3 text-xs text-[#e8eff7] hover:border-[#9bb0c9]"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {saveFeedback && (
                <div
                  role={saveFeedback.ok ? 'status' : 'alert'}
                  className={`rounded border px-3 py-2 text-xs ${
                    saveFeedback.ok
                      ? 'border-[#2dd4a0] bg-[#0f241f] text-[#e8eff7]'
                      : 'border-[#f05d5e] bg-[#241417] text-[#e8eff7]'
                  }`}
                >
                  {saveFeedback.text}
                </div>
              )}
            </div>

            <div className="space-y-2 border-t border-[#263347] pt-3">
              <p className="font-mono text-[11px] text-[#9bb0c9]">ENERGIA E ESTRELAS</p>
              <ul className="space-y-1 text-xs text-[#9bb0c9]">
                <li>
                  <span className="font-semibold text-[#f5a524]">Energia:</span> gerada ao concluir setores, alimenta o Núcleo e desbloqueia novas alas da estação (PostgreSQL, MongoDB e BI).
                </li>
                <li>
                  <span className="font-semibold text-[#e8eff7]">1 a 3 estrelas:</span> 1 estrela ao abrir a 3ª dica (gabarito), 2 estrelas ao usar a 2ª dica (ou SELECT *), 3 estrelas com SQL limpo e até 1 dica.
                </li>
              </ul>
            </div>

            <div className="space-y-2 border-t border-[#263347] pt-3">
              <p className="font-mono text-[11px] text-[#9bb0c9]">ATALHOS</p>
              <dl className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#9bb0c9]">Executar consulta SQL</dt>
                  <dd className="rounded border border-[#263347] bg-[#0b0f14] px-2 py-0.5 font-mono text-[11px] text-[#e8eff7]">
                    Ctrl+Enter
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#9bb0c9]">Fechar menu</dt>
                  <dd className="rounded border border-[#263347] bg-[#0b0f14] px-2 py-0.5 font-mono text-[11px] text-[#e8eff7]">
                    Esc
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
