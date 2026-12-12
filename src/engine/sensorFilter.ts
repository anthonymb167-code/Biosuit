import type { VirtualSensorPacket } from '../virtualHardware/sensorNodeSimulator';

export interface FilteredSensorState {
  sequenceNumber: number;
  timestampMs: number;
  filtered: {
    o2PartialPressureKpa: number;
    co2Ppm: number;
    skinTempC: number;
    mcpTensionNewtons: number;
  };
  diagnostics: {
    droppedPacketsCount: number;
    outliersRejectedCount: number;
    driftAlert: boolean;
    signalConfidencePct: number;
  };
}

export class BiosuitSensorFilter {
  private alpha: number;
  private lastSeq = 0;
  private droppedPackets = 0;
  private outliersRejected = 0;

  private emaO2: number | null = null;
  private emaCo2: number | null = null;
  private emaTemp: number | null = null;
  private emaTension: number | null = null;

  constructor(alpha: number = 0.25) {
    this.alpha = alpha;
  }

  private smoothWithSpikeGuard(
    rawVal: number,
    prevEma: number | null,
    maxStepDelta: number
  ): { value: number; wasOutlier: boolean } {
    if (prevEma === null) {
      return { value: rawVal, wasOutlier: false };
    }

    const delta = Math.abs(rawVal - prevEma);
    if (delta > maxStepDelta) {
      this.outliersRejected++;
      return { value: prevEma, wasOutlier: true };
    }

    const smoothed = this.alpha * rawVal + (1 - this.alpha) * prevEma;
    return { value: smoothed, wasOutlier: false };
  }

  public processPacket(packet: VirtualSensorPacket): FilteredSensorState {
    if (this.lastSeq > 0 && packet.sequenceNumber > this.lastSeq + 1) {
      this.droppedPackets += packet.sequenceNumber - this.lastSeq - 1;
    }
    this.lastSeq = packet.sequenceNumber;

    const o2Res = this.smoothWithSpikeGuard(
      packet.rawSensors.o2PartialPressureKpa,
      this.emaO2,
      1.8
    );
    const co2Res = this.smoothWithSpikeGuard(packet.rawSensors.co2Ppm, this.emaCo2, 180);
    const tempRes = this.smoothWithSpikeGuard(packet.rawSensors.skinTempC, this.emaTemp, 0.9);
    const tensionRes = this.smoothWithSpikeGuard(
      packet.rawSensors.mcpTensionNewtons,
      this.emaTension,
      30
    );

    this.emaO2 = o2Res.value;
    this.emaCo2 = co2Res.value;
    this.emaTemp = tempRes.value;
    this.emaTension = tensionRes.value;

    const totalPacketsExpected = Math.max(1, packet.sequenceNumber);
    const packetDeliveryRatio = Math.max(0, 1 - this.droppedPackets / totalPacketsExpected);
    const driftPenalty = packet.hardwareFlags.sensorDriftWarning ? 0.15 : 0;
    const confidencePct = Math.round(Math.max(0, (packetDeliveryRatio - driftPenalty) * 100));

    return {
      sequenceNumber: packet.sequenceNumber,
      timestampMs: packet.timestampMs,
      filtered: {
        o2PartialPressureKpa: Number(this.emaO2.toFixed(2)),
        co2Ppm: Math.round(this.emaCo2),
        skinTempC: Number(this.emaTemp.toFixed(2)),
        mcpTensionNewtons: Number(this.emaTension.toFixed(1)),
      },
      diagnostics: {
        droppedPacketsCount: this.droppedPackets,
        outliersRejectedCount: this.outliersRejected,
        driftAlert: packet.hardwareFlags.sensorDriftWarning,
        signalConfidencePct: confidencePct,
      },
    };
  }
}
