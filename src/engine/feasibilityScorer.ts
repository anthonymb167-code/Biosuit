import {
  calculateMassExertionMultiplier,
  calculateTotalSuitMassKg,
  createInitialSuitState,
  getActivityLevelAtTime,
  stepSimulationDetailed,
  SUIT_PRESETS,
  type SuitHardwareConfig,
  type TelemetryFrame,
} from './biosuitPhysics';
import { injectFault, type FaultEvent, type FaultType } from './chaosInjector';

export type ReadinessGrade =
  | 'FLIGHT_READY'
  | 'PROTOTYPE_VIABLE'
  | 'MARGINAL'
  | 'CRITICAL_FAILURE';

export interface FeasibilityReport {
  overallScore: number;
  readinessGrade: ReadinessGrade;
  survivalRatePct: number;
  metrics: {
    minO2Grams: number;
    maxCo2Kpa: number;
    peakSkinTempC: number;
    netLoopClosurePct: number;
    faultsSurvived: number;
    avgRecoveryTicks: number;
  };
  bottleneckDiagnosis: string;
}

export interface ComparisonConfigResult {
  configName: string;
  totalMassKg: number;
  survivalProbabilityPct: number;
  meanFeasibilityScore: number;
  dominantBottleneck: string;
  readinessGrade: ReadinessGrade;
  sampleReport: FeasibilityReport;
  sampleTelemetry: TelemetryFrame[];
}

export interface ABComparisonResult {
  winner: string;
  comparison: [ComparisonConfigResult, ComparisonConfigResult];
  deltas: {
    massDeltaKg: number;
    survivalDeltaPct: number;
    scoreDeltaPts: number;
  };
}

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

export function evaluateFeasibility(
  telemetry: TelemetryFrame[],
  targetDurationSeconds: number
): FeasibilityReport {
  if (telemetry.length === 0) {
    return {
      overallScore: 0,
      readinessGrade: 'CRITICAL_FAILURE',
      survivalRatePct: 0,
      metrics: {
        minO2Grams: 0,
        maxCo2Kpa: 0,
        peakSkinTempC: 0,
        netLoopClosurePct: 0,
        faultsSurvived: 0,
        avgRecoveryTicks: 0,
      },
      bottleneckDiagnosis: 'No telemetry frames recorded.',
    };
  }

  const lastFrame = telemetry[telemetry.length - 1];
  const actualDuration = lastFrame.elapsedSeconds;
  const survivalRatePct = Math.min(100, (actualDuration / Math.max(1, targetDurationSeconds)) * 100);
  const survivedFullMission = survivalRatePct >= 99.0;

  let minO2 = Infinity;
  let maxCo2 = 0;
  let peakTemp = 0;
  let totalFaults = 0;
  let positiveBalanceTicks = 0;

  for (const frame of telemetry) {
    if (frame.vitals.o2Grams < minO2) minO2 = frame.vitals.o2Grams;
    if (frame.vitals.co2Kpa > maxCo2) maxCo2 = frame.vitals.co2Kpa;
    if (frame.vitals.skinTempC > peakTemp) peakTemp = frame.vitals.skinTempC;
    if (frame.loopEfficiency.netO2BalanceGramsPerMin >= -0.35) {
      positiveBalanceTicks++;
    }
    totalFaults += frame.activeFaults.length;
  }

  // 1. Survival Score (40 pts max)
  const survivalScore = survivedFullMission ? 40 : (survivalRatePct / 100) * 25;

  // 2. Safety Margin Score (25 pts max)
  const o2MarginScore = Math.min(10, (minO2 / 400) * 10);
  const co2MarginScore = maxCo2 < 0.5 ? 10 : Math.max(0, 10 - (maxCo2 - 0.5) * 10);
  const thermalMarginScore = peakTemp <= 36.5 ? 5 : Math.max(0, 5 - (peakTemp - 36.5));
  const marginScore = o2MarginScore + co2MarginScore + thermalMarginScore;

  // 3. Closed-Loop Autonomy Score (20 pts max)
  const netLoopClosurePct = (positiveBalanceTicks / telemetry.length) * 100;
  const autonomyScore = (netLoopClosurePct / 100) * 20;

  // 4. Fault Resilience Score (15 pts max)
  const resilienceScore = survivedFullMission ? Math.min(15, 7.5 + totalFaults * 1.5) : 0;

  const overallScore = Math.min(
    100,
    Math.max(0, Math.round(survivalScore + marginScore + autonomyScore + resilienceScore))
  );

  // Determine Readiness Grade
  let readinessGrade: ReadinessGrade = 'CRITICAL_FAILURE';
  if (overallScore >= 85 && survivedFullMission) readinessGrade = 'FLIGHT_READY';
  else if (overallScore >= 70 && survivedFullMission) readinessGrade = 'PROTOTYPE_VIABLE';
  else if (overallScore >= 50) readinessGrade = 'MARGINAL';

  // Identify Primary Bottleneck
  let bottleneckDiagnosis = 'System nominal across all closed-loop thresholds.';
  if (!survivedFullMission) {
    bottleneckDiagnosis = 'Primary Bottleneck: Mission terminated early due to life-support breach.';
  } else if (minO2 < 200) {
    bottleneckDiagnosis = 'Primary Bottleneck: Oxygen regeneration lag during high-exertion spikes.';
  } else if (maxCo2 > 0.8) {
    bottleneckDiagnosis = 'Primary Bottleneck: CO₂ scrubber saturation under fault load.';
  } else if (peakTemp > 37.5) {
    bottleneckDiagnosis = 'Primary Bottleneck: Thermal rejection capacity exceeded.';
  } else if (lastFrame.resources.batteryWh < 150) {
    bottleneckDiagnosis = 'Primary Bottleneck: Energy storage depletion from overdrive cycles.';
  }

  return {
    overallScore,
    readinessGrade,
    survivalRatePct: Number(survivalRatePct.toFixed(1)),
    metrics: {
      minO2Grams: Number(minO2.toFixed(1)),
      maxCo2Kpa: Number(maxCo2.toFixed(3)),
      peakSkinTempC: Number(peakTemp.toFixed(2)),
      netLoopClosurePct: Number(netLoopClosurePct.toFixed(1)),
      faultsSurvived: survivedFullMission ? totalFaults : Math.max(0, totalFaults - 1),
      avgRecoveryTicks: totalFaults > 0 ? Math.max(1, Math.round(telemetry.length / (totalFaults * 4))) : 0,
    },
    bottleneckDiagnosis,
  };
}

