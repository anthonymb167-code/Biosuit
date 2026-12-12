import React, { useMemo, useState } from 'react';
import type { MembraneGrade, TelemetryFrame } from '../engine/biosuitPhysics';
import type { ReadinessGrade } from '../engine/feasibilityScorer';

export interface ComparableRun {
  label?: string;
  configName: string;
  bioreactorVolumeLiters: number;
  batteryCapacityWh: number;
  nanogelHealRatePerSec: number;
  membraneGrade: MembraneGrade;
  totalMassKg: number;
  survivalProbabilityPct: number;
  meanFeasibilityScore: number;
  readinessGrade: ReadinessGrade;
  dominantBottleneck: string;
  sampleTelemetry: TelemetryFrame[];
}

interface BiosuitCompareOverlayProps {
  runA: ComparableRun;
  runB: ComparableRun;
}

type OverlayMetric = 'o2Grams' | 'co2Kpa' | 'suitIntegrityPct' | 'batteryWh';

const METRIC_META: Record<
  OverlayMetric,
  { label: string; unit: string; extract: (f: TelemetryFrame) => number; minZero: boolean }
> = {
  o2Grams: {
    label: 'O₂ Reserve',
    unit: 'g',
    extract: (f) => f.vitals.o2Grams,
    minZero: true,
  },
  co2Kpa: {
    label: 'CO₂ Pressure',
    unit: 'kPa',
    extract: (f) => f.vitals.co2Kpa,
    minZero: true,
  },
  suitIntegrityPct: {
    label: 'MCP Integrity',
    unit: '%',
    extract: (f) => f.vitals.suitIntegrityPct,
    minZero: true,
  },
  batteryWh: {
    label: 'Battery Reserve',
    unit: 'Wh',
    extract: (f) => f.resources.batteryWh,
    minZero: true,
  },
};

function getGradeDisplay(grade: ReadinessGrade): { text: string; colorClass: string } {
  switch (grade) {
    case 'FLIGHT_READY':
      return { text: '● FLIGHT READY', colorClass: 'text-emerald-400' };
    case 'PROTOTYPE_VIABLE':
      return { text: '● PROTOTYPE VIABLE', colorClass: 'text-cyan-300' };
    case 'MARGINAL':
      return { text: '▲ MARGINAL', colorClass: 'text-amber-400' };
    case 'CRITICAL_FAILURE':
      return { text: '✖ CRITICAL FAILURE', colorClass: 'text-rose-400' };
  }
}

