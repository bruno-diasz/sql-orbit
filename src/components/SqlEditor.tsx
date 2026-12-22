import { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import {
  Decoration,
  EditorView,
  keymap,
  tooltips,
  type DecorationSet,
} from '@codemirror/view';
import {
  EditorState,
  Compartment,
  RangeSetBuilder,
  StateField,
} from '@codemirror/state';
import { basicSetup } from 'codemirror';
import { sql, PostgreSQL } from '@codemirror/lang-sql';
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import type { LevelChip, TableSchema } from '../engines/types';
import { createOrbitSqlCompletionSource } from './sqlAutocomplete';

export interface SqlEditorHandle {
  insertAtCursor: (text: string) => void;
  focus: () => void;
}

interface SqlEditorProps {
  value: string;
  schemas: TableSchema[];
  chips: LevelChip[];
  onChange: (value: string) => void;
  onExecute: () => void;
  disabled?: boolean;
}

const orbitHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: '#f5a524', fontWeight: '600' },
  { tag: [tags.string, tags.special(tags.string)], color: '#2dd4a0' },
  { tag: tags.number, color: '#7cc4ff' },
  { tag: tags.comment, color: '#6e849e', fontStyle: 'italic' },
  { tag: tags.operator, color: '#e8eff7' },
  { tag: tags.name, color: '#e8eff7' },
]);

const tableMark = Decoration.mark({ class: 'cm-orbit-table' });
const columnMark = Decoration.mark({ class: 'cm-orbit-column' });
const IDENTIFIER_RE = /\b[a-zA-Z_][a-zA-Z0-9_]*\b/g;

function createSchemaHighlighter(schemas: TableSchema[]) {
  const tableNames = new Set(schemas.map((t) => t.name.toLowerCase()));
  const columnNames = new Set(
    schemas.flatMap((t) => t.columns.map((c) => c.name.toLowerCase())),
  );

  function buildDecorations(state: EditorState): DecorationSet {
    const builder = new RangeSetBuilder<Decoration>();
    const tree = syntaxTree(state);
    const docText = state.doc.toString();

    IDENTIFIER_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = IDENTIFIER_RE.exec(docText)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      const lower = match[0].toLowerCase();

      const isTable = tableNames.has(lower);
      const isColumn = columnNames.has(lower);
      if (!isTable && !isColumn) continue;

      const nodeName = tree.resolveInner(start, 1).name;
      if (
        nodeName === 'String' ||
        nodeName === 'LineComment' ||
        nodeName === 'BlockComment'
      ) {
        continue;
      }

      builder.add(start, end, isTable ? tableMark : columnMark);
    }

    return builder.finish();
  }

  return StateField.define<DecorationSet>({
    create(state) {
      return buildDecorations(state);
    },
    update(decorations, tr) {
      if (
        tr.docChanged ||
        syntaxTree(tr.startState) !== syntaxTree(tr.state)
      ) {
        return buildDecorations(tr.state);
      }
      return decorations;
    },
    provide: (field) => EditorView.decorations.from(field),
  });
}

const chipKindStyles: Record<LevelChip['kind'], string> = {
  keyword: 'border-[#4a3a1d] bg-[#1c1a14] text-[#f5a524] hover:border-[#f5a524]',
  table: 'border-[#1d4337] bg-[#12201c] text-[#2dd4a0] hover:border-[#2dd4a0]',
  column: 'border-[#263347] bg-[#192230] text-[#e8eff7] hover:border-[#9bb0c9]',
  operator: 'border-[#263347] bg-[#121821] text-[#9bb0c9] hover:border-[#e8eff7] hover:text-[#e8eff7]',
};

export const SqlEditor = forwardRef<SqlEditorHandle, SqlEditorProps>(function SqlEditor(
  { value, schemas, chips, onChange, onExecute, disabled = false },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const sqlCompRef = useRef(new Compartment());
  const schemaHighlightCompRef = useRef(new Compartment());
  const readOnlyCompRef = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const onExecuteRef = useRef(onExecute);
  const isApplyingExternalRef = useRef(false);

  onChangeRef.current = onChange;
  onExecuteRef.current = onExecute;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const runShortcut = keymap.of([
      {
        key: 'Mod-Enter',
        run: () => {
          onExecuteRef.current();
          return true;
        },
      },
    ]);

    const state = EditorState.create({
      doc: value,
      extensions: [
        runShortcut,
        basicSetup,
        EditorView.lineWrapping,
        tooltips({ position: 'fixed' }),
        syntaxHighlighting(orbitHighlightStyle),
        sqlCompRef.current.of([
          sql({
            dialect: PostgreSQL,
            upperCaseKeywords: true,
          }),
          PostgreSQL.language.data.of({
            autocomplete: createOrbitSqlCompletionSource(schemas),
          }),
        ]),
        schemaHighlightCompRef.current.of(createSchemaHighlighter(schemas)),
        readOnlyCompRef.current.of(EditorState.readOnly.of(disabled)),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !isApplyingExternalRef.current) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
        EditorView.contentAttributes.of({
          'aria-label': 'Editor de consulta SQL',
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      isApplyingExternalRef.current = true;
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
      isApplyingExternalRef.current = false;
    }
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [
        sqlCompRef.current.reconfigure([
          sql({
            dialect: PostgreSQL,
            upperCaseKeywords: true,
          }),
          PostgreSQL.language.data.of({
            autocomplete: createOrbitSqlCompletionSource(schemas),
          }),
        ]),
        schemaHighlightCompRef.current.reconfigure(createSchemaHighlighter(schemas)),
      ],
    });
  }, [schemas]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompRef.current.reconfigure(EditorState.readOnly.of(disabled)),
    });
  }, [disabled]);

  const insertAtCursor = (text: string) => {
    const view = viewRef.current;
    if (!view || disabled) return;
    const selection = view.state.selection.main;
    const prevChar = selection.from > 0 ? view.state.doc.sliceString(selection.from - 1, selection.from) : '';
    const needsLeadingSpace =
      prevChar.length > 0 &&
      !/[\s(,]/.test(prevChar) &&
      !/^[,;)]/.test(text);
    const insertion = needsLeadingSpace ? ` ${text}` : text;
    const cursorOffset = text.endsWith('()') ? insertion.length - 1 : insertion.length;

    view.dispatch({
      changes: { from: selection.from, to: selection.to, insert: insertion },
      selection: { anchor: selection.from + cursorOffset },
    });
    view.focus();
  };

  useImperativeHandle(ref, () => ({
    insertAtCursor,
    focus: () => viewRef.current?.focus(),
  }));

  return (
    <div className="space-y-2">
      <div
        ref={hostRef}
        className="cm-orbit-host overflow-hidden rounded-md border border-[#263347] bg-[#0b0f14]"
      />

      {chips.length > 0 && (
        <div
          role="group"
          aria-label="Chips rápidos SQL"
          className="flex flex-wrap gap-1.5"
        >
          {chips.map((chip) => (
            <button
              key={`${chip.kind}-${chip.label}`}
              type="button"
              disabled={disabled}
              onClick={() => insertAtCursor(chip.insertText)}
              title={`Inserir ${chip.label} no cursor`}
              className={`min-h-[28px] rounded border px-2 py-0.5 font-mono text-[11px] transition-colors disabled:opacity-50 ${chipKindStyles[chip.kind]}`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
});
