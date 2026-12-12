import React, { useCallback, useEffect, useState } from 'react';
import { GitCompare, Trophy } from 'lucide-react';
import {
  calculateTotalSuitMassKg,
  SUIT_PRESETS,
  type MembraneGrade,
  type SuitHardwareConfig,
} from '../engine/biosuitPhysics';
import {
  compareSuitArchitectures,
  type ABComparisonResult,
} from '../engine/feasibilityScorer';
import { BiosuitCompareOverlay, type ComparableRun } from './BiosuitCompareOverlay';

interface ConfigPanelProps {
  title: string;
  accentClass: string;
  config: SuitHardwareConfig;
  onChange: (next: SuitHardwareConfig) => void;
}

const HardwareMiniForm: React.FC<ConfigPanelProps> = ({
  title,
  accentClass,
  config,
  onChange,
}) => {
  const massKg = calculateTotalSuitMassKg(config);
  const update = <K extends keyof SuitHardwareConfig>(k: K, v: SuitHardwareConfig[K]) => {
    onChange({ ...config, [k]: v });
  };

  return (
    <div className="bg-[#0E131D] border border-slate-800 rounded-lg p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-mono uppercase tracking-wider font-semibold ${accentClass}`}>
          {title}
        </span>
        <span className="text-xs font-mono tabular-nums text-slate-300">{massKg} kg total</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Preset</label>
          <select
            value={
              Object.entries(SUIT_PRESETS).find(([, p]) => p.configName === config.configName)?.[0] ??
              'custom'
            }
            onChange={(e) => {
              const p = SUIT_PRESETS[e.target.value];
              if (p) onChange({ ...p });
            }}
            className="w-full bg-[#07090E] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="lightweightAgile">Lightweight Agile (Config A)</option>
            <option value="heavyTank">Heavy Tank (Config B)</option>
            <option value="lunarBalanced">Lunar EVA Baseline</option>
            <option value="custom">Custom</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Membrane Grade</label>
          <select
            value={config.membraneGrade}
            onChange={(e) => update('membraneGrade', e.target.value as MembraneGrade)}
            className="w-full bg-[#07090E] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="GRAPHENE_OXIDE">Graphene Oxide</option>
            <option value="STANDARD">Standard</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 text-xs">
        <div>
          <div className="flex justify-between mb-1">
            <span className="text-slate-400">Bioreactor</span>
            <span className="font-mono tabular-nums text-slate-200">
              {config.bioreactorVolumeLiters.toFixed(1)} L
            </span>
          </div>
          <input
            type="range"
            min={1}
            max={8}
            step={0.5}
            value={config.bioreactorVolumeLiters}
            onChange={(e) => update('bioreactorVolumeLiters', Number(e.target.value))}
            className="w-full foundry-slider"
          />
        </div>

        <div>
          <div className="flex justify-between mb-1">
            <span className="text-slate-400">Battery</span>
            <span className="font-mono tabular-nums text-slate-200">
              {config.batteryCapacityWh} Wh
            </span>
          </div>
          <input
            type="range"
            min={400}
            max={2500}
            step={100}
            value={config.batteryCapacityWh}
            onChange={(e) => update('batteryCapacityWh', Number(e.target.value))}
            className="w-full foundry-slider"
          />
        </div>

        <div>
          <div className="flex justify-between mb-1">
            <span className="text-slate-400">Nanogel Heal</span>
            <span className="font-mono tabular-nums text-slate-200">
              {config.nanogelHealRatePerSec.toFixed(3)}/s
            </span>
          </div>
          <input
            type="range"
            min={0.001}
            max={0.015}
            step={0.001}
            value={config.nanogelHealRatePerSec}
            onChange={(e) => update('nanogelHealRatePerSec', Number(e.target.value))}
            className="w-full foundry-slider"
          />
        </div>

        <div>
          <div className="flex justify-between mb-1">
            <span className="text-slate-400">Base Mass</span>
            <span className="font-mono tabular-nums text-slate-200">
              {config.baseSuitMassKg.toFixed(1)} kg
            </span>
          </div>
          <input
            type="range"
            min={25}
            max={55}
            step={0.5}
            value={config.baseSuitMassKg}
            onChange={(e) => update('baseSuitMassKg', Number(e.target.value))}
            className="w-full foundry-slider"
          />
        </div>
      </div>
    </div>
  );
};

