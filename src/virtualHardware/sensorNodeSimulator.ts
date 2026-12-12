import { EventEmitter } from 'events';

export type LiveFaultCommand =
  | 'MICROMETEOROID_PUNCTURE'
  | 'SOLAR_FLARE'
  | 'SENSOR_SPIKE_GLITCH'
  | 'RECALIBRATE';

export interface VirtualSensorPacket {
  deviceId: string;
  timestampMs: number;
  sequenceNumber: number;
  rawSensors: {
    o2PartialPressureKpa: number;
    co2Ppm: number;
    skinTempC: number;
    mcpTensionNewtons: number;
    photobioreactorLux: number;
  };
  hardwareFlags: {
    sensorDriftWarning: boolean;
    packetLossDetected: boolean;
    actuatorLatencyMs: number;
    activeFaultBanner: string | null;
  };
}

export class VirtualBiosuitSensorNode extends EventEmitter {
  private intervalHandle: NodeJS.Timeout | null = null;
  private seq = 0;
  private o2DriftOffset = 0;

  private state = {
    o2Grams: 850,
    co2Kpa: 0.04,
    skinTempC: 34.0,
    suitIntegrity: 1.0,
    activeFaultBanner: null as string | null,
    injectSingleSpike: false,
  };

  constructor(
    private deviceId: string = 'BIOSUIT-PROTO-01',
    private sampleRateHz: number = 1
  ) {
    super();
  }

  private addNoise(value: number, stdDev: number): number {
    const u1 = Math.random() || 0.0001;
    const u2 = Math.random() || 0.0001;
    const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return value + z0 * stdDev;
  }

  public getSnapshotState() {
    return { ...this.state, o2DriftOffset: this.o2DriftOffset };
  }

  public triggerLiveFault(command: LiveFaultCommand) {
    switch (command) {
      case 'MICROMETEOROID_PUNCTURE':
        this.state.suitIntegrity = Math.max(0.45, this.state.suitIntegrity - 0.35);
        this.state.o2Grams = Math.max(200, this.state.o2Grams - 95);
        this.state.activeFaultBanner = 'PUNCTURE DETECTED: Nanogel cross-linking active';
        break;

      case 'SOLAR_FLARE':
        this.state.skinTempC = Math.min(39.5, this.state.skinTempC + 2.4);
        this.state.co2Kpa = Math.min(1.2, this.state.co2Kpa + 0.35);
        this.state.activeFaultBanner = 'SOLAR RADIATION SURGE: Thermal & scrubber overdrive';
        break;

      case 'SENSOR_SPIKE_GLITCH':
        this.state.injectSingleSpike = true;
        this.state.activeFaultBanner = 'HARDWARE NOISE SPIKE: Testing EMA spike guard';
        break;

      case 'RECALIBRATE':
        this.o2DriftOffset = 0;
        this.state.o2Grams = 850;
        this.state.co2Kpa = 0.04;
        this.state.skinTempC = 34.0;
        this.state.suitIntegrity = 1.0;
        this.state.activeFaultBanner = null;
        break;
    }
  }

  public startStream(initialState?: Partial<typeof this.state>) {
    if (initialState) {
      this.state = { ...this.state, ...initialState };
    }
    if (this.intervalHandle) return;

    this.intervalHandle = setInterval(() => {
      this.seq++;

      // Gradual autonomous AI self-healing between ticks
      if (this.state.suitIntegrity < 1.0) {
        this.state.suitIntegrity = Math.min(1.0, this.state.suitIntegrity + 0.025);
      }
      if (this.state.o2Grams < 850) {
        this.state.o2Grams = Math.min(850, this.state.o2Grams + 6.5);
      }
      if (this.state.skinTempC > 34.0) {
        this.state.skinTempC = Math.max(34.0, this.state.skinTempC - 0.15);
      }
      if (this.state.co2Kpa > 0.04) {
        this.state.co2Kpa = Math.max(0.04, this.state.co2Kpa - 0.025);
      }
      if (
        this.state.suitIntegrity >= 0.99 &&
        this.state.skinTempC <= 34.2 &&
        this.state.co2Kpa <= 0.06 &&
        !this.state.injectSingleSpike
      ) {
        this.state.activeFaultBanner = null;
      }

      // Simulate 2% wireless/serial packet drop
      if (Math.random() < 0.02) {
        return;
      }

      this.o2DriftOffset += (Math.random() - 0.49) * 0.01;

      let noisyO2Kpa = this.addNoise(
        21.3 * (this.state.o2Grams / 850) + this.o2DriftOffset,
        0.15
      );
      let noisyCo2Ppm = this.addNoise((this.state.co2Kpa / 101.325) * 1_000_000, 18);

      // Inject an artificial single-tick hardware glitch if requested
      if (this.state.injectSingleSpike) {
        noisyO2Kpa += 6.5;
        noisyCo2Ppm += 950;
        this.state.injectSingleSpike = false;
      }

      const packet: VirtualSensorPacket = {
        deviceId: this.deviceId,
        timestampMs: Date.now(),
        sequenceNumber: this.seq,
        rawSensors: {
          o2PartialPressureKpa: Number(noisyO2Kpa.toFixed(2)),
          co2Ppm: Math.round(noisyCo2Ppm),
          skinTempC: Number(this.addNoise(this.state.skinTempC, 0.08).toFixed(2)),
          mcpTensionNewtons: Number(this.addNoise(145 * this.state.suitIntegrity, 2.5).toFixed(1)),
          photobioreactorLux: Math.round(this.addNoise(12500, 150)),
        },
        hardwareFlags: {
          sensorDriftWarning: Math.abs(this.o2DriftOffset) > 0.4,
          packetLossDetected: false,
          actuatorLatencyMs: Math.round(12 + Math.random() * 25),
          activeFaultBanner: this.state.activeFaultBanner,
        },
      };

      this.emit('packet', packet);
    }, 1000 / this.sampleRateHz);
  }

  public stopStream() {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }
}
