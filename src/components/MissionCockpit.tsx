import { type KeyboardEvent, useEffect, useRef } from 'react';
import type {
  LevelDefinition,
  QueryResult,
  StarEvaluation,
  TablePreview,
  ValidationResult,
} from '../engines/types';
import { SqlEditor, type SqlEditorHandle } from './SqlEditor';
import { SchemaViewer } from './SchemaViewer';
import { ResultTable } from './ResultTable';
import { TacticalRadio } from './TacticalRadio';
import { InputPreviewPanel } from './InputPreviewPanel';
import { soundEngine } from '../game/audio/soundEngine';

export type CockpitTab = 'input' | 'telemetry' | 'schema';

interface MissionCockpitProps {
  level: LevelDefinition;
  query: string;
  isCompleted: boolean;
  savedStars: number;
  lastStarEval: StarEvaluation | null;
  tablePreviews: TablePreview[];
  engineReady: boolean;
  engineInitError: string | null;
  isExecuting: boolean;
  queryResult: QueryResult | null;
  validation: ValidationResult | null;
  revealedHints: number;
  activeTab: CockpitTab;
  focusEditorNonce: number;
  bonusCompleted?: boolean;
  highlightedRowKey?: string | null;
  onHoverRowKey?: (key: string | null) => void;
  onChangeTab: (tab: CockpitTab) => void;
  onChangeQuery: (value: string) => void;
  onExecute: () => void;
  onClear: () => void;
  onRevealHint: () => void;
  onReplayBriefing: () => void;
  onRetryEngine: () => void;
}

