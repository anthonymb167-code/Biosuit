import type { FaultEvent } from './chaosInjector';

export type AlertLevel = 'NOMINAL' | 'PREDICTIVE_ADJUST' | 'DEGRADED' | 'CRITICAL';

export type MembraneGrade = 'STANDARD' | 'GRAPHENE_OXIDE';

export interface SuitHardwareConfig {
  configName: string;
  bioreactorVolumeLiters: number;
  batteryCapacityWh: number;
  nanogelHealRatePerSec: number;
  membraneGrade: MembraneGrade;
  baseSuitMassKg: number;
}

export interface SuitState {
  o2Grams: number;
  co2Kpa: number;
  potableWaterGrams: number;
  wasteWaterGrams: number;
  skinTempC: number;
  batteryWh: number;
  bioEfficiency: number;
  memEfficiency: number;
  suitIntegrity: number;
  alertLevel: AlertLevel;
}

export interface TelemetryFrame {
  tick: number;
  elapsedSeconds: number;
  activityLevel: number;
  vitals: {
    o2Grams: number;
    co2Kpa: number;
    skinTempC: number;
    suitIntegrityPct: number;
  };
  resources: {
    potableWaterGrams: number;
    wasteWaterGrams: number;
    batteryWh: number;
  };
  loopEfficiency: {
    netO2BalanceGramsPerMin: number;
    bioEfficiencyPct: number;
    memEfficiencyPct: number;
  };
  aiStatus: {
    alertLevel: AlertLevel;
    activeCountermeasures: string[];
  };
  activeFaults: FaultEvent[];
}

export const SUIT_PRESETS: Record<string, SuitHardwareConfig> = {
  lightweightAgile: {
    configName: 'Lightweight Agile (Config A)',
    bioreactorVolumeLiters: 2.5,
    batteryCapacityWh: 900,
    nanogelHealRatePerSec: 0.008,
    membraneGrade: 'GRAPHENE_OXIDE',
    baseSuitMassKg: 35.0,
  },
  heavyTank: {
    configName: 'Heavy Tank (Config B)',
    bioreactorVolumeLiters: 5.0,
    batteryCapacityWh: 1800,
    nanogelHealRatePerSec: 0.002,
    membraneGrade: 'STANDARD',
    baseSuitMassKg: 38.0,
  },
  lunarBalanced: {
    configName: 'Lunar EVA Baseline',
    bioreactorVolumeLiters: 3.5,
    batteryCapacityWh: 1200,
    nanogelHealRatePerSec: 0.005,
    membraneGrade: 'GRAPHENE_OXIDE',
    baseSuitMassKg: 36.5,
  },
};

export function calculateTotalSuitMassKg(config: SuitHardwareConfig): number {
  return Number(
    (
      config.baseSuitMassKg +
      config.bioreactorVolumeLiters * 1.2 +
      (config.batteryCapacityWh / 100) * 0.6
    ).toFixed(1)
  );
}

export function calculateMassExertionMultiplier(config: SuitHardwareConfig): number {
  const totalMassKg =
    config.baseSuitMassKg +
    config.bioreactorVolumeLiters * 1.2 +
    (config.batteryCapacityWh / 100) * 0.6;
  return 1.0 + Math.max(0, (totalMassKg - 45) * 0.008);
}

export function createInitialSuitState(config: SuitHardwareConfig = SUIT_PRESETS.lightweightAgile): SuitState {
  return {
    o2Grams: 750 + config.bioreactorVolumeLiters * 40,
    co2Kpa: 0.04,
    potableWaterGrams: 1800,
    wasteWaterGrams: 120,
    skinTempC: 34.0,
    batteryWh: config.batteryCapacityWh,
    bioEfficiency: config.membraneGrade === 'GRAPHENE_OXIDE' ? 0.96 : 0.91,
    memEfficiency: config.membraneGrade === 'GRAPHENE_OXIDE' ? 0.96 : 0.89,
    suitIntegrity: 1.0,
    alertLevel: 'NOMINAL',
  };
}

