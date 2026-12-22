import type { TableSchema } from '../engines/types';

interface SchemaViewerProps {
  schemas: TableSchema[];
  onInsertToken: (token: string) => void;
}

export function SchemaViewer({ schemas, onInsertToken }: SchemaViewerProps) {
  return (
    <section aria-label="Estrutura das tabelas" className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-[#e8eff7]">Schema do Módulo</h2>
        <span className="text-xs text-[#9bb0c9]">Clique para inserir</span>
      </div>

      <div className="space-y-3">
        {schemas.map((table) => (
          <div
            key={table.name}
            className="overflow-hidden rounded-md border border-[#263347] bg-[#0b0f14]"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#263347] bg-[#192230] px-3 py-2">
              <button
                type="button"
                onClick={() => onInsertToken(table.name)}
                className="font-mono text-sm font-semibold text-[#2dd4a0] hover:underline"
              >
                {table.name}
              </button>
              <span className="text-xs text-[#9bb0c9]">
                {table.columns.length} colunas
              </span>
            </div>

            {table.descriptionPtBr && (
              <p className="border-b border-[#1f2b3c] px-3 py-1.5 text-xs text-[#9bb0c9]">
                {table.descriptionPtBr}
              </p>
            )}

            <ul className="divide-y divide-[#1a2433]">
              {table.columns.map((col) => (
                <li key={col.name} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onInsertToken(col.name)}
                      className="font-mono text-xs font-medium text-[#e8eff7] hover:text-[#f5a524]"
                    >
                      {col.name}
                    </button>
                    {col.descriptionPtBr && (
                      <p className="truncate text-xs text-[#9bb0c9]">
                        {col.descriptionPtBr}
                      </p>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-[#9bb0c9]">
                    {col.type}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
