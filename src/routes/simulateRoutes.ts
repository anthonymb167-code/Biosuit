import express, { type Request, type Response } from 'express';
import {
  SUIT_PRESETS,
  type SuitHardwareConfig,
  type TelemetryFrame,
} from '../engine/biosuitPhysics';
import {
  compareSuitArchitectures,
  createSeededRng,
  downsampleTelemetry,
  evaluateFeasibility,
  runMissionSimulation,
  type FeasibilityReport,
} from '../engine/feasibilityScorer';

const router = express.Router();

interface SimulationRequest {
  durationSeconds?: number;
  dtSeconds?: number;
  chaosProbability?: number;
  monteCarloRuns?: number;
  config?: Partial<SuitHardwareConfig>;
  seed?: number;
}

function normalizeConfig(partial?: Partial<SuitHardwareConfig>): SuitHardwareConfig {
  const base = SUIT_PRESETS.lightweightAgile;
  return {
    configName:
      typeof partial?.configName === 'string' && partial.configName.trim().length > 0
        ? partial.configName.trim().slice(0, 120)
        : base.configName,
    bioreactorVolumeLiters: Math.min(
      20,
      Math.max(0.5, Number(partial?.bioreactorVolumeLiters ?? base.bioreactorVolumeLiters))
    ),
    batteryCapacityWh: Math.min(
      10000,
      Math.max(100, Number(partial?.batteryCapacityWh ?? base.batteryCapacityWh))
    ),
    nanogelHealRatePerSec: Math.min(
      0.05,
      Math.max(0.0005, Number(partial?.nanogelHealRatePerSec ?? base.nanogelHealRatePerSec))
    ),
    membraneGrade:
      partial?.membraneGrade === 'STANDARD' || partial?.membraneGrade === 'GRAPHENE_OXIDE'
        ? partial.membraneGrade
        : base.membraneGrade,
    baseSuitMassKg: Math.min(
      120,
      Math.max(15, Number(partial?.baseSuitMassKg ?? base.baseSuitMassKg))
    ),
  };
}

router.post('/api/simulate/biosuit', (req: Request, res: Response) => {
  const {
    durationSeconds = 14400,
    dtSeconds = 10,
    chaosProbability = 0.015,
    monteCarloRuns = 50,
    config,
    seed,
  }: SimulationRequest = req.body ?? {};

  const safeDuration = Math.min(86400, Math.max(60, Number(durationSeconds) || 14400));
  const safeDt = Math.min(60, Math.max(1, Number(dtSeconds) || 10));
  const safeChaos = Math.min(0.25, Math.max(0, Number(chaosProbability) ?? 0.015));
  const runs = Math.min(Math.max(1, Math.round(Number(monteCarloRuns) || 1)), 200);
  const resolvedConfig = normalizeConfig(config);

  const batchReports: FeasibilityReport[] = [];
  let sampleTelemetry: TelemetryFrame[] = [];

  for (let i = 0; i < runs; i++) {
    const rng =
      typeof seed === 'number' && Number.isFinite(seed)
        ? createSeededRng(seed + i * 7919)
        : Math.random;
    const telemetry = runMissionSimulation(safeDuration, safeDt, safeChaos, resolvedConfig, rng);
    const report = evaluateFeasibility(telemetry, safeDuration);
    batchReports.push(report);

    if (i === 0) {
      sampleTelemetry = downsampleTelemetry(telemetry, 120);
    }
  }

  const survivedCount = batchReports.filter((r) => r.survivalRatePct >= 99.0).length;
  const avgFeasibilityScore =
    batchReports.reduce((acc, r) => acc + r.overallScore, 0) / batchReports.length;

  const bottleneckCounts: Record<string, number> = {};
  batchReports.forEach((r) => {
    bottleneckCounts[r.bottleneckDiagnosis] = (bottleneckCounts[r.bottleneckDiagnosis] || 0) + 1;
  });

  const dominantBottleneck =
    Object.entries(bottleneckCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ??
    'System nominal across all closed-loop thresholds.';

  const survivalProbabilityPct = Number(((survivedCount / runs) * 100).toFixed(1));
  const meanFeasibilityScore = Number(avgFeasibilityScore.toFixed(1));

  let readinessGrade: FeasibilityReport['readinessGrade'] = 'CRITICAL_FAILURE';
  if (runs === 1) {
    readinessGrade = batchReports[0].readinessGrade;
  } else if (meanFeasibilityScore >= 85 && survivalProbabilityPct >= 90) {
    readinessGrade = 'FLIGHT_READY';
  } else if (meanFeasibilityScore >= 70 && survivalProbabilityPct >= 75) {
    readinessGrade = 'PROTOTYPE_VIABLE';
  } else if (meanFeasibilityScore >= 50) {
    readinessGrade = 'MARGINAL';
  }

  return res.json({
    config: resolvedConfig,
    summary: {
      totalRuns: runs,
      missionDurationSeconds: safeDuration,
      chaosProbability: safeChaos,
      missionSurvivalProbabilityPct: survivalProbabilityPct,
      meanFeasibilityScore,
      readinessGrade,
      dominantBottleneck,
    },
    sampleRunReport: batchReports[0],
    sampleTelemetry,
  });
});

interface CompareRequest {
  configA?: Partial<SuitHardwareConfig>;
  configB?: Partial<SuitHardwareConfig>;
  durationSeconds?: number;
  runsPerConfig?: number;
  chaosProbability?: number;
  seed?: number;
}

router.post('/api/simulate/compare', (req: Request, res: Response) => {
  const {
    configA,
    configB,
    durationSeconds = 14400,
    runsPerConfig = 50,
    chaosProbability = 0.015,
    seed,
  }: CompareRequest = req.body ?? {};

  const resolvedA = normalizeConfig(configA ?? SUIT_PRESETS.lightweightAgile);
  const resolvedB = normalizeConfig(configB ?? SUIT_PRESETS.heavyTank);
  const safeDuration = Math.min(86400, Math.max(60, Number(durationSeconds) || 14400));
  const safeRuns = Math.min(200, Math.max(1, Math.round(Number(runsPerConfig) || 50)));
  const safeChaos = Math.min(0.25, Math.max(0, Number(chaosProbability) ?? 0.015));

  const comparisonResult = compareSuitArchitectures(
    resolvedA,
    resolvedB,
    safeDuration,
    safeRuns,
    safeChaos,
    typeof seed === 'number' && Number.isFinite(seed) ? seed : undefined
  );

  return res.json({
    configA: resolvedA,
    configB: resolvedB,
    ...comparisonResult,
  });
});

export default router;
