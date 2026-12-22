import { getRowShortLabel } from '../engines/pipelineHelper';
import type { QueryResult, ValidationResult } from '../engines/types';

interface ResultTableProps {
  engineReady: boolean;
  engineInitError: string | null;
  isExecuting: boolean;
  queryResult: QueryResult | null;
  validation: ValidationResult | null;
  onRetryEngine: () => void;
  highlightedRowKey?: string | null;
  onHoverRowKey?: (key: string | null) => void;
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function normalizeRowKey(values: unknown[]): string {
  return values
    .map((value) => {
      if (value instanceof Date) return value.toISOString();
      return formatCell(value).trim().toLowerCase();
    })
    .join('\u001f');
}

export function ResultTable({
  engineReady,
  engineInitError,
  isExecuting,
  queryResult,
  validation,
  onRetryEngine,
  highlightedRowKey = null,
  onHoverRowKey,
}: ResultTableProps) {
  if (engineInitError) {
    return (
      <div
        role="alert"
        className="rounded-md border border-[#f05d5e] bg-[#241417] p-4 text-sm text-[#e8eff7]"
      >
        <p className="font-semibold text-[#f05d5e]">Falha ao iniciar o PostgreSQL no navegador</p>
        <p className="mt-1 text-[#e8eff7]">{engineInitError}</p>
        <button
          type="button"
          onClick={onRetryEngine}
          className="mt-3 min-h-[44px] rounded border border-[#f05d5e] px-4 text-sm font-medium text-[#e8eff7] hover:bg-[#3a1d22]"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  if (!engineReady) {
    return (
      <div
        role="status"
        className="rounded-md border border-[#263347] bg-[#121821] p-4 text-sm text-[#9bb0c9]"
      >
        Inicializando núcleo de dados da estação...
      </div>
    );
  }

  if (isExecuting) {
    return (
      <div
        role="status"
        className="rounded-md border border-[#263347] bg-[#121821] p-4 text-sm text-[#9bb0c9]"
      >
        Executando consulta e validando telemetria...
      </div>
    );
  }

  if (!queryResult) {
    return (
      <div className="rounded-md border border-dashed border-[#263347] bg-[#0e141c] p-5 text-sm text-[#9bb0c9]">
        Nenhum resultado ainda. Escreva sua consulta SQL acima ou use os chips rápidos e clique em{' '}
        <span className="font-semibold text-[#e8eff7]">Executar</span> (ou pressione{' '}
        <kbd className="rounded border border-[#263347] bg-[#192230] px-1.5 py-0.5 font-mono text-xs text-[#e8eff7]">
          Ctrl+Enter
        </kbd>
        ).
      </div>
    );
  }

  if (queryResult.error) {
    return (
      <div
        role="alert"
        className="space-y-2 rounded-md border border-[#f05d5e] bg-[#211316] p-4"
      >
        <p className="text-sm font-semibold text-[#f05d5e]">Erro na consulta</p>
        <p className="text-sm text-[#e8eff7]">{queryResult.error.friendlyHintPtBr}</p>
        <details className="pt-1">
          <summary className="text-xs text-[#9bb0c9] hover:text-[#e8eff7]">
            Ver detalhe técnico do PostgreSQL
          </summary>
          <pre className="mt-2 overflow-x-auto rounded border border-[#3d2227] bg-[#0b0f14] p-2.5 font-mono text-xs text-[#f0a8a8]">
            {queryResult.error.code ? `[${queryResult.error.code}] ` : ''}
            {queryResult.error.message}
          </pre>
        </details>
      </div>
    );
  }

  const remainingExtraCounts = new Map<string, number>();
  if (validation && !validation.passed && validation.extraRows.length > 0) {
    for (const extraRow of validation.extraRows) {
      const key = normalizeRowKey(extraRow);
      remainingExtraCounts.set(key, (remainingExtraCounts.get(key) ?? 0) + 1);
    }
  }

  const extraRowFlags = queryResult.rows.map((row, rowIdx) => {
    if (remainingExtraCounts.size === 0) return false;
    const rowVals =
      queryResult.rowValues[rowIdx] ?? queryResult.columns.map((col) => row[col]);
    const key = normalizeRowKey(rowVals);
    const count = remainingExtraCounts.get(key) ?? 0;
    if (count > 0) {
      remainingExtraCounts.set(key, count - 1);
      return true;
    }
    return false;
  });

  const hasHighlightedExtraRows = extraRowFlags.some(Boolean);
  const missingRowsPreview = validation ? validation.missingRows.slice(0, 8) : [];

  return (
    <div className="space-y-3">
      {validation && !validation.passed && (
        <div
          role="alert"
          className="space-y-2 rounded-md border border-[#f05d5e] bg-[#241417] p-3.5"
        >
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[#f05d5e]">
              Objetivo ainda não atingido
            </p>
            <p className="text-xs text-[#e8eff7]">{validation.messagePtBr}</p>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-[#4a2b2f] pt-2 text-xs">
            <span className="font-semibold text-[#e8eff7]">Esperado vs. Obtido</span>
            <span className="font-mono text-[#f0a8a8]">
              Esperado: {validation.expectedRowCount} linha(s) | Obtido:{' '}
              {validation.actualRowCount} linha(s)
            </span>
          </div>

          {hasHighlightedExtraRows && (
            <p className="text-xs text-[#f0a8a8]">
              As linhas destacadas em vermelho abaixo correspondem a registros extras não esperados.
            </p>
          )}

          {validation.missingRows.length > 0 && (
            <details className="pt-0.5">
              <summary className="cursor-pointer text-xs font-medium text-[#e8eff7] hover:text-[#f5a524] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5a524]">
                Ver linhas faltantes ({validation.missingRows.length})
              </summary>
              <div className="mt-2 overflow-x-auto rounded border border-[#4a2b2f] bg-[#0b0f14] p-2.5">
                <ul className="space-y-1 font-mono text-xs text-[#e8eff7]">
                  {missingRowsPreview.map((missingRow, idx) => (
                    <li
                      key={idx}
                      className="whitespace-nowrap border-b border-[#1a2433] pb-1 last:border-b-0 last:pb-0"
                    >
                      {missingRow.map(formatCell).join(' | ')}
                    </li>
                  ))}
                </ul>
                {validation.missingRows.length > 8 && (
                  <p className="mt-2 text-xs text-[#9bb0c9]">
                    Exibindo 8 de {validation.missingRows.length} linhas faltantes.
                  </p>
                )}
              </div>
            </details>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9bb0c9]">
        <span>
          {queryResult.rowCount}{' '}
          {queryResult.rowCount === 1 ? 'linha retornada' : 'linhas retornadas'}
          {queryResult.truncated ? ' (exibindo as primeiras 200)' : ''}
        </span>
        <span className="font-mono">
          {queryResult.executionTimeMs.toFixed(2)} ms
          {queryResult.planSummary?.usesIndex ? ' | Index Scan' : ''}
          {queryResult.planSummary?.estimatedCost !== undefined &&
          queryResult.planSummary.estimatedCost < 1e9
            ? ` | custo ${queryResult.planSummary.estimatedCost}`
            : ''}
        </span>
      </div>

      {queryResult.rows.length === 0 ? (
        <div className="rounded-md border border-[#263347] bg-[#0e141c] p-4 text-sm text-[#9bb0c9]">
          A consulta foi executada sem erros, mas retornou 0 linhas. Revise o filtro WHERE ou o LIMIT.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-[#263347] bg-[#0b0f14]">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-[#263347] bg-[#192230]">
                {queryResult.columns.map((col, idx) => (
                  <th
                    key={`${col}-${idx}`}
                    scope="col"
                    className="whitespace-nowrap px-3 py-2 font-mono text-xs font-semibold text-[#e8eff7]"
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1a2433]">
              {queryResult.rows.map((row, rowIdx) => {
                const isExtraRow = extraRowFlags[rowIdx];
                const rowKey = getRowShortLabel(row);
                const isHighlighted = highlightedRowKey === rowKey;
                return (
                  <tr
                    key={rowIdx}
                    data-extra-row={isExtraRow ? 'true' : undefined}
                    onMouseEnter={() => onHoverRowKey?.(rowKey)}
                    onMouseLeave={() => onHoverRowKey?.(null)}
                    onClick={() =>
                      onHoverRowKey?.(highlightedRowKey === rowKey ? null : rowKey)
                    }
                    title={
                      isExtraRow
                        ? 'Linha extra não esperada pelo objetivo'
                        : undefined
                    }
                    className={`${onHoverRowKey ? 'cursor-pointer ' : ''}${
                      isHighlighted
                        ? 'bg-[#162638] shadow-[inset_3px_0_0_#7cc4ff]'
                        : isExtraRow
                          ? 'bg-[#2a1418]/70 hover:bg-[#36191f]/80'
                          : 'hover:bg-[#121821]'
                    }`}
                  >
                    {queryResult.columns.map((col, colIdx) => {
                      const raw = queryResult.rowValues[rowIdx]?.[colIdx] ?? row[col];
                      const isNull = raw === null || raw === undefined;
                      return (
                        <td
                          key={`${rowIdx}-${colIdx}`}
                          className={`whitespace-nowrap px-3 py-2 font-mono text-xs ${
                            isExtraRow && colIdx === 0 && !isHighlighted
                              ? 'shadow-[inset_2px_0_0_#f05d5e]'
                              : ''
                          } ${isNull ? 'italic text-[#9bb0c9]' : 'text-[#e8eff7]'}`}
                        >
                          {isExtraRow && colIdx === 0 && (
                            <span className="sr-only">Linha extra: </span>
                          )}
                          {formatCell(raw)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
