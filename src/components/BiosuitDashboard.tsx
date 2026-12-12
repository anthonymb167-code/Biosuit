import React, { useMemo } from 'react';
import { BookmarkPlus, Globe, Lock } from 'lucide-react';
import type { SuitHardwareConfig, TelemetryFrame } from '../engine/biosuitPhysics';
import { calculateTotalSuitMassKg } from '../engine/biosuitPhysics';
import type { FeasibilityReport, ReadinessGrade } from '../engine/feasibilityScorer';
import { TelemetryCharts } from './TelemetryCharts';

export interface SimulationSummaryView {
  totalRuns: number;
  missionDurationSeconds: number;
  chaosProbability: number;
  missionSurvivalProbabilityPct: number;
  meanFeasibilityScore: number;
  readinessGrade: ReadinessGrade;
  dominantBottleneck: string;
}

interface BiosuitDashboardProps {
  config: SuitHardwareConfig;
  summary: SimulationSummaryView;
  sampleReport: FeasibilityReport;
  telemetry: TelemetryFrame[];
  isSavingRun: boolean;
  savedRunId: string | null;
  savedIsPublic: boolean;
  isUpdatingVisibility: boolean;
  canSaveToVault: boolean;
  onSaveRunToVault: () => void;
  onTogglePublish?: (runId: string, nextState: boolean) => Promise<void>;
  onRequireSignIn: () => void;
}

