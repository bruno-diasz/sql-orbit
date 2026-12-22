import { useEffect, useRef, useState } from 'react';
import type { RadioSpeakerId } from '../engines/types';
import { soundEngine } from '../game/audio/soundEngine';
import { getSpeakerProfile } from '../levels/core/blackBoxLogs';

interface BriefingOverlayProps {
  headerTag: string;
  title: string;
  lines: string[];
  objectiveText?: string;
  speakerId?: RadioSpeakerId;
  finalButtonLabel: string;
  onComplete: () => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function BriefingOverlay({
  headerTag,
  title,
  lines,
  objectiveText,
  speakerId,
  finalButtonLabel,
  onComplete,
}: BriefingOverlayProps) {
  const speaker = getSpeakerProfile(speakerId);
  const [lineIdx, setLineIdx] = useState(0);
  const currentLine = lines[Math.min(lineIdx, Math.max(0, lines.length - 1))] ?? '';
  const isLastLine = lineIdx >= lines.length - 1;
  const [typedText, setTypedText] = useState('');
  const playedBeepRef = useRef<number>(-1);
  const skipBtnRef = useRef<HTMLButtonElement | null>(null);
  const primaryBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setLineIdx(0);
    playedBeepRef.current = -1;
    primaryBtnRef.current?.focus();
  }, [title, headerTag]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        soundEngine.playClick();
        onComplete();
      } else if (event.key === 'Enter') {
        if (document.activeElement === skipBtnRef.current) {
          return;
        }
        event.preventDefault();
        if (!isLastLine) {
          soundEngine.playClick();
          setLineIdx((i) => Math.min(lines.length - 1, i + 1));
        } else {
          soundEngine.playClick();
          onComplete();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLastLine, lines.length, onComplete, speaker.id]);

  useEffect(() => {
    if (playedBeepRef.current !== lineIdx) {
      playedBeepRef.current = lineIdx;
      soundEngine.playPttOpen(speaker.id);
    }

    if (prefersReducedMotion()) {
      setTypedText(currentLine);
      return;
    }

    setTypedText('');
    let cursor = 0;
    let pttClosed = false;
    const timer = window.setInterval(() => {
      cursor += 2;
      if (cursor >= currentLine.length) {
        setTypedText(currentLine);
        window.clearInterval(timer);
        if (!pttClosed) {
          pttClosed = true;
          soundEngine.playPttClose(speaker.id);
        }
      } else {
        setTypedText(currentLine.slice(0, cursor));
      }
    }, 18);

    return () => window.clearInterval(timer);
  }, [currentLine, lineIdx, speaker.id]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06090d]/82 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="briefing-overlay-title"
    >
      <div className="w-full max-w-xl overflow-hidden rounded-md border border-[#f5a524] bg-[#0e141c]">
        {/* Top Comms Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-[#263347] bg-[#171510] px-4 py-2.5">
          <div className="flex items-center gap-2 font-mono text-[11px]">
            <span className="inline-block h-2 w-2 rounded-full bg-[#f5a524]" aria-hidden="true" />
            <span className="font-bold tracking-wide text-[#f5a524]">{headerTag}</span>
          </div>
          <button
            ref={skipBtnRef}
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onComplete();
            }}
            className="min-h-[30px] rounded border border-[#4a3a1d] bg-[#121821] px-2.5 font-mono text-[11px] text-[#9bb0c9] hover:border-[#f5a524] hover:text-[#e8eff7]"
          >
            Pular (Esc)
          </button>
        </div>

        {/* Portrait + Transmission Body */}
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start">
          <div className="shrink-0 space-y-1.5 sm:w-[96px]">
            <div className="relative overflow-hidden rounded border border-[#f5a524]/70 bg-[#0b0f14]">
              <img
                src={speaker.alertPortrait}
                alt={speaker.name}
                width={88}
                height={88}
                className="block h-[88px] w-[88px] object-cover [image-rendering:pixelated]"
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
            <p className="font-mono text-[10px] font-bold text-[#e8eff7]">{speaker.name}</p>
            <p className="font-mono text-[9.5px] text-[#9bb0c9]">{speaker.rolePtBr}</p>
            <p className="font-mono text-[9.5px] text-[#7c94b0]">{speaker.channelLabel}</p>
          </div>

          <div className="min-w-0 flex-1 space-y-3">
            <h2
              id="briefing-overlay-title"
              className="text-base font-bold text-[#e8eff7]"
            >
              {title}
            </h2>

            <span className="sr-only" aria-live="polite">
              {currentLine}
            </span>
            <p
              aria-hidden="true"
              className="min-h-[60px] text-sm leading-relaxed text-[#e8eff7]"
            >
              {typedText}
            </p>

            {isLastLine && objectiveText && (
              <div className="rounded border border-[#4a3a1d] bg-[#171510] p-3">
                <p className="font-mono text-[10.5px] font-bold text-[#f5a524]">
                  SUA MISSÃO
                </p>
                <p className="mt-1 text-xs font-medium leading-snug text-[#e8eff7]">
                  {objectiveText}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex items-center gap-1.5" aria-hidden="true">
                {lines.map((_, idx) => (
                  <span
                    key={idx}
                    className={`h-1.5 rounded-full transition-all ${
                      idx === lineIdx ? 'w-6 bg-[#f5a524]' : 'w-2 bg-[#263347]'
                    }`}
                  />
                ))}
              </div>

              {!isLastLine ? (
                <button
                  ref={primaryBtnRef}
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setLineIdx((i) => Math.min(lines.length - 1, i + 1));
                  }}
                  className="min-h-[40px] rounded bg-[#f5a524] px-4 font-mono text-xs font-bold text-[#0b0f14] hover:bg-[#f7b74a]"
                >
                  Continuar ({lineIdx + 1}/{lines.length})
                </button>
              ) : (
                <button
                  ref={primaryBtnRef}
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    onComplete();
                  }}
                  className="min-h-[40px] rounded bg-[#2dd4a0] px-5 font-mono text-xs font-bold text-[#0b0f14] hover:bg-[#5ce5b9]"
                >
                  {finalButtonLabel}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