export function MissionCockpit({
  level,
  query,
  isCompleted,
  savedStars,
  lastStarEval,
  tablePreviews,
  engineReady,
  engineInitError,
  isExecuting,
  queryResult,
  validation,
  revealedHints,
  activeTab,
  focusEditorNonce,
  bonusCompleted = false,
  highlightedRowKey = null,
  onHoverRowKey,
  onChangeTab,
  onChangeQuery,
  onExecute,
  onClear,
  onRevealHint,
  onReplayBriefing,
  onRetryEngine,
}: MissionCockpitProps) {
  const editorRef = useRef<SqlEditorHandle | null>(null);
  const tabRefs = useRef<Record<CockpitTab, HTMLButtonElement | null>>({
    input: null,
    telemetry: null,
    schema: null,
  });

  const tabs: Array<{ id: CockpitTab; label: string }> = [
    { id: 'input', label: 'Entrada' },
    { id: 'telemetry', label: 'Saída' },
    { id: 'schema', label: 'Schema' },
  ];

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
    let nextIdx: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIdx = (currentIdx + 1) % tabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIdx = (currentIdx - 1 + tabs.length) % tabs.length;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = tabs.length - 1;
    }
    if (nextIdx === null) return;
    event.preventDefault();
    const nextTab = tabs[nextIdx].id;
    soundEngine.playClick();
    onChangeTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  useEffect(() => {
    if (focusEditorNonce <= 0) return;
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      editorRef.current?.focus();
    }
  }, [focusEditorNonce]);

  return (
    <aside
      aria-label="Console de comando SQL"
      className="flex min-h-0 flex-col border-t border-[#263347] bg-[#0e141c] lg:h-full lg:w-[44%] lg:max-w-[540px] lg:shrink-0 lg:border-r lg:border-t-0"
    >
      {/* Tactical Radio (mission objective, hints, briefing replay, and live reactions) */}
      <div className="shrink-0 border-b border-[#263347] bg-[#121821] px-3.5 py-2.5">
        <TacticalRadio
          level={level}
          isCompleted={isCompleted}
          savedStars={savedStars}
          draftQuery={query}
          queryResult={queryResult}
          validation={validation}
          lastStarEval={lastStarEval}
          revealedHints={revealedHints}
          bonusCompleted={bonusCompleted}
          onRevealHint={onRevealHint}
          onReplayBriefing={onReplayBriefing}
        />
      </div>

      {/* SQL Editor + Action Controls */}
      <div className="shrink-0 space-y-2.5 border-b border-[#263347] bg-[#0e141c] px-3.5 py-2.5">
        <SqlEditor
          key={level.id}
          ref={editorRef}
          value={query}
          schemas={level.schemas}
          chips={level.chips}
          onChange={onChangeQuery}
          onExecute={onExecute}
          disabled={isExecuting}
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExecute}
            disabled={!engineReady || isExecuting}
            className="min-h-[40px] flex-1 rounded bg-[#f5a524] px-4 font-mono text-xs font-bold tracking-wide text-[#0b0f14] transition-colors hover:bg-[#f7b74a] disabled:opacity-50"
          >
            {isExecuting ? 'EXECUTANDO...' : 'EXECUTAR (Ctrl+Enter)'}
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onClear();
              editorRef.current?.focus();
            }}
            disabled={isExecuting}
            className="min-h-[40px] rounded border border-[#263347] bg-[#192230] px-3.5 font-mono text-xs font-medium text-[#e8eff7] hover:border-[#9bb0c9] disabled:opacity-50"
          >
            LIMPAR
          </button>
        </div>
      </div>

      {/* Internal Deck Tabs: technical data panels only */}
      <div
        role="tablist"
        aria-label="Painéis do console"
        className="flex shrink-0 border-b border-[#263347] bg-[#121821]"
      >
        {tabs.map((tab, idx) => {
          const active = activeTab === tab.id;
          const hasErrorBadge = tab.id === 'telemetry' && Boolean(queryResult?.error);
          const hasOkBadge = tab.id === 'telemetry' && Boolean(validation?.passed);
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={`cockpit-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`cockpit-panel-${tab.id}`}
              tabIndex={active ? 0 : -1}
              onKeyDown={(event) => handleTabKeyDown(event, idx)}
              onClick={() => {
                soundEngine.playClick();
                onChangeTab(tab.id);
              }}
              className={`flex min-h-[38px] flex-1 items-center justify-center gap-1.5 border-b-2 px-2 font-mono text-xs font-medium transition-colors ${
                active
                  ? 'border-[#f5a524] bg-[#0b0f14] text-[#e8eff7]'
                  : 'border-transparent text-[#9bb0c9] hover:text-[#e8eff7]'
              }`}
            >
              {tab.label}
              {(hasErrorBadge || hasOkBadge) && (
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    hasOkBadge ? 'bg-[#2dd4a0]' : 'bg-[#f05d5e]'
                  }`}
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Internally Scrollable Deck Body */}
      <div
        role="tabpanel"
        id={`cockpit-panel-${activeTab}`}
        aria-labelledby={`cockpit-tab-${activeTab}`}
        tabIndex={0}
        className="min-h-[180px] flex-1 overflow-y-auto bg-[#0b0f14] p-3.5"
      >
        {activeTab === 'input' && (
          <InputPreviewPanel
            engineReady={engineReady}
            previews={tablePreviews}
            highlightedRowKey={highlightedRowKey}
            onHoverRowKey={onHoverRowKey}
            onInsertToken={(token) => {
              soundEngine.playClick();
              editorRef.current?.insertAtCursor(token);
            }}
          />
        )}

        {activeTab === 'schema' && (
          <SchemaViewer
            schemas={level.schemas}
            onInsertToken={(token) => {
              soundEngine.playClick();
              editorRef.current?.insertAtCursor(token);
            }}
          />
        )}

        {activeTab === 'telemetry' && (
          <ResultTable
            engineReady={engineReady}
            engineInitError={engineInitError}
            isExecuting={isExecuting}
            queryResult={queryResult}
            validation={validation}
            highlightedRowKey={highlightedRowKey}
            onHoverRowKey={onHoverRowKey}
            onRetryEngine={onRetryEngine}
          />
        )}
      </div>
    </aside>
  );
}
