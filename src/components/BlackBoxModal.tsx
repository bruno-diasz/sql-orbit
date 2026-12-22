import { useEffect, useRef } from 'react';
import type { LevelDefinition } from '../engines/types';
import { BLACK_BOX_LOGS, getUnlockedBlackBoxWaves } from '../levels/core/blackBoxLogs';
import { soundEngine } from '../game/audio/soundEngine';

interface BlackBoxModalProps {
  open: boolean;
  levels: LevelDefinition[];
  completedLevels: Record<string, string>;
  onClose: () => void;
}

export function BlackBoxModal({
  open,
  levels,
  completedLevels,
  onClose,
}: BlackBoxModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        soundEngine.playClick();
        onCloseRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open]);

  if (!open) return null;

  const unlockedWaves = getUnlockedBlackBoxWaves(levels, completedLevels);
  const unlockedCount = BLACK_BOX_LOGS.filter((log) => unlockedWaves.has(log.wave)).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06090d]/82 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="black-box-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          soundEngine.playClick();
          onClose();
        }
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-md border border-[#1f5242] bg-[#0b1118]">
        <div className="flex items-center justify-between gap-3 border-b border-[#263347] bg-[#121821] px-4 py-3">
          <div className="min-w-0">
            <h2
              id="black-box-modal-title"
              className="font-mono text-sm font-bold tracking-wide text-[#e8eff7]"
            >
              CAIXA-PRETA DA ESTAÇÃO
            </h2>
            <p className="mt-0.5 font-mono text-[11px] text-[#9bb0c9]">
              Registros recuperados: {unlockedCount}/{BLACK_BOX_LOGS.length}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onClose();
            }}
            className="min-h-[38px] shrink-0 rounded border border-[#263347] bg-[#192230] px-3 font-mono text-xs font-medium text-[#e8eff7] transition-colors hover:border-[#f5a524] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5a524]"
          >
            Fechar
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto p-4">
          {BLACK_BOX_LOGS.map((log) => {
            const isUnlocked = unlockedWaves.has(log.wave);

            if (!isUnlocked) {
              return (
                <article
                  key={log.id}
                  className="rounded-md border border-[#263347] bg-[#0e141c] p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px]">
                    <span className="font-bold text-[#9bb0c9]">
                      {log.code} | ONDA {log.wave}
                    </span>
                    <span className="rounded border border-[#263347] bg-[#121821] px-2 py-0.5 text-[#9bb0c9]">
                      BLOQUEADO
                    </span>
                  </div>
                  <h3 className="mt-2 font-mono text-xs font-bold tracking-wide text-[#9bb0c9]">
                    REGISTRO CRIPTOGRAFADO
                  </h3>
                  <p className="mt-1 text-xs leading-snug text-[#9bb0c9]">
                    Conclua todos os setores da Onda {log.wave} para descriptografar.
                  </p>
                </article>
              );
            }

            return (
              <article
                key={log.id}
                className="rounded-md border border-[#1f5242] bg-[#0d1c18] p-3.5 shadow-[inset_3px_0_0_#2dd4a0]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#2dd4a0]">{log.code}</span>
                    <span className="text-[#9bb0c9]">{log.timestampLabel}</span>
                  </div>
                  <span className="text-[#9bb0c9]">{log.authorLabel}</span>
                </div>

                <h3 className="mt-1.5 text-sm font-bold text-[#e8eff7]">
                  {log.titlePtBr}
                </h3>

                <p className="mt-2 text-xs leading-relaxed text-[#e8eff7]">
                  {log.bodyPtBr}
                </p>

                <div className="mt-2.5 rounded border border-[#f5a524]/50 bg-[#241c10] px-2.5 py-2">
                  <p className="font-mono text-[10px] font-bold tracking-wide text-[#f5a524]">
                    PISTA-CHAVE
                  </p>
                  <p className="mt-0.5 text-xs font-medium leading-snug text-[#f5a524]">
                    {log.clueSummaryPtBr}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