function formatTimestampHMS(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getGradeIndicator(grade: ReadinessGrade): {
  glyph: string;
  label: string;
  colorClass: string;
} {
  switch (grade) {
    case 'FLIGHT_READY':
      return { glyph: '●', label: 'FLIGHT READY', colorClass: 'text-emerald-400' };
    case 'PROTOTYPE_VIABLE':
      return { glyph: '●', label: 'PROTOTYPE VIABLE', colorClass: 'text-cyan-300' };
    case 'MARGINAL':
      return { glyph: '▲', label: 'MARGINAL', colorClass: 'text-amber-400' };
    case 'CRITICAL_FAILURE':
      return { glyph: '✖', label: 'CRITICAL FAILURE', colorClass: 'text-rose-400' };
  }
}

export const BiosuitDashboard: React.FC<BiosuitDashboardProps> = ({
  config,
  summary,
  sampleReport,
  telemetry,
  isSavingRun,
  savedRunId,
  savedIsPublic,
  isUpdatingVisibility,
  canSaveToVault,
  onSaveRunToVault,
  onTogglePublish,
  onRequireSignIn,
}) => {
  const totalMassKg = calculateTotalSuitMassKg(config);
  const grade = getGradeIndicator(summary.readinessGrade);

  const faultEvents = useMemo(
    () =>
      telemetry.flatMap((f) =>
        f.activeFaults.map((fault) => ({
          ...fault,
          alertLevel: f.aiStatus.alertLevel,
          countermeasures: f.aiStatus.activeCountermeasures,
        }))
      ),
    [telemetry]
  );

  return (
    <div className="space-y-6">
      {/* Zone 1: Top Feasibility Banner */}
      <section className="bg-[#0E131D] border border-slate-800 rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-xl font-semibold tracking-tight text-slate-100">
                {config.configName}
              </h1>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className={`text-xs font-mono font-semibold tracking-wide ${grade.colorClass}`}>
                {grade.glyph} {grade.label}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
              <span>{totalMassKg} kg total mass</span>
              <span aria-hidden="true">·</span>
              <span>{config.bioreactorVolumeLiters} L bioreactor</span>
              <span aria-hidden="true">·</span>
              <span>{config.batteryCapacityWh} Wh battery</span>
              <span aria-hidden="true">·</span>
              <span>{config.membraneGrade === 'GRAPHENE_OXIDE' ? 'Graphene Oxide' : 'Standard'} membrane</span>
              <span aria-hidden="true">·</span>
              <span>{summary.totalRuns} Monte Carlo {summary.totalRuns === 1 ? 'run' : 'runs'}</span>
            </div>

            <p className="text-sm text-slate-300 pt-1">{summary.dominantBottleneck}</p>
          </div>

          {/* Save / Privacy-by-Default Publish Action */}
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {savedRunId && onTogglePublish ? (
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono text-slate-400 flex items-center gap-1.5">
                  {savedIsPublic ? (
                    <>
                      <Globe className="w-3.5 h-3.5 text-cyan-300" />
                      Public Blueprint
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5 text-slate-400" />
                      Private Sandbox
                    </>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => void onTogglePublish(savedRunId, !savedIsPublic)}
                  disabled={isUpdatingVisibility}
                  className={`px-4 py-2 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                    savedIsPublic
                      ? 'bg-cyan-950/70 border-cyan-500/60 text-cyan-200 hover:bg-cyan-900/70'
                      : 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  {isUpdatingVisibility
                    ? 'Updating...'
                    : savedIsPublic
                      ? 'Unpublish Blueprint'
                      : 'Publish Run'}
                </button>
              </div>
            ) : canSaveToVault ? (
              <button
                type="button"
                onClick={onSaveRunToVault}
                disabled={isSavingRun}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-cyan-300" />
                {isSavingRun ? 'Saving Run...' : 'Save Run to Vault'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onRequireSignIn}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5 text-slate-400" />
                Sign In to Save Run
              </button>
            )}
          </div>
        </div>

        {/* 4-column Precision Metric Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-5 pt-5 border-t border-slate-800/90">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Feasibility Score
            </div>
            <div className="mt-1 flex items-baseline">
              <span className="text-2xl font-mono font-bold tabular-nums text-cyan-300">
                {summary.meanFeasibilityScore}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">/ 100</span>
            </div>
          </div>

          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Survival Probability
            </div>
            <div className="mt-1 flex items-baseline">
              <span className="text-2xl font-mono font-bold tabular-nums text-emerald-400">
                {summary.missionSurvivalProbabilityPct.toFixed(1)}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">%</span>
            </div>
          </div>

          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Net Loop Closure
            </div>
            <div className="mt-1 flex items-baseline">
              <span className="text-2xl font-mono font-bold tabular-nums text-slate-100">
                {sampleReport.metrics.netLoopClosurePct.toFixed(1)}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">% O₂ balance</span>
            </div>
          </div>

          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Autonomous Recoveries
            </div>
            <div className="mt-1 flex items-baseline">
              <span className="text-2xl font-mono font-bold tabular-nums text-amber-300">
                {faultEvents.length}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">
                {faultEvents.length === 1 ? 'fault event' : 'fault events'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Zone 2: Synchronized Multi-Line Telemetry Charts */}
      <TelemetryCharts telemetry={telemetry} />

      {/* Zone 3: AI Homeostasis & Fault Event Timeline */}
      <section className="bg-[#0E131D] border border-slate-800 rounded-lg p-4">
        <div className="flex items-center justify-between gap-4 mb-3">
          <h2 className="text-sm font-semibold text-slate-100">
            AI Homeostasis & Fault Event Log
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            Peak CO₂ {sampleReport.metrics.maxCo2Kpa.toFixed(3)} kPa · Min O₂{' '}
            {sampleReport.metrics.minO2Grams.toFixed(1)} g · Peak Temp{' '}
            {sampleReport.metrics.peakSkinTempC.toFixed(2)} °C
          </span>
        </div>

        {faultEvents.length === 0 ? (
          <p className="text-xs text-slate-400 py-3">
            No chaos anomalies triggered in this sample trajectory. Increase chaos probability to
            stress-test Tier 2 and Tier 3 recovery logic.
          </p>
        ) : (
          <div className="divide-y divide-slate-800/80 max-h-64 overflow-y-auto">
            {faultEvents.map((ev, idx) => (
              <div
                key={`${ev.timestampSeconds}-${ev.type}-${idx}`}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-mono tabular-nums text-rose-400 font-medium">
                    {formatTimestampHMS(ev.timestampSeconds)}
                  </span>
                  <span className="font-mono font-semibold text-slate-200">
                    [{ev.type}]
                  </span>
                  <span className="text-slate-400">{ev.description}</span>
                </div>

                {ev.countermeasures.length > 0 && (
                  <div className="text-[11px] font-mono text-cyan-300 shrink-0">
                    {ev.countermeasures.join(' · ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
