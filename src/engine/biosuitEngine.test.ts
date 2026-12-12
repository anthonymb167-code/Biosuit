import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMassExertionMultiplier,
  createInitialSuitState,
  stepSimulationDetailed,
  SUIT_PRESETS,
} from './biosuitPhysics';
import { injectFault } from './chaosInjector';
import {
  compareSuitArchitectures,
  createSeededRng,
  downsampleTelemetry,
  evaluateFeasibility,
  runMissionSimulation,
} from './feasibilityScorer';
import { BiosuitSensorFilter } from './sensorFilter';

test('mass exertion multiplier penalizes heavy suits above 45 kg baseline', () => {
  const lightMult = calculateMassExertionMultiplier(SUIT_PRESETS.lightweightAgile);
  const heavyMult = calculateMassExertionMultiplier(SUIT_PRESETS.heavyTank);
  assert.equal(lightMult, 1.0);
  assert.ok(heavyMult > 1.07 && heavyMult < 1.09);
});

test('AI controller enters PREDICTIVE_ADJUST on high exertion and CRITICAL with nanogel heal on puncture', () => {
  const initial = createInitialSuitState(SUIT_PRESETS.lightweightAgile);

  // High activity spike -> Tier 1 predictive adjustment
  const highActivity = stepSimulationDetailed(initial, 3.2, 10, SUIT_PRESETS.lightweightAgile);
  assert.equal(highActivity.nextState.alertLevel, 'PREDICTIVE_ADJUST');
  assert.ok(highActivity.activeCountermeasures.includes('BIOREACTOR_LED_BOOST'));

  // Inject puncture -> Tier 3 CRITICAL & nanogel healing increases integrity
  const punctured = injectFault(initial, 'MICROMETEOROID_PUNCTURE', 0.8, 120);
  assert.ok(punctured.nextState.suitIntegrity < 0.9);
  const afterHeal = stepSimulationDetailed(
    punctured.nextState,
    1.5,
    10,
    SUIT_PRESETS.lightweightAgile
  );
  assert.equal(afterHeal.nextState.alertLevel, 'CRITICAL');
  assert.ok(afterHeal.nextState.suitIntegrity > punctured.nextState.suitIntegrity);
  assert.ok(afterHeal.activeCountermeasures.includes('NANOGEL_CROSSLINK_SEAL'));
});

test('injectFault applies all four chaos modes accurately', () => {
  const base = createInitialSuitState(SUIT_PRESETS.lightweightAgile);

  const solar = injectFault(base, 'SOLAR_FLARE', 1.0, 300);
  assert.ok(solar.nextState.skinTempC > base.skinTempC);
  assert.ok(solar.nextState.bioEfficiency < base.bioEfficiency);

  const fouling = injectFault(base, 'MEMBRANE_FOULING', 1.0, 600);
  assert.ok(fouling.nextState.memEfficiency < base.memEfficiency);

  const battery = injectFault(base, 'BATTERY_CELL_DROP', 1.0, 900);
  assert.equal(battery.nextState.batteryWh, base.batteryWh - 150);
});

test('runMissionSimulation and evaluateFeasibility produce valid report and downsampled frames', () => {
  const rng = createSeededRng(42);
  const telemetry = runMissionSimulation(3600, 10, 0.01, SUIT_PRESETS.lightweightAgile, rng);
  assert.equal(telemetry.length, 360);

  const report = evaluateFeasibility(telemetry, 3600);
  assert.ok(report.overallScore >= 0 && report.overallScore <= 100);
  assert.equal(report.survivalRatePct, 100);
  assert.ok(['FLIGHT_READY', 'PROTOTYPE_VIABLE', 'MARGINAL', 'CRITICAL_FAILURE'].includes(report.readinessGrade));

  const compact = downsampleTelemetry(telemetry, 100);
  assert.ok(compact.length <= 100);
  assert.equal(compact[0].tick, telemetry[0].tick);
  assert.equal(compact[compact.length - 1].tick, telemetry[telemetry.length - 1].tick);
});

test('compareSuitArchitectures ranks two competing configs deterministically', () => {
  const comparison = compareSuitArchitectures(
    SUIT_PRESETS.lightweightAgile,
    SUIT_PRESETS.heavyTank,
    3600,
    8,
    0.015,
    1337
  );
  assert.equal(comparison.comparison.length, 2);
  assert.equal(comparison.comparison[0].totalMassKg, 43.4);
  assert.equal(comparison.comparison[1].totalMassKg, 54.8);
  assert.ok(comparison.comparison[0].sampleTelemetry.length > 0);
  assert.ok(comparison.comparison[1].sampleTelemetry.length > 0);
});

test('BiosuitSensorFilter rejects single-tick spikes and counts dropped packets', () => {
  const filter = new BiosuitSensorFilter(0.25);

  const p1 = filter.processPacket({
    deviceId: 'BIOSUIT-PROTO-01',
    timestampMs: 1000,
    sequenceNumber: 1,
    rawSensors: {
      o2PartialPressureKpa: 21.3,
      co2Ppm: 400,
      skinTempC: 34.0,
      mcpTensionNewtons: 145,
      photobioreactorLux: 12500,
    },
    hardwareFlags: {
      sensorDriftWarning: false,
      packetLossDetected: false,
      actuatorLatencyMs: 15,
      activeFaultBanner: null,
    },
  });
  assert.equal(p1.filtered.o2PartialPressureKpa, 21.3);
  assert.equal(p1.diagnostics.outliersRejectedCount, 0);

  // Skip seq 2 -> droppedPacketsCount should become 1; spike O2 by +6.5 -> rejected
  const p3 = filter.processPacket({
    deviceId: 'BIOSUIT-PROTO-01',
    timestampMs: 3000,
    sequenceNumber: 3,
    rawSensors: {
      o2PartialPressureKpa: 27.8,
      co2Ppm: 1350,
      skinTempC: 34.05,
      mcpTensionNewtons: 145.5,
      photobioreactorLux: 12500,
    },
    hardwareFlags: {
      sensorDriftWarning: false,
      packetLossDetected: false,
      actuatorLatencyMs: 15,
      activeFaultBanner: null,
    },
  });

  assert.equal(p3.diagnostics.droppedPacketsCount, 1);
  assert.equal(p3.diagnostics.outliersRejectedCount, 2);
  assert.equal(p3.filtered.o2PartialPressureKpa, 21.3);
  assert.equal(p3.filtered.co2Ppm, 400);
});