/**
 * Generates realistic EVA workload profile across mission duration [1.0, 4.0]:
 * - Airlock egress & ingress warmups (~1.5)
 * - Sustained surface translation (~2.0 - 2.3)
 * - Two high-exertion peak EVA windows (> 2.8 - 3.6) that test Tier 1 predictive MPC
 */
export function getActivityLevelAtTime(elapsedSeconds: number, totalDurationSeconds: number): number {
  const progress = totalDurationSeconds > 0 ? elapsedSeconds / totalDurationSeconds : 0;
  if (progress < 0.08 || progress > 0.92) {
    return 1.35;
  }
  if (progress >= 0.22 && progress <= 0.36) {
    return 3.15 + Math.sin((progress - 0.22) * Math.PI * 7) * 0.35;
  }
  if (progress >= 0.58 && progress <= 0.72) {
    return 3.35 + Math.cos((progress - 0.58) * Math.PI * 6) * 0.3;
  }
  return 1.85 + Math.sin(progress * Math.PI * 8) * 0.25;
}

export interface StepResult {
  nextState: SuitState;
  activeCountermeasures: string[];
  netO2BalanceGramsPerMin: number;
}

export function stepSimulationDetailed(
  state: SuitState,
  activityLevel: number,
  dtSeconds: number,
  config: SuitHardwareConfig = SUIT_PRESETS.lightweightAgile,
  massExertionMultiplier?: number
): StepResult {
  const next: SuitState = { ...state };
  const exertionFactor = massExertionMultiplier ?? calculateMassExertionMultiplier(config);
  const effectiveActivity = activityLevel * exertionFactor;

  // 1. Human Metabolic Rates (per second)
  const o2Consumed = 0.0085 * effectiveActivity * dtSeconds;
  const co2Produced = 0.0102 * effectiveActivity * dtSeconds;
  const heatWatts = 100 * effectiveActivity;
  const sweatGrams =
    (0.015 * effectiveActivity + Math.max(0, 0.05 * (next.skinTempC - 35.0))) * dtSeconds;

  // 2. AI Predictive & Fault Recovery Controller (Tiered MPC)
  let coolingWatts = 100 * activityLevel;
  let scrubberPowerMultiplier = 1.0;
  const activeCountermeasures: string[] = [];

  const healRate = config.nanogelHealRatePerSec;
  const maxMemRecovery = config.membraneGrade === 'GRAPHENE_OXIDE' ? 0.98 : 0.93;
  const memBackflushRate = config.membraneGrade === 'GRAPHENE_OXIDE' ? 0.0014 : 0.0009;

  const hasPower = next.batteryWh > 0.5;

  if (next.suitIntegrity < 0.9 || next.co2Kpa > 0.8) {
    next.alertLevel = 'CRITICAL';
    if (hasPower) {
      scrubberPowerMultiplier = 1.8;
      coolingWatts *= 1.25;
      activeCountermeasures.push('EMERGENCY_O2_OVERDRIVE');
    }
    if (next.suitIntegrity < 1.0) {
      next.suitIntegrity = Math.min(1.0, next.suitIntegrity + healRate * dtSeconds);
      activeCountermeasures.push('NANOGEL_CROSSLINK_SEAL');
    }
    if (next.co2Kpa > 0.8) {
      activeCountermeasures.push('AIRLOCK_RETURN_GUIDANCE');
    }
  } else if (next.bioEfficiency < 0.75 || next.memEfficiency < 0.75) {
    next.alertLevel = 'DEGRADED';
    if (hasPower) {
      scrubberPowerMultiplier = 1.4;
      activeCountermeasures.push('SOLID_AMINE_BACKUP');
    }
    if (next.memEfficiency < maxMemRecovery) {
      next.memEfficiency = Math.min(maxMemRecovery, next.memEfficiency + memBackflushRate * dtSeconds);
      activeCountermeasures.push('NANOFILTRATION_BACKFLUSH');
    }
    if (next.bioEfficiency < 0.92) {
      next.bioEfficiency = Math.min(0.95, next.bioEfficiency + 0.00045 * dtSeconds);
    }
  } else if (activityLevel > 2.5) {
    next.alertLevel = 'PREDICTIVE_ADJUST';
    if (hasPower) {
      coolingWatts *= 1.15;
      scrubberPowerMultiplier = 1.25;
      activeCountermeasures.push('BIOREACTOR_LED_BOOST', 'COOLING_FLOW_BOOST', 'MCP_TENSION_PRELOAD');
    }
  } else {
    next.alertLevel = 'NOMINAL';
    // Gentle passive biological/membrane stabilization during nominal cruise
    if (next.bioEfficiency < 0.94) {
      next.bioEfficiency = Math.min(0.94, next.bioEfficiency + 0.0002 * dtSeconds);
    }
    if (next.memEfficiency < maxMemRecovery) {
      next.memEfficiency = Math.min(maxMemRecovery, next.memEfficiency + memBackflushRate * 0.5 * dtSeconds);
    }
  }

  // 3. Mass & Energy Transfers
  const bioreactorCapacityFactor = Math.min(1.35, Math.max(0.75, 0.8 + config.bioreactorVolumeLiters * 0.1));
  const powerScale = hasPower ? 1.0 : 0.15;

  const co2Scrubbed = Math.min(
    co2Produced * 1.1 * next.bioEfficiency * scrubberPowerMultiplier * bioreactorCapacityFactor * powerScale,
    co2Produced * 1.5
  );
  const o2Regenerated = co2Scrubbed * 0.727;

  // Breach oxygen venting if suit integrity < 0.95
  const integrityLeakGrams = next.suitIntegrity < 0.95 ? (1.0 - next.suitIntegrity) * 0.08 * dtSeconds : 0;

  next.o2Grams = Math.max(0, next.o2Grams - o2Consumed - integrityLeakGrams + o2Regenerated);
  next.co2Kpa = Math.max(0.04, next.co2Kpa + (co2Produced - co2Scrubbed) * 0.05);

  next.wasteWaterGrams += sweatGrams;
  const waterRecovered = Math.min(next.wasteWaterGrams, 0.05 * dtSeconds) * next.memEfficiency * powerScale;
  next.wasteWaterGrams = Math.max(0, next.wasteWaterGrams - waterRecovered);
  next.potableWaterGrams = Math.max(0, next.potableWaterGrams + waterRecovered - sweatGrams * 0.8);

  // Thermal balance (human thermal mass ~ 250,000 J/°C + radiative cooling equilibrium)
  const effectiveCoolingWatts = hasPower ? coolingWatts : coolingWatts * 0.25;
  const radiativeDriftWatts = (next.skinTempC - 34.0) * 18;
  const netHeatJoules = (heatWatts - effectiveCoolingWatts - radiativeDriftWatts) * dtSeconds;
  next.skinTempC = Number((next.skinTempC + netHeatJoules / 250000).toFixed(3));

  // Power draw (Wh)
  const powerWatts = 45 * scrubberPowerMultiplier + coolingWatts * 0.2;
  next.batteryWh = Math.max(0, next.batteryWh - (powerWatts * dtSeconds) / 3600);

  const netO2PerSec = (o2Regenerated - o2Consumed - integrityLeakGrams) / Math.max(1, dtSeconds);
  const netO2BalanceGramsPerMin = Number((netO2PerSec * 60).toFixed(3));

  return {
    nextState: next,
    activeCountermeasures,
    netO2BalanceGramsPerMin,
  };
}

export function stepSimulation(
  state: SuitState,
  activityLevel: number,
  dtSeconds: number,
  config: SuitHardwareConfig = SUIT_PRESETS.lightweightAgile,
  massExertionMultiplier?: number
): SuitState {
  return stepSimulationDetailed(state, activityLevel, dtSeconds, config, massExertionMultiplier).nextState;
}