const FAULT_TYPES: FaultType[] = [
  'MICROMETEOROID_PUNCTURE',
  'SOLAR_FLARE',
  'MEMBRANE_FOULING',
  'BATTERY_CELL_DROP',
];

export function runMissionSimulation(
  durationSeconds: number = 14400,
  dtSeconds: number = 10,
  chaosProbability: number = 0.015,
  config: SuitHardwareConfig = SUIT_PRESETS.lightweightAgile,
  rng: () => number = Math.random
): TelemetryFrame[] {
  const safeDt = Math.max(1, Math.min(60, dtSeconds));
  const safeDuration = Math.max(60, Math.min(86400, durationSeconds));
  const totalTicks = Math.floor(safeDuration / safeDt);
  const massExertion = calculateMassExertionMultiplier(config);

  let state = createInitialSuitState(config);
  const frames: TelemetryFrame[] = [];

  for (let tick = 1; tick <= totalTicks; tick++) {
    const elapsedSeconds = tick * safeDt;
    const activityLevel = getActivityLevelAtTime(elapsedSeconds, safeDuration);
    const activeFaults: FaultEvent[] = [];

    // Chaos fault injection (scale normalized to 10s reference tick)
    const tickChaosProb = Math.min(0.25, chaosProbability * (safeDt / 10));
    if (rng() < tickChaosProb) {
      const faultType = FAULT_TYPES[Math.floor(rng() * FAULT_TYPES.length)];
      const severity = Number((0.25 + rng() * 0.7).toFixed(2));
      const injected = injectFault(state, faultType, severity, elapsedSeconds);
      state = injected.nextState;
      activeFaults.push(injected.event);
    }

    const stepResult = stepSimulationDetailed(state, activityLevel, safeDt, config, massExertion);
    state = stepResult.nextState;

    frames.push({
      tick,
      elapsedSeconds,
      activityLevel: Number(activityLevel.toFixed(2)),
      vitals: {
        o2Grams: Number(state.o2Grams.toFixed(1)),
        co2Kpa: Number(state.co2Kpa.toFixed(3)),
        skinTempC: Number(state.skinTempC.toFixed(2)),
        suitIntegrityPct: Number((state.suitIntegrity * 100).toFixed(1)),
      },
      resources: {
        potableWaterGrams: Number(state.potableWaterGrams.toFixed(1)),
        wasteWaterGrams: Number(state.wasteWaterGrams.toFixed(1)),
        batteryWh: Number(state.batteryWh.toFixed(1)),
      },
      loopEfficiency: {
        netO2BalanceGramsPerMin: stepResult.netO2BalanceGramsPerMin,
        bioEfficiencyPct: Number((state.bioEfficiency * 100).toFixed(1)),
        memEfficiencyPct: Number((state.memEfficiency * 100).toFixed(1)),
      },
      aiStatus: {
        alertLevel: state.alertLevel,
        activeCountermeasures: stepResult.activeCountermeasures,
      },
      activeFaults,
    });

    // Fatal life-support termination check
    if (state.o2Grams <= 0 || state.co2Kpa >= 2.0 || state.skinTempC >= 41.5) {
      break;
    }
  }

  return frames;
}

