import React, { useMemo, useState } from 'react';
import { Eye, Globe, Lock, Trash2 } from 'lucide-react';
import type { User } from 'firebase/auth';
import { calculateTotalSuitMassKg, type SuitHardwareConfig } from '../engine/biosuitPhysics';
import type { ReadinessGrade } from '../engine/feasibilityScorer';
import type {
  SavedHardwareConfigDoc,
  SavedSimulationRunDoc,
} from '../lib/firestoreVault';
import { BiosuitCompareOverlay, type ComparableRun } from './BiosuitCompareOverlay';

interface BlueprintVaultProps {
  user: User | null;
  onSignIn: () => void;
  myConfigs: SavedHardwareConfigDoc[];
  myRuns: SavedSimulationRunDoc[];
  publicBlueprints: SavedSimulationRunDoc[];
  onLoadConfigInTwin: (config: SuitHardwareConfig) => void;
  onLoadRunInTwin: (run: SavedSimulationRunDoc) => void;
  onDeleteConfig: (configId: string) => Promise<void>;
  onDeleteRun: (runId: string) => Promise<void>;
  onTogglePublish: (runId: string, nextIsPublic: boolean) => Promise<void>;
}

function getGradeLabel(grade: ReadinessGrade): { text: string; colorClass: string } {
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

function toComparableRun(run: SavedSimulationRunDoc, label: string): ComparableRun {
  const cfg: SuitHardwareConfig = {
    configName: run.configName,
    bioreactorVolumeLiters: run.bioreactorVolumeLiters,
    batteryCapacityWh: run.batteryCapacityWh,
    nanogelHealRatePerSec: run.nanogelHealRatePerSec,
    membraneGrade: run.membraneGrade,
    baseSuitMassKg: run.baseSuitMassKg,
  };

  return {
    label,
    configName: run.configName,
    bioreactorVolumeLiters: run.bioreactorVolumeLiters,
    batteryCapacityWh: run.batteryCapacityWh,
    nanogelHealRatePerSec: run.nanogelHealRatePerSec,
    membraneGrade: run.membraneGrade,
    totalMassKg: calculateTotalSuitMassKg(cfg),
    survivalProbabilityPct: run.survivalProbabilityPct,
    meanFeasibilityScore: run.meanFeasibilityScore,
    readinessGrade: run.readinessGrade,
    dominantBottleneck: run.dominantBottleneck,
    sampleTelemetry: run.sampleTelemetry,
  };
}

export const BlueprintVault: React.FC<BlueprintVaultProps> = ({
  user,
  onSignIn,
  myConfigs,
  myRuns,
  publicBlueprints,
  onLoadConfigInTwin,
  onLoadRunInTwin,
  onDeleteConfig,
  onDeleteRun,
  onTogglePublish,
}) => {
  const [runAId, setRunAId] = useState<string | null>(null);
  const [runBId, setRunBId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const allAccessibleRuns = useMemo(() => {
    const map = new Map<string, SavedSimulationRunDoc>();
    myRuns.forEach((r) => map.set(r.id, r));
    publicBlueprints.forEach((r) => {
      if (!map.has(r.id)) map.set(r.id, r);
    });
    return map;
  }, [myRuns, publicBlueprints]);

  const selectedRunA = runAId ? allAccessibleRuns.get(runAId) : undefined;
  const selectedRunB = runBId ? allAccessibleRuns.get(runBId) : undefined;

  const handleToggle = async (run: SavedSimulationRunDoc) => {
    setBusyId(run.id);
    try {
      await onTogglePublish(run.id, !run.isPublic);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Inline Vault A/B Overlay when 2 runs are selected */}
      {selectedRunA && selectedRunB && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              Vault Trajectory Comparison
            </h2>
            <button
              type="button"
              onClick={() => {
                setRunAId(null);
                setRunBId(null);
              }}
              className="px-3 py-1 rounded text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700"
            >
              Clear Overlay Selection
            </button>
          </div>
          <BiosuitCompareOverlay
            runA={toComparableRun(selectedRunA, 'Selected A')}
            runB={toComparableRun(selectedRunB, 'Selected B')}
          />
        </section>
      )}

      {/* User Private Sandbox & Published Runs */}
      <section className="bg-[#0E131D] border border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Private Engineering Sandbox
            </h2>
            <p className="text-xs text-slate-400">
              All saved runs stay private by default until explicitly published to the community
              gallery.
            </p>
          </div>
          {(runAId || runBId) && !(selectedRunA && selectedRunB) && (
            <span className="text-xs font-mono text-cyan-300">
              {selectedRunA ? `Run A: ${selectedRunA.configName}` : 'Select Run A'} ·{' '}
              {selectedRunB ? `Run B: ${selectedRunB.configName}` : 'Select Run B'}
            </span>
          )}
        </div>

        {!user ? (
          <div className="p-5 bg-[#07090E] border border-slate-800/80 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-medium text-slate-200 flex items-center gap-2">
                <Lock className="w-4 h-4 text-slate-400" />
                Sign in to save hardware specs and simulation runs
              </div>
              <p className="text-xs text-slate-400">
                Your saved runs remain strictly private until you choose Publish Run.
              </p>
            </div>
            <button
              type="button"
              onClick={onSignIn}
              className="px-4 py-2 rounded-md text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 whitespace-nowrap shrink-0"
            >
              Sign In with Google
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {/* My Saved Simulation Runs */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400">
                My Simulation Runs ({myRuns.length})
              </h3>
              {myRuns.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">
                  No saved simulation runs yet. Run a Monte Carlo stress test in Digital Twin and
                  click Save Run to Vault.
                </p>
              ) : (
                <div className="divide-y divide-slate-800/80 border border-slate-800/80 rounded-md bg-[#07090E]">
                  {myRuns.map((run) => {
                    const grade = getGradeLabel(run.readinessGrade);
                    return (
                      <div
                        key={run.id}
                        className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="text-sm font-medium text-slate-100">
                              {run.configName}
                            </span>
                            <span className={`text-xs font-mono ${grade.colorClass}`}>
                              {grade.text}
                            </span>
                            <span className="text-xs font-mono text-slate-400 flex items-center gap-1">
                              {run.isPublic ? (
                                <>
                                  <Globe className="w-3 h-3 text-cyan-300" />
                                  Published
                                </>
                              ) : (
                                <>
                                  <Lock className="w-3 h-3 text-slate-500" />
                                  Private
                                </>
                              )}
                            </span>
                          </div>
                          <div className="text-xs font-mono tabular-nums text-slate-400">
                            Score {run.meanFeasibilityScore}/100 · Survival{' '}
                            {run.survivalProbabilityPct}% · {run.bioreactorVolumeLiters}L ·{' '}
                            {run.batteryCapacityWh}Wh · {run.monteCarloRuns} runs
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => onLoadRunInTwin(run)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700"
                          >
                            <Eye className="w-3 h-3" />
                            Inspect
                          </button>
                          <button
                            type="button"
                            onClick={() => setRunAId(run.id)}
                            className={`px-2.5 py-1.5 rounded text-xs font-mono border ${
                              runAId === run.id
                                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                                : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                            }`}
                          >
                            Set A
                          </button>
                          <button
                            type="button"
                            onClick={() => setRunBId(run.id)}
                            className={`px-2.5 py-1.5 rounded text-xs font-mono border ${
                              runBId === run.id
                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                                : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                            }`}
                          >
                            Set B
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggle(run)}
                            disabled={busyId === run.id}
                            className="px-2.5 py-1.5 rounded text-xs font-medium bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-slate-700 disabled:opacity-50"
                          >
                            {run.isPublic ? 'Make Private' : 'Publish Run'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteRun(run.id)}
                            aria-label={`Delete ${run.configName}`}
                            className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* My Saved Hardware Configs */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400">
                Saved Hardware Specs ({myConfigs.length})
              </h3>
              {myConfigs.length === 0 ? (
                <p className="text-xs text-slate-400 py-1">
                  No saved hardware presets yet. Save a configuration from the Digital Twin sidebar.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {myConfigs.map((cfg) => {
                    const asSpec: SuitHardwareConfig = {
                      configName: cfg.configName,
                      bioreactorVolumeLiters: cfg.bioreactorVolumeLiters,
                      batteryCapacityWh: cfg.batteryCapacityWh,
                      nanogelHealRatePerSec: cfg.nanogelHealRatePerSec,
                      membraneGrade: cfg.membraneGrade,
                      baseSuitMassKg: cfg.baseSuitMassKg,
                    };
                    return (
                      <div
                        key={cfg.id}
                        className="p-3.5 rounded-md bg-[#07090E] border border-slate-800/80 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-xs font-medium text-slate-100">{cfg.configName}</div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                            {calculateTotalSuitMassKg(asSpec)} kg · {cfg.bioreactorVolumeLiters}L ·{' '}
                            {cfg.batteryCapacityWh}Wh
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onLoadConfigInTwin(asSpec)}
                            className="px-2.5 py-1 rounded text-xs font-medium bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-slate-700"
                          >
                            Apply
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteConfig(cfg.id)}
                            aria-label={`Delete spec ${cfg.configName}`}
                            className="p-1.5 rounded text-slate-400 hover:text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Public Blueprints Gallery */}
      <section className="bg-[#0E131D] border border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Public Bio-Suit Blueprints
            </h2>
            <p className="text-xs text-slate-400">
              Opt-in verified hardware trajectories shared by engineers for direct A/B benchmarking.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400">
            {publicBlueprints.length} published
          </span>
        </div>

        {publicBlueprints.length === 0 ? (
          <div className="p-5 bg-[#07090E] border border-slate-800/80 rounded-lg text-xs text-slate-400">
            No public blueprints have been published yet. Sign in, save a simulation run, and click
            Publish Run to share your architecture.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80 border border-slate-800/80 rounded-md bg-[#07090E]">
            {publicBlueprints.map((run) => {
              const grade = getGradeLabel(run.readinessGrade);
              return (
                <div
                  key={run.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-sm font-medium text-slate-100">{run.configName}</span>
                      <span className={`text-xs font-mono ${grade.colorClass}`}>{grade.text}</span>
                      <span className="text-xs text-slate-400">by {run.authorDisplayName}</span>
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-400">
                      Score {run.meanFeasibilityScore}/100 · Survival {run.survivalProbabilityPct}%
                      · {run.bioreactorVolumeLiters}L · {run.batteryCapacityWh}Wh ·{' '}
                      {run.membraneGrade === 'GRAPHENE_OXIDE' ? 'Graphene Oxide' : 'Standard'}
                    </div>
                    <p className="text-xs text-slate-400">{run.dominantBottleneck}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onLoadRunInTwin(run)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700"
                    >
                      <Eye className="w-3 h-3" />
                      Load in Twin
                    </button>
                    <button
                      type="button"
                      onClick={() => setRunAId(run.id)}
                      className={`px-2.5 py-1.5 rounded text-xs font-mono border ${
                        runAId === run.id
                          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                      }`}
                    >
                      Set A
                    </button>
                    <button
                      type="button"
                      onClick={() => setRunBId(run.id)}
                      className={`px-2.5 py-1.5 rounded text-xs font-mono border ${
                        runBId === run.id
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                      }`}
                    >
                      Set B
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