function buildNormalizedPolyline(
  frames: TelemetryFrame[],
  maxDuration: number,
  extractor: (f: TelemetryFrame) => number,
  width: number,
  height: number,
  padX: number,
  padY: number,
  minVal: number,
  maxVal: number
): string {
  if (frames.length === 0) return '';
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const span = Math.max(0.001, maxVal - minVal);
  const safeDur = Math.max(1, maxDuration);

  return frames
    .map((f) => {
      const x = padX + Math.min(1, Math.max(0, f.elapsedSeconds / safeDur)) * innerW;
      const val = Math.min(maxVal, Math.max(minVal, extractor(f)));
      const y = height - padY - ((val - minVal) / span) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function findNearestFrameAtRatio(
  frames: TelemetryFrame[],
  maxDuration: number,
  ratio: number
): TelemetryFrame | undefined {
  if (frames.length === 0) return undefined;
  const targetSec = ratio * Math.max(1, maxDuration);
  let closest = frames[0];
  let bestDiff = Math.abs(closest.elapsedSeconds - targetSec);
  for (let i = 1; i < frames.length; i++) {
    const diff = Math.abs(frames[i].elapsedSeconds - targetSec);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = frames[i];
    }
  }
  return closest;
}

function formatClock(seconds: number): string {
  const totalMins = Math.floor(seconds / 60);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export const BiosuitCompareOverlay: React.FC<BiosuitCompareOverlayProps> = ({ runA, runB }) => {
  const [metric, setMetric] = useState<OverlayMetric>('o2Grams');
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);

  const width = 760;
  const height = 210;
  const padX = 16;
  const padY = 18;

  const meta = METRIC_META[metric];

  const chartData = useMemo(() => {
    const maxDurA = runA.sampleTelemetry[runA.sampleTelemetry.length - 1]?.elapsedSeconds ?? 14400;
    const maxDurB = runB.sampleTelemetry[runB.sampleTelemetry.length - 1]?.elapsedSeconds ?? 14400;
    const maxDuration = Math.max(maxDurA, maxDurB, 60);

    const valsA = runA.sampleTelemetry.map(meta.extract);
    const valsB = runB.sampleTelemetry.map(meta.extract);
    const allVals = [...valsA, ...valsB];

    let maxVal = allVals.length > 0 ? Math.max(...allVals) * 1.08 : 100;
    if (metric === 'suitIntegrityPct') maxVal = 105;
    if (metric === 'co2Kpa') maxVal = Math.max(1.0, maxVal);
    if (maxVal <= 0) maxVal = 1;
    const minVal = 0;

    return {
      maxDuration,
      minVal,
      maxVal,
      pointsA: buildNormalizedPolyline(
        runA.sampleTelemetry,
        maxDuration,
        meta.extract,
        width,
        height,
        padX,
        padY,
        minVal,
        maxVal
      ),
      pointsB: buildNormalizedPolyline(
        runB.sampleTelemetry,
        maxDuration,
        meta.extract,
        width,
        height,
        padX,
        padY,
        minVal,
        maxVal
      ),
    };
  }, [runA.sampleTelemetry, runB.sampleTelemetry, meta, metric]);

  const activeRatio = hoverRatio ?? 1;
  const frameA = findNearestFrameAtRatio(runA.sampleTelemetry, chartData.maxDuration, activeRatio);
  const frameB = findNearestFrameAtRatio(runB.sampleTelemetry, chartData.maxDuration, activeRatio);

  const crosshairX = padX + activeRatio * (width - padX * 2);
  const co2CeilingY =
    height -
    padY -
    ((0.5 - chartData.minVal) / Math.max(0.001, chartData.maxVal - chartData.minVal)) *
      (height - padY * 2);

  const massDelta = Number((runA.totalMassKg - runB.totalMassKg).toFixed(1));
  const survivalDelta = Number((runA.survivalProbabilityPct - runB.survivalProbabilityPct).toFixed(1));
  const scoreDelta = Number((runA.meanFeasibilityScore - runB.meanFeasibilityScore).toFixed(1));

  const gradeA = getGradeDisplay(runA.readinessGrade);
  const gradeB = getGradeDisplay(runB.readinessGrade);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverRatio(rel);
  };

  return (
    <div className="space-y-5">
      {/* Dual-Trace Normalized Overlay Chart */}
      <section className="bg-[#0E131D] border border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Synchronized Trajectory Overlay ({meta.label})
            </h2>
            <div className="flex flex-wrap items-center gap-4 mt-1 text-xs font-mono">
              <span className="flex items-center gap-1.5 text-cyan-300">
                <span className="w-4 h-0.5 bg-cyan-400 inline-block" />
                {runA.label ? `${runA.label}: ` : 'Config A: '}
                {runA.configName}
              </span>
              <span className="flex items-center gap-1.5 text-amber-300">
                <span className="w-4 h-0.5 border-t-2 border-dashed border-amber-400 inline-block" />
                {runB.label ? `${runB.label}: ` : 'Config B: '}
                {runB.configName}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#07090E] border border-slate-800 rounded-md">
            {(Object.keys(METRIC_META) as OverlayMetric[]).map((m) => {
              const active = metric === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMetric(m)}
                  className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {METRIC_META[m].label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Crosshair Readout */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-[#07090E] border border-slate-800/80 rounded text-xs font-mono tabular-nums">
          <span className="text-slate-400">
            Sample Window T+{formatClock(activeRatio * chartData.maxDuration)}
          </span>
          <div className="flex flex-wrap items-center gap-5">
            <span className="text-cyan-300">
              A: {frameA ? `${meta.extract(frameA)} ${meta.unit}` : '—'}
            </span>
            <span className="text-amber-300">
              B: {frameB ? `${meta.extract(frameB)} ${meta.unit}` : '—'}
            </span>
          </div>
        </div>

        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          className="w-full h-52 bg-[#07090E] rounded border border-slate-800/80 cursor-crosshair"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverRatio(null)}
          data-testid="ab-overlay-chart"
        >
          {[0.25, 0.5, 0.75].map((r) => {
            const y = padY + r * (height - padY * 2);
            return (
              <line
                key={r}
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="#1e293b"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}

          {metric === 'co2Kpa' && co2CeilingY >= padY && co2CeilingY <= height - padY && (
            <line
              x1={padX}
              y1={co2CeilingY}
              x2={width - padX}
              y2={co2CeilingY}
              stroke="#f43f5e"
              strokeWidth="1.2"
              strokeDasharray="4 4"
              vectorEffect="non-scaling-stroke"
            />
          )}

          {chartData.pointsB && (
            <polyline
              fill="none"
              stroke="#fbbf24"
              strokeWidth="2.2"
              strokeDasharray="6 4"
              vectorEffect="non-scaling-stroke"
              points={chartData.pointsB}
            />
          )}

          {chartData.pointsA && (
            <polyline
              fill="none"
              stroke="#22d3ee"
              strokeWidth="2.4"
              vectorEffect="non-scaling-stroke"
              points={chartData.pointsA}
            />
          )}

          <line
            x1={crosshairX}
            y1={0}
            x2={crosshairX}
            y2={height}
            stroke="#94a3b8"
            strokeWidth="1"
            opacity="0.55"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-500">
          <span>T+00:00</span>
          <span>T+{formatClock(chartData.maxDuration * 0.25)}</span>
          <span>T+{formatClock(chartData.maxDuration * 0.5)}</span>
          <span>T+{formatClock(chartData.maxDuration * 0.75)}</span>
          <span>T+{formatClock(chartData.maxDuration)}</span>
        </div>
      </section>

      {/* Side-by-Side Spec & Score Delta Matrix */}
      <section className="bg-[#0E131D] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">
            Architecture Trade-Off & Delta Matrix
          </h3>
          <span className="text-xs font-mono text-slate-400">Delta = Config A − Config B</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#07090E]/70 text-slate-400 font-mono uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4 font-medium">Engineering Parameter</th>
                <th className="py-3 px-4 font-medium text-cyan-300">{runA.configName}</th>
                <th className="py-3 px-4 font-medium text-amber-300">{runB.configName}</th>
                <th className="py-3 px-4 font-medium text-slate-200">Delta (A − B)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 font-mono tabular-nums">
              <tr>
                <td className="py-3 px-4 font-sans text-slate-300">Total Suit Mass</td>
                <td className="py-3 px-4 text-slate-100">{runA.totalMassKg.toFixed(1)} kg</td>
                <td className="py-3 px-4 text-slate-100">{runB.totalMassKg.toFixed(1)} kg</td>
                <td className={`py-3 px-4 ${massDelta <= 0 ? 'text-emerald-400' : 'text-amber-300'}`}>
                  {massDelta > 0 ? `+${massDelta}` : massDelta} kg
                </td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-sans text-slate-300">Mean Feasibility Score</td>
                <td className="py-3 px-4 text-cyan-300 font-bold">
                  {runA.meanFeasibilityScore} / 100
                </td>
                <td className="py-3 px-4 text-amber-300 font-bold">
                  {runB.meanFeasibilityScore} / 100
                </td>
                <td
                  className={`py-3 px-4 font-semibold ${
                    scoreDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {scoreDelta > 0 ? `+${scoreDelta}` : scoreDelta} pts
                </td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-sans text-slate-300">Mission Survival Rate</td>
                <td className="py-3 px-4 text-slate-100">
                  {runA.survivalProbabilityPct.toFixed(1)}%
                </td>
                <td className="py-3 px-4 text-slate-100">
                  {runB.survivalProbabilityPct.toFixed(1)}%
                </td>
                <td
                  className={`py-3 px-4 ${
                    survivalDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {survivalDelta > 0 ? `+${survivalDelta}` : survivalDelta}%
                </td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-sans text-slate-300">Readiness Grade</td>
                <td className={`py-3 px-4 ${gradeA.colorClass}`}>{gradeA.text}</td>
                <td className={`py-3 px-4 ${gradeB.colorClass}`}>{gradeB.text}</td>
                <td className="py-3 px-4 text-slate-400">—</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-sans text-slate-300">
                  Photobioreactor / Battery
                </td>
                <td className="py-3 px-4 text-slate-200">
                  {runA.bioreactorVolumeLiters} L · {runA.batteryCapacityWh} Wh
                </td>
                <td className="py-3 px-4 text-slate-200">
                  {runB.bioreactorVolumeLiters} L · {runB.batteryCapacityWh} Wh
                </td>
                <td className="py-3 px-4 text-slate-400">
                  {(runA.bioreactorVolumeLiters - runB.bioreactorVolumeLiters).toFixed(1)} L ·{' '}
                  {runA.batteryCapacityWh - runB.batteryCapacityWh} Wh
                </td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-sans text-slate-300">Membrane & Sealant</td>
                <td className="py-3 px-4 text-slate-200">
                  {runA.membraneGrade === 'GRAPHENE_OXIDE' ? 'Graphene Oxide' : 'Standard'} ·{' '}
                  {runA.nanogelHealRatePerSec.toFixed(3)}/s
                </td>
                <td className="py-3 px-4 text-slate-200">
                  {runB.membraneGrade === 'GRAPHENE_OXIDE' ? 'Graphene Oxide' : 'Standard'} ·{' '}
                  {runB.nanogelHealRatePerSec.toFixed(3)}/s
                </td>
                <td className="py-3 px-4 text-slate-400">
                  {(runA.nanogelHealRatePerSec - runB.nanogelHealRatePerSec).toFixed(3)}/s
                </td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-sans text-slate-300">Dominant Bottleneck</td>
                <td className="py-3 px-4 font-sans text-slate-300">{runA.dominantBottleneck}</td>
                <td className="py-3 px-4 font-sans text-slate-300">{runB.dominantBottleneck}</td>
                <td className="py-3 px-4 text-slate-500">Diagnostic</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
