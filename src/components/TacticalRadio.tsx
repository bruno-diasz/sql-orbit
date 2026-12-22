import { useEffect, useRef, useState } from 'react';
import type {
  LevelDefinition,
  QueryResult,
  StarEvaluation,
  ValidationResult,
} from '../engines/types';
import { StarRating } from './StarRating';
import { soundEngine } from '../game/audio/soundEngine';
import { getSpeakerProfile } from '../levels/core/blackBoxLogs';

interface TacticalRadioProps {
  level: LevelDefinition;
  isCompleted: boolean;
  savedStars: number;
  draftQuery: string;
  queryResult: QueryResult | null;
  validation: ValidationResult | null;
  lastStarEval: StarEvaluation | null;
  revealedHints: number;
  bonusCompleted?: boolean;
  onRevealHint: () => void;
  onReplayBriefing: () => void;
}

interface RadioStatus {
  key: string;
  badge: string;
  tone: 'amber' | 'ok' | 'err';
  text: string;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function detectLiveClauseReaction(level: LevelDefinition, query: string): string | null {
  if (!level.liveClauseHintPtBr || !level.liveClauseRegex) return null;
  try {
    return new RegExp(level.liveClauseRegex, 'i').test(query)
      ? level.liveClauseHintPtBr
      : null;
  } catch {
    return null;
  }
}

export function TacticalRadio({
  level,
  isCompleted,
  savedStars,
  draftQuery,
  queryResult,
  validation,
  lastStarEval,
  revealedHints,
  bonusCompleted = false,
  onRevealHint,
  onReplayBriefing,
}: TacticalRadioProps) {
  const [hintsExpanded, setHintsExpanded] = useState(false);
  const speaker = getSpeakerProfile(level.speakerId);

  useEffect(() => {
    setHintsExpanded(false);
  }, [level.id]);

  let status: RadioStatus;

  if (queryResult?.error) {
    status = {
      key: `${level.id}-err-${queryResult.error.code ?? 'x'}-${queryResult.error.message}`,
      badge: 'FALHA DE SINTAXE',
      tone: 'err',
      text: queryResult.error.friendlyHintPtBr,
    };
  } else if (validation) {
    if (validation.passed) {
      const victory =
        level.victoryLinePtBr ??
        'Setor energizado e operando em regime nominal. Bom trabalho no console.';
      const hook = level.victoryNextHookPtBr ? ` ${level.victoryNextHookPtBr}` : '';
      status = {
        key: `${level.id}-win-${lastStarEval?.stars ?? 0}`,
        badge: 'SETOR ONLINE',
        tone: 'ok',
        text: `${victory}${hook}`,
      };
    } else if (validation.reason === 'dml_unsafe_no_where') {
      status = {
        key: `${level.id}-dml-nowhere`,
        badge: 'ROLLBACK DE EMERGÊNCIA',
        tone: 'err',
        text: 'SIRENE NO CONVÉS! Você disparou DELETE/UPDATE sem WHERE e quase apagou todos os registros da estação! Acionei o auto-rollback a tempo.',
      };
    } else if (validation.reason === 'order_mismatch') {
      status = {
        key: `${level.id}-order`,
        badge: 'ORDEM INCORRETA',
        tone: 'amber',
        text: 'Os registros estão certos, mas a ordem diverge do objetivo. Revise o ORDER BY.',
      };
    } else if (validation.reason === 'column_count_mismatch') {
      status = {
        key: `${level.id}-cols-${validation.expectedRowCount}-${validation.actualRowCount}`,
        badge: 'PROJEÇÃO DIVERGENTE',
        tone: 'err',
        text: validation.messagePtBr,
      };
    } else if (validation.missingRows.length > 0 && validation.extraRows.length === 0) {
      status = {
        key: `${level.id}-miss-${validation.missingRows.length}`,
        badge: 'DADOS FALTANDO',
        tone: 'amber',
        text: `Quase lá! Faltaram ${validation.missingRows.length} cápsula(s) no gerador. Observe as cápsulas fantasmas na sala.`,
      };
    } else if (validation.extraRows.length > 0 && validation.missingRows.length === 0) {
      status = {
        key: `${level.id}-extra-${validation.extraRows.length}`,
        badge: 'FILTRO INSUFICIENTE',
        tone: 'err',
        text: 'Atenção! Chegaram registros a mais no gerador. Aperte o filtro para não acionar o sistema errado.',
      };
    } else {
      status = {
        key: `${level.id}-div-${validation.messagePtBr}`,
        badge: 'TELEMETRIA DIVERGENTE',
        tone: 'err',
        text: validation.messagePtBr,
      };
    }
  } else if (isCompleted) {
    status = {
      key: `${level.id}-stable`,
      badge: 'CANAL ESTÁVEL',
      tone: 'ok',
      text:
        level.victoryLinePtBr ??
        'Este setor já está online. Você pode refinar sua consulta para conquistar 3 estrelas.',
    };
  } else {
    const liveReaction = detectLiveClauseReaction(level, draftQuery);
    if (liveReaction) {
      status = {
        key: `${level.id}-live`,
        badge: 'REAÇÃO AO VIVO',
        tone: 'amber',
        text: liveReaction,
      };
    } else {
      status = {
        key: `${level.id}-objective`,
        badge: 'OBJETIVO',
        tone: 'amber',
        text: level.objectivePtBr,
      };
    }
  }

  const isShowingObjectiveAsMain = status.badge === 'OBJETIVO';
  const showObjectiveRef = !isShowingObjectiveAsMain && status.tone !== 'ok';
  const isMastered = savedStars >= 3 || lastStarEval?.stars === 3;
  const totalHints = level.hintsPtBr.length;
  const allHintsRevealed = revealedHints >= totalHints;

  // Typewriter reveal for alive tactical comms feel
  const [typedText, setTypedText] = useState(status.text);
  const lastPlayedKeyRef = useRef<string>('');

  useEffect(() => {
    const didOpen = Boolean(
      lastPlayedKeyRef.current && lastPlayedKeyRef.current !== status.key,
    );
    if (didOpen) {
      soundEngine.playPttOpen(speaker.id);
    }
    lastPlayedKeyRef.current = status.key;

    if (prefersReducedMotion()) {
      setTypedText(status.text);
      return;
    }

    setTypedText('');
    let cursor = 0;
    const step = 2;
    let pttClosed = false;
    const timer = window.setInterval(() => {
      cursor += step;
      if (cursor >= status.text.length) {
        setTypedText(status.text);
        window.clearInterval(timer);
        if (didOpen && !pttClosed) {
          pttClosed = true;
          soundEngine.playPttClose(speaker.id);
        }
      } else {
        setTypedText(status.text.slice(0, cursor));
      }
    }, 20);

    return () => window.clearInterval(timer);
  }, [speaker.id, status.key, status.text]);

  const borderTone =
    status.tone === 'ok'
      ? 'border-[#1f5242] bg-[#0d1c18]'
      : status.tone === 'err'
        ? 'border-[#5a2529] bg-[#1d1114]'
        : 'border-[#4a3a1d] bg-[#171510]';

  const badgeTone =
    status.tone === 'ok'
      ? 'text-[#2dd4a0]'
      : status.tone === 'err'
        ? 'text-[#f05d5e]'
        : 'text-[#f5a524]';

  const portraitSrc =
    validation?.reason === 'dml_unsafe_no_where'
      ? speaker.panicPortrait
      : status.tone === 'err' || status.badge === 'OBJETIVO'
        ? speaker.alertPortrait
        : status.tone === 'ok'
          ? speaker.victoryPortrait
          : speaker.defaultPortrait;

  return (
    <div
      className={`flex items-start gap-3 rounded-md border p-2.5 ${borderTone}`}
      aria-label={`Transmissão de ${speaker.name}`}
    >
      <div className="relative shrink-0 overflow-hidden rounded border border-[#2c3d54] bg-[#0b0f14]">
        <img
          src={portraitSrc}
          alt={speaker.name}
          width={56}
          height={56}
          fetchPriority="high"
          className="block h-14 w-14 object-cover [image-rendering:pixelated]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg, rgba(0,0,0,0.22) 0px, rgba(0,0,0,0.22) 1px, transparent 1px, transparent 2px)',
          }}
        />
      </div>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10.5px]">
            <span className="font-bold text-[#e8eff7]">{speaker.name}</span>
            <span className="text-[9.5px] text-[#7c94b0]">{speaker.channelLabel}</span>
            <span className="text-[#5f7694]">//</span>
            <span className={`font-semibold ${badgeTone}`}>{status.badge}</span>
          </div>
          {savedStars > 0 && <StarRating stars={savedStars} size="sm" />}
        </div>

        <p aria-hidden="true" className="min-h-[32px] text-xs leading-snug text-[#e8eff7]">
          {typedText}
        </p>
        <span className="sr-only" aria-live="polite">
          {status.text}
        </span>

        {showObjectiveRef && (
          <p className="text-[11px] leading-snug text-[#9bb0c9]">
            <span className="font-mono font-semibold text-[#f5a524]">Objetivo:</span>{' '}
            {level.objectivePtBr}
          </p>
        )}

        {level.bonusContract && (
          <p
            className={`inline-flex max-w-full rounded border px-2 py-0.5 font-mono text-[10px] leading-snug ${
              bonusCompleted
                ? 'border-[#f5a524]/70 bg-[#241c10] text-[#f5a524]'
                : 'border-[#263347] bg-[#0e141c] text-[#9bb0c9]'
            }`}
          >
            {bonusCompleted
              ? `Contrato bônus cumprido (+${level.bonusContract.energyBonus} EN)`
              : `Bônus (+${level.bonusContract.energyBonus} EN): ${level.bonusContract.descriptionPtBr}`}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {!isMastered && (
            <button
              type="button"
              disabled={allHintsRevealed}
              onClick={() => {
                soundEngine.playClick();
                setHintsExpanded(true);
                onRevealHint();
              }}
              className="min-h-[26px] rounded border border-[#263347] bg-[#192230] px-2 font-mono text-[10.5px] font-medium text-[#e8eff7] transition-colors hover:border-[#f5a524] disabled:opacity-50"
            >
              {allHintsRevealed
                ? `Dicas (${totalHints}/${totalHints})`
                : `Pedir dica (${revealedHints}/${totalHints})`}
            </button>
          )}

          {!isMastered && revealedHints > 0 && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                setHintsExpanded((open) => !open);
              }}
              className="min-h-[26px] rounded border border-[#263347] bg-[#0b0f14] px-2 font-mono text-[10.5px] text-[#9bb0c9] transition-colors hover:border-[#9bb0c9] hover:text-[#e8eff7]"
            >
              {hintsExpanded ? 'Ocultar dicas' : 'Ver dicas'}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onReplayBriefing();
            }}
            className="min-h-[26px] rounded border border-[#4a3a1d] bg-[#121821] px-2 font-mono text-[10.5px] font-medium text-[#f5a524] transition-colors hover:border-[#f5a524]"
          >
            Rever missão
          </button>
        </div>

        {!isMastered && revealedHints > 0 && hintsExpanded && (
          <div className="max-h-[88px] overflow-y-auto rounded border border-[#263347] bg-[#0b0f14] px-2.5 py-1.5">
            <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-snug text-[#e8eff7]">
              {level.hintsPtBr.slice(0, revealedHints).map((hint, idx) => (
                <li key={idx}>{hint}</li>
              ))}
            </ol>
            {revealedHints === totalHints - 2 && totalHints >= 3 && (
              <p className="mt-1 font-mono text-[10px] text-[#f5a524]">
                Próxima dica ({totalHints - 1}/{totalHints}) limita a 2 estrelas.
              </p>
            )}
            {revealedHints === totalHints - 1 && (
              <p className="mt-1 font-mono text-[10px] text-[#f5a524]">
                Próxima dica ({totalHints}/{totalHints}) mostra o gabarito (1 estrela).
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