export const ABComparisonLab: React.FC = () => {
  const [configA, setConfigA] = useState<SuitHardwareConfig>({ ...SUIT_PRESETS.lightweightAgile });
  const [configB, setConfigB] = useState<SuitHardwareConfig>({ ...SUIT_PRESETS.heavyTank });
  const [durationHours, setDurationHours] = useState(4);
  const [runsPerConfig, setRunsPerConfig] = useState(50);
  const [chaosProbability, setChaosProbability] = useState(0.015);
  const [isComparing, setIsComparing] = useState(false);

  const [result, setResult] = useState<ABComparisonResult>(() =>
    compareSuitArchitectures(
      SUIT_PRESETS.lightweightAgile,
      SUIT_PRESETS.heavyTank,
      14400,
      30,
      0.015,
      101
    )
  );

  const runComparison = useCallback(async () => {
    setIsComparing(true);
    try {
      const res = await fetch('/api/simulate/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          configA,
          configB,
          durationSeconds: durationHours * 3600,
          runsPerConfig,
          chaosProbability,
          seed: 101,
        }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as ABComparisonResult & {
        configA: SuitHardwareConfig;
        configB: SuitHardwareConfig;
      };
      setResult({
        winner: data.winner,
        comparison: data.comparison,
        deltas: data.deltas,
      });
    } catch {
      // Deterministic client-side fallback if backend is mid-restart
      const localResult = compareSuitArchitectures(
        configA,
        configB,
        durationHours * 3600,
        runsPerConfig,
        chaosProbability,
        101
      );
      setResult(localResult);
    } finally {
      setIsComparing(false);
    }
  }, [configA, configB, durationHours, runsPerConfig, chaosProbability]);

  useEffect(() => {
    void runComparison();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const comparableA: ComparableRun = {
    label: 'Config A',
    configName: result.comparison[0].configName,
    bioreactorVolumeLiters: configA.bioreactorVolumeLiters,
    batteryCapacityWh: configA.batteryCapacityWh,
    nanogelHealRatePerSec: configA.nanogelHealRatePerSec,
    membraneGrade: configA.membraneGrade,
    totalMassKg: result.comparison[0].totalMassKg,
    survivalProbabilityPct: result.comparison[0].survivalProbabilityPct,
    meanFeasibilityScore: result.comparison[0].meanFeasibilityScore,
    readinessGrade: result.comparison[0].readinessGrade,
    dominantBottleneck: result.comparison[0].dominantBottleneck,
    sampleTelemetry: result.comparison[0].sampleTelemetry,
  };

  const comparableB: ComparableRun = {
    label: 'Config B',
    configName: result.comparison[1].configName,
    bioreactorVolumeLiters: configB.bioreactorVolumeLiters,
    batteryCapacityWh: configB.batteryCapacityWh,
    nanogelHealRatePerSec: configB.nanogelHealRatePerSec,
    membraneGrade: configB.membraneGrade,
    totalMassKg: result.comparison[1].totalMassKg,
    survivalProbabilityPct: result.comparison[1].survivalProbabilityPct,
    meanFeasibilityScore: result.comparison[1].meanFeasibilityScore,
    readinessGrade: result.comparison[1].readinessGrade,
    dominantBottleneck: result.comparison[1].dominantBottleneck,
    sampleTelemetry: result.comparison[1].sampleTelemetry,
  };

  return (
    <div className="space-y-6">
      {/* Architecture Inputs & Control Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <HardwareMiniForm
          title="Architecture A (Primary Candidate)"
          accentClass="text-cyan-300"
          config={configA}
          onChange={setConfigA}
        />
        <HardwareMiniForm
          title="Architecture B (Baseline Reference)"
          accentClass="text-amber-300"
          config={configB}
          onChange={setConfigB}
        />
      </div>

      {/* Shared Monte Carlo Controls + Compare Trigger + Winner Banner */}
      <section className="bg-[#0E131D] border border-slate-800 rounded-lg p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6 text-xs">
          <label className="flex items-center gap-2 text-slate-300">
            <span>Window</span>
            <select
              value={durationHours}
              onChange={(e) => setDurationHours(Number(e.target.value))}
              className="bg-[#07090E] border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
            >
              {[2, 4, 6, 8].map((h) => (
                <option key={h} value={h}>
                  {h} hrs
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2 text-slate-300">
            <span>Runs / Config</span>
            <select
              value={runsPerConfig}
              onChange={(e) => setRunsPerConfig(Number(e.target.value))}
              className="bg-[#07090E] border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
            >
              {[20, 50, 100, 150].map((r) => (
                <option key={r} value={r}>
                  {r} runs
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2 text-slate-300">
            <span>Chaos Rate</span>
            <select
              value={chaosProbability}
              onChange={(e) => setChaosProbability(Number(e.target.value))}
              className="bg-[#07090E] border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
            >
              <option value={0.01}>1.0% / tick</option>
              <option value={0.015}>1.5% / tick</option>
              <option value={0.03}>3.0% / tick</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between xl:justify-end gap-4">
          <div className="flex items-center gap-2 text-xs font-mono">
            <Trophy className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="text-slate-400">Optimal Trade-Off:</span>
            <span className="font-semibold text-emerald-300">{result.winner}</span>
          </div>

          <button
            type="button"
            onClick={() => void runComparison()}
            disabled={isComparing}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <GitCompare className="w-3.5 h-3.5" />
            {isComparing ? 'Comparing...' : 'Compare Architectures'}
          </button>
        </div>
      </section>

      <BiosuitCompareOverlay runA={comparableA} runB={comparableB} />
    </div>
  );
};
