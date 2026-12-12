export type FaultType =
  | 'MICROMETEOROID_PUNCTURE'
  | 'SOLAR_FLARE'
  | 'MEMBRANE_FOULING'
  | 'BATTERY_CELL_DROP';

export interface FaultEvent {
  type: FaultType;
  severity: number; // 0.1 (minor) to 1.0 (catastrophic)
  timestampSeconds: number;
  description: string;
}

export interface InjectableSuitState {
  o2Grams: number;
  co2Kpa: number;
  potableWaterGrams: number;
  wasteWaterGrams: number;
  skinTempC: number;
  batteryWh: number;
  bioEfficiency: number;
  memEfficiency: number;
  suitIntegrity: number;
}

export const FAULT_LABELS: Record<FaultType, string> = {
  MICROMETEOROID_PUNCTURE: 'Micrometeoroid Puncture',
  SOLAR_FLARE: 'Solar Particle Event',
  MEMBRANE_FOULING: 'Nanofiltration Fouling',
  BATTERY_CELL_DROP: 'Battery Bus Drop',
};

export function injectFault<T extends InjectableSuitState>(
  state: T,
  faultType: FaultType,
  severity: number,
  elapsedSeconds: number
): { nextState: T; event: FaultEvent } {
  const clampedSeverity = Math.min(1.0, Math.max(0.1, severity));
  const nextState: T = { ...state };
  let description = '';

  switch (faultType) {
    case 'MICROMETEOROID_PUNCTURE': {
      const integrityLoss = 0.25 * clampedSeverity;
      nextState.suitIntegrity = Math.max(0.1, nextState.suitIntegrity - integrityLoss);
      nextState.o2Grams = Math.max(0, nextState.o2Grams - 40 * clampedSeverity);
      description = `High-velocity impact detected. Suit integrity dropped by ${(
        integrityLoss * 100
      ).toFixed(1)}% and ${(40 * clampedSeverity).toFixed(0)}g O₂ vented.`;
      break;
    }
    case 'SOLAR_FLARE': {
      nextState.skinTempC = Number((nextState.skinTempC + 1.5 * clampedSeverity).toFixed(3));
      nextState.bioEfficiency = Math.max(0.2, nextState.bioEfficiency - 0.3 * clampedSeverity);
      description = `Solar radiation surge (+${(1.5 * clampedSeverity).toFixed(
        1
      )}°C thermal load). Photobioreactor efficiency degraded.`;
      break;
    }
    case 'MEMBRANE_FOULING': {
      nextState.memEfficiency = Math.max(0.3, nextState.memEfficiency - 0.35 * clampedSeverity);
      description = `Nanofiltration resistance rising (-${(
        0.35 *
        clampedSeverity *
        100
      ).toFixed(0)}% efficiency). Potable water recovery degraded.`;
      break;
    }
    case 'BATTERY_CELL_DROP': {
      const lossWh = 150 * clampedSeverity;
      nextState.batteryWh = Math.max(0, nextState.batteryWh - lossWh);
      description = `Power bus fault. Reserve battery capacity reduced by ${lossWh.toFixed(0)} Wh.`;
      break;
    }
  }

  return {
    nextState,
    event: {
      type: faultType,
      severity: Number(clampedSeverity.toFixed(2)),
      timestampSeconds: elapsedSeconds,
      description,
    },
  };
}
