import { getRowShortLabel } from '../engines/pipelineHelper';
import type { TablePreview } from '../engines/types';

interface InputPreviewPanelProps {
  engineReady: boolean;
  previews: TablePreview[];
  onInsertToken: (token: string) => void;
  highlightedRowKey?: string | null;
  onHoverRowKey?: (key: string | null) => void;
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function InputPreviewPanel({
  engineReady,
  previews,
  onInsertToken,
  highlightedRowKey = null,
  onHoverRowKey,
}: InputPreviewPanelProps) {
  if (!engineReady) {
    return (
      <div
        role="status"
        className="rounded-md border border-[#263347] bg-[#121821] p-4 text-xs text-[#9bb0c9]"
      >
        Escaneando silos de entrada do módulo...
      </div>
    );
  }

  if (previews.length === 0) {
    return (
      <div className="rounded-md border border-[#263347] bg-[#121821] p-4 text-xs text-[#9bb0c9]">
        Nenhuma amostra disponível neste silo. Consulte a aba Schema para ver a estrutura.
      </div>
    );
  }

  return (
    <section aria-label="Scanner de dados de entrada" className="space-y-4">
      {previews.map((table) => (
        <div
          key={table.tableName}
          className="overflow-hidden rounded-md border border-[#263347] bg-[#0e141c]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#263347] bg-[#192230] px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#9bb0c9]">
                SILO
              </span>
              <button
                type="button"
                onClick={() => onInsertToken(table.tableName)}
                className="font-mono text-xs font-bold text-[#2dd4a0] hover:underline"
              >
                {table.tableName}
              </button>
            </div>
            <span className="font-mono text-[11px] text-[#9bb0c9]">
              {table.totalRows} {table.totalRows === 1 ? 'registro' : 'registros'}
              {table.totalRows > table.rows.length
                ? ` (amostra de ${table.rows.length})`
                : ''}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#263347] bg-[#121821]">
                  {table.columns.map((col) => (
                    <th
                      key={col}
                      scope="col"
                      className="whitespace-nowrap px-2.5 py-1.5 font-mono font-semibold text-[#e8eff7]"
                    >
                      <button
                        type="button"
                        onClick={() => onInsertToken(col)}
                        className="hover:text-[#f5a524]"
                        title={`Inserir coluna ${col}`}
                      >
                        {col}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1a2433]">
                {table.rows.map((row, rIdx) => {
                  const rowObj: Record<string, unknown> = {};
                  for (let cIdx = 0; cIdx < table.columns.length; cIdx += 1) {
                    rowObj[table.columns[cIdx]] = row[cIdx];
                  }
                  const rowKey = getRowShortLabel(rowObj);
                  const isHighlighted = highlightedRowKey === rowKey;

                  return (
                    <tr
                      key={rIdx}
                      onMouseEnter={() => onHoverRowKey?.(rowKey)}
                      onMouseLeave={() => onHoverRowKey?.(null)}
                      onClick={() =>
                        onHoverRowKey?.(highlightedRowKey === rowKey ? null : rowKey)
                      }
                      className={`${onHoverRowKey ? 'cursor-pointer ' : ''}${
                        isHighlighted
                          ? 'bg-[#162638] shadow-[inset_3px_0_0_#7cc4ff]'
                          : 'hover:bg-[#121821]'
                      }`}
                    >
                      {row.map((cell, cIdx) => {
                        const isNull = cell === null || cell === undefined;
                        return (
                          <td
                            key={`${rIdx}-${cIdx}`}
                            className={`whitespace-nowrap px-2.5 py-1.5 font-mono text-[11.5px] ${
                              isNull ? 'italic text-[#9bb0c9]' : 'text-[#e8eff7]'
                            }`}
                          >
                            {formatCell(cell)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </section>
  );
}
