import React from 'react';
import { Play, Save } from 'lucide-react';
import {
  calculateMassExertionMultiplier,
  calculateTotalSuitMassKg,
  SUIT_PRESETS,
  type MembraneGrade,
  type SuitHardwareConfig,
} from '../engine/biosuitPhysics';

interface SimulationConfigSidebarProps {
  config: SuitHardwareConfig;
  onChangeConfig: (next: SuitHardwareConfig) => void;
  durationHours: number;
  onChangeDurationHours: (hours: number) => void;
  chaosProbability: number;
  onChangeChaosProbability: (prob: number) => void;
  monteCarloRuns: number;
  onChangeMonteCarloRuns: (runs: number) => void;
  isRunning: boolean;
  onRunSimulation: () => void;
  canSaveConfig: boolean;
  isSavingConfig: boolean;
  onSaveConfig: () => void;
}

export const SimulationConfigSidebar: React.FC<SimulationConfigSidebarProps> = ({
  config,
  onChangeConfig,
  durationHours,
  onChangeDurationHours,
  chaosProbability,
  onChangeChaosProbability,
  monteCarloRuns,
  onChangeMonteCarloRuns,
  isRunning,
  onRunSimulation,
  canSaveConfig,
  isSavingConfig,
  onSaveConfig,
}) => {
  const totalMassKg = calculateTotalSuitMassKg(config);
  const exertionMultiplier = calculateMassExertionMultiplier(config);

  const updateField = <K extends keyof SuitHardwareConfig>(
    key: K,
    value: SuitHardwareConfig[K]
  ) => {
    onChangeConfig({ ...config, [key]: value });
  };

  return (
    <aside className="bg-[#0E131D] border border-slate-800 rounded-lg p-4 space-y-3.5 h-fit">
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100 whitespace-nowrap">
            Hardware Spec
          </h2>
          <span className="text-xs font-mono tabular-nums text-cyan-300 whitespace-nowrap">
            {totalMassKg} kg · {exertionMultiplier.toFixed(3)}x
          </span>
        </div>

        <div className="space-y-1">
          <label htmlFor="preset-select" className="block text-xs text-slate-400">
            Reference Presets
          </label>
          <select
            id="preset-select"
            value={
              Object.entries(SUIT_PRESETS).find(
                ([, p]) => p.configName === config.configName
              )?.[0] ?? 'custom'
            }
            onChange={(e) => {
              const preset = SUIT_PRESETS[e.target.value];
              if (preset) onChangeConfig({ ...preset });
            }}
            className="w-full bg-[#07090E] border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <option value="lightweightAgile">Lightweight Agile (Config A)</option>
            <option value="heavyTank">Heavy Tank (Config B)</option>
            <option value="lunarBalanced">Lunar EVA Baseline</option>
            <option value="custom">Custom Configuration</option>
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="config-name-input" className="block text-xs text-slate-400">
            Configuration Name
          </label>
          <input
            id="config-name-input"
            type="text"
            maxLength={120}
            value={config.configName}
            onChange={(e) => updateField('configName', e.target.value)}
            className="w-full bg-[#07090E] border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          />
        </div>
      </div>

      {/* Hardware Parameter Sliders */}
      <div className="space-y-3 pt-3 border-t border-slate-800/80">
        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <label htmlFor="bioreactor-vol" className="text-slate-300">
              Photobioreactor Volume
            </label>
            <span className="font-mono tabular-nums text-cyan-300">
              {config.bioreactorVolumeLiters.toFixed(1)} L
            </span>
          </div>
          <input
            id="bioreactor-vol"
            type="range"
            min={1.0}
            max={8.0}
            step={0.5}
            value={config.bioreactorVolumeLiters}
            onChange={(e) => updateField('bioreactorVolumeLiters', Number(e.target.value))}
            className="w-full foundry-slider"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <label htmlFor="battery-cap" className="text-slate-300">
              Battery Capacity
            </label>
            <span className="font-mono tabular-nums text-cyan-300">
              {config.batteryCapacityWh} Wh
            </span>
          </div>
          <input
            id="battery-cap"
            type="range"
            min={400}
            max={2500}
            step={100}
            value={config.batteryCapacityWh}
            onChange={(e) => updateField('batteryCapacityWh', Number(e.target.value))}
            className="w-full foundry-slider"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <label htmlFor="nanogel-rate" className="text-slate-300">
              Nanogel Self-Healing Rate
            </label>
            <span className="font-mono tabular-nums text-cyan-300">
              {config.nanogelHealRatePerSec.toFixed(3)} /s
            </span>
          </div>
          <input
            id="nanogel-rate"
            type="range"
            min={0.001}
            max={0.015}
            step={0.001}
            value={config.nanogelHealRatePerSec}
            onChange={(e) => updateField('nanogelHealRatePerSec', Number(e.target.value))}
            className="w-full foundry-slider"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <label htmlFor="base-mass" className="text-slate-300">
              Base Suit Structural Mass
            </label>
            <span className="font-mono tabular-nums text-cyan-300">
              {config.baseSuitMassKg.toFixed(1)} kg
            </span>
          </div>
          <input
            id="base-mass"
            type="range"
            min={25}
            max={55}
            step={0.5}
            value={config.baseSuitMassKg}
            onChange={(e) => updateField('baseSuitMassKg', Number(e.target.value))}
            className="w-full foundry-slider"
          />
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs text-slate-300">Nanofiltration Membrane</span>
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#07090E] border border-slate-800 rounded-md">
            {(['GRAPHENE_OXIDE', 'STANDARD'] as MembraneGrade[]).map((grade) => {
              const active = config.membraneGrade === grade;
              return (
                <button
                  key={grade}
                  type="button"
                  onClick={() => updateField('membraneGrade', grade)}
                  className={`py-1.5 px-2 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {grade === 'GRAPHENE_OXIDE' ? 'Graphene Oxide' : 'Standard'}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Mission & Monte Carlo Controls */}
      <div className="space-y-4 pt-4 border-t border-slate-800/80">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Monte Carlo Stress Test
        </h3>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <label htmlFor="eva-duration" className="text-slate-300">
              EVA Mission Window
            </label>
            <span className="font-mono tabular-nums text-slate-200">{durationHours} hrs</span>
          </div>
          <input
            id="eva-duration"
            type="range"
            min={1}
            max={8}
            step={1}
            value={durationHours}
            onChange={(e) => onChangeDurationHours(Number(e.target.value))}
            className="w-full foundry-slider"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <label htmlFor="chaos-prob" className="text-slate-300">
              Chaos Fault Probability
            </label>
            <span className="font-mono tabular-nums text-amber-300">
              {(chaosProbability * 100).toFixed(1)}% / tick
            </span>
          </div>
          <input
            id="chaos-prob"
            type="range"
            min={0}
            max={0.05}
            step={0.005}
            value={chaosProbability}
            onChange={(e) => onChangeChaosProbability(Number(e.target.value))}
            className="w-full foundry-slider"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <label htmlFor="mc-runs" className="text-slate-300">
              Monte Carlo Runs
            </label>
            <span className="font-mono tabular-nums text-slate-200">{monteCarloRuns} runs</span>
          </div>
          <input
            id="mc-runs"
            type="range"
            min={1}
            max={200}
            step={1}
            value={monteCarloRuns}
            onChange={(e) => onChangeMonteCarloRuns(Number(e.target.value))}
            className="w-full foundry-slider"
          />
        </div>
      </div>

      {/* Primary Execution Bar */}
      <div className="space-y-2.5 pt-2">
        <button
          type="button"
          onClick={onRunSimulation}
          disabled={isRunning}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap disabled:opacity-60"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          {isRunning ? 'Running Simulation...' : 'Run Simulation'}
        </button>

        {canSaveConfig && (
          <button
            type="button"
            onClick={onSaveConfig}
            disabled={isSavingConfig}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5 text-slate-400" />
            {isSavingConfig ? 'Saving Spec...' : 'Save Hardware Spec'}
          </button>
        )}
      </div>
    </aside>
  );
};