/**
 * Downsamples telemetry frames to at most `maxPoints` while preserving
 * the first frame, last frame, and every frame containing an active fault event.
 */
export function downsampleTelemetry(frames: TelemetryFrame[], maxPoints: number = 120): TelemetryFrame[] {
  if (frames.length <= maxPoints) return frames;

  const selectedIndices = new Set<number>();
  selectedIndices.add(0);
  selectedIndices.add(frames.length - 1);

  frames.forEach((frame, idx) => {
    if (frame.activeFaults.length > 0 && selectedIndices.size < maxPoints - 10) {
      selectedIndices.add(idx);
    }
  });

  const step = (frames.length - 1) / Math.max(1, maxPoints - 1);
  for (let i = 0; i < maxPoints && selectedIndices.size < maxPoints; i++) {
    const idx = Math.min(frames.length - 1, Math.round(i * step));
    selectedIndices.add(idx);
  }

  return Array.from(selectedIndices)
    .sort((a, b) => a - b)
    .map((idx) => frames[idx]);
}

export function compareSuitArchitectures(
  configA: SuitHardwareConfig,
  configB: SuitHardwareConfig,
  durationSeconds: number = 14400,
  runsPerConfig: number = 50,
  chaosProbability: number = 0.015,
  baseSeed?: number
): ABComparisonResult {
  const safeRuns = Math.min(200, Math.max(1, runsPerConfig));

  const evaluateConfig = (cfg: SuitHardwareConfig, offsetSeed: number): ComparisonConfigResult => {
    const reports: FeasibilityReport[] = [];
    let sampleTelemetry: TelemetryFrame[] = [];

    for (let i = 0; i < safeRuns; i++) {
      const rng = baseSeed !== undefined ? createSeededRng(baseSeed + offsetSeed + i * 7919) : Math.random;
      const telemetry = runMissionSimulation(durationSeconds, 10, chaosProbability, cfg, rng);
      const report = evaluateFeasibility(telemetry, durationSeconds);
      reports.push(report);
      if (i === 0) {
        sampleTelemetry = downsampleTelemetry(telemetry, 120);
      }
    }

    const survivalRate =
      (reports.filter((r) => r.survivalRatePct >= 99.0).length / safeRuns) * 100;
    const avgScore = reports.reduce((sum, r) => sum + r.overallScore, 0) / safeRuns;

    const bottleneckCounts: Record<string, number> = {};
    reports.forEach((r) => {
      bottleneckCounts[r.bottleneckDiagnosis] = (bottleneckCounts[r.bottleneckDiagnosis] || 0) + 1;
    });
    const dominantBottleneck =
      Object.entries(bottleneckCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ??
      'System nominal across all closed-loop thresholds.';

    const roundedScore = Number(avgScore.toFixed(1));
    let readinessGrade: ReadinessGrade = 'CRITICAL_FAILURE';
    if (roundedScore >= 85 && survivalRate >= 90) readinessGrade = 'FLIGHT_READY';
    else if (roundedScore >= 70 && survivalRate >= 75) readinessGrade = 'PROTOTYPE_VIABLE';
    else if (roundedScore >= 50) readinessGrade = 'MARGINAL';

    return {
      configName: cfg.configName,
      totalMassKg: calculateTotalSuitMassKg(cfg),
      survivalProbabilityPct: Number(survivalRate.toFixed(1)),
      meanFeasibilityScore: roundedScore,
      dominantBottleneck,
      readinessGrade,
      sampleReport: reports[0],
      sampleTelemetry,
    };
  };

  const resultA = evaluateConfig(configA, 101);
  const resultB = evaluateConfig(configB, 5003);

  const winner =
    resultA.meanFeasibilityScore >= resultB.meanFeasibilityScore
      ? resultA.configName
      : resultB.configName;

  return {
    winner,
    comparison: [resultA, resultB],
    deltas: {
      massDeltaKg: Number((resultA.totalMassKg - resultB.totalMassKg).toFixed(1)),
      survivalDeltaPct: Number(
        (resultA.survivalProbabilityPct - resultB.survivalProbabilityPct).toFixed(1)
      ),
      scoreDeltaPts: Number(
        (resultA.meanFeasibilityScore - resultB.meanFeasibilityScore).toFixed(1)
      ),
    },
  };
}
