import { buildTelemetryComparison } from '../engines/telemetryBenchmarks';
import type { BonusContractDefinition } from '../engines/types';

interface TelemetryHistogramProps {
  playerQuery: string;
  referenceQuery: string;
  executionTimeMs: number;
  bonusContract?: BonusContractDefinition;
  bonusAchieved?: boolean;
}

export function TelemetryHistogram({
  playerQuery,
  referenceQuery,
  executionTimeMs,
  bonusContract,
  bonusAchieved = false,
}: TelemetryHistogramProps) {
  const { tokenMetric, latencyMetric } = buildTelemetryComparison(
    playerQuery,
    referenceQuery,
    executionTimeMs,
  );
  const metrics = [tokenMetric, latencyMetric];

  return (
    <div className="space-y-2" aria-label="Comparativo de telemetria da consulta">
      <div className="grid grid-cols-2 gap-2">
        {metrics.map((metric) => {
          const maxBin = Math.max(1, ...metric.bins);
          const isTiming = metric.unitLabel === 'ms';
          const isGoodBin = !isTiming && metric.playerBinIndex <= 2;

          return (
            <div
              key={metric.labelPtBr}
              className="rounded border border-[#263347] bg-[#0b0f14] p-2"
            >
              <div className="flex items-baseline justify-between gap-1 font-mono text-[10px]">
                <span className="truncate font-semibold text-[#9bb0c9]">
                  {metric.labelPtBr}
                </span>
                <span
                  className={`shrink-0 font-bold ${
                    isTiming ? 'text-[#7cc4ff]' : isGoodBin ? 'text-[#2dd4a0]' : 'text-[#f5a524]'
                  }`}
                >
                  {metric.playerValue} {metric.unitLabel}
                </span>
              </div>

              <div
                className="mt-1.5 flex h-[28px] items-end gap-1"
                role="img"
                aria-label={`${metric.labelPtBr}: ${metric.playerValue} ${metric.unitLabel}. ${metric.summaryPtBr}.`}
              >
                {metric.bins.map((bin, idx) => {
                  const isPlayer = idx === metric.playerBinIndex;
                  const heightPct = Math.max(18, Math.round((bin / maxBin) * 100));
                  const barColor = isPlayer
                    ? isTiming
                      ? 'bg-[#7cc4ff]'
                      : isGoodBin
                        ? 'bg-[#2dd4a0]'
                        : 'bg-[#f5a524]'
                    : 'bg-[#263347]';

                  return (
                    <span
                      key={idx}
                      className={`flex-1 rounded-t-[2px] transition-all ${barColor}`}
                      style={{ height: `${heightPct}%` }}
                    />
                  );
                })}
              </div>

              <p className="mt-1.5 truncate font-mono text-[10px] leading-tight text-[#9bb0c9]">
                {isTiming ? 'Informativo: varia por máquina' : metric.summaryPtBr}
              </p>
            </div>
          );
        })}
      </div>

      {bonusContract && (
        <div
          className={`rounded border px-2.5 py-2 font-mono text-[10.5px] leading-snug ${
            bonusAchieved
              ? 'border-[#f5a524] bg-[#241c10]'
              : 'border-[#1f4d3f] bg-[#091612]'
          }`}
        >
          <p
            className={`font-bold ${
              bonusAchieved ? 'text-[#f5a524]' : 'text-[#9bb0c9]'
            }`}
          >
            {bonusAchieved
              ? `CONTRATO CUMPRIDO (+${bonusContract.energyBonus} Energia)`
              : `CONTRATO OPCIONAL (+${bonusContract.energyBonus} Energia)`}
          </p>
          {!bonusAchieved && (
            <p className="mt-0.5 text-[#9bb0c9]">{bonusContract.descriptionPtBr}</p>
          )}
        </div>
      )}
    </div>
  );
}
