import express, { type Request, type Response } from 'express';
import { EventEmitter } from 'events';
import type { VirtualSensorPacket } from '../virtualHardware/sensorNodeSimulator';

const router = express.Router();
export const physicalHardwareBus = new EventEmitter();

let pendingCloudCommand: string | null = null;
const VALID_ACTUATOR_COMMANDS = ['OVERDRIVE_O2', 'COOLING_BOOST', 'NOMINAL', 'RESET'] as const;

router.post('/api/physical-hardware/ingest', (req: Request, res: Response) => {
  const expectedKey = process.env.DEVICE_INGEST_KEY || 'biosuit-benchtop-dev';
  const apiKey = req.headers['x-device-key'];
  if (!apiKey || apiKey !== expectedKey) {
    return res.status(401).json({ error: 'Invalid hardware device key' });
  }

  const {
    deviceId,
    sequenceNumber,
    o2Kpa,
    co2Ppm,
    skinTempC,
    mcpTensionN,
    lux,
    faultBanner,
  } = req.body ?? {};

  const parsedO2 = Number(o2Kpa);
  const parsedCo2 = Number(co2Ppm);
  const parsedTemp = Number(skinTempC);
  const parsedTension = Number(mcpTensionN);

  if (
    !Number.isFinite(parsedO2) ||
    !Number.isFinite(parsedCo2) ||
    !Number.isFinite(parsedTemp) ||
    !Number.isFinite(parsedTension)
  ) {
    return res.status(400).json({ error: 'Invalid numeric sensor payload fields' });
  }

  const packet: VirtualSensorPacket = {
    deviceId: typeof deviceId === 'string' && deviceId.trim() ? deviceId.trim() : 'REMOTE-BIOSUIT-NODE',
    timestampMs: Date.now(),
    sequenceNumber: Number(sequenceNumber) || Math.floor(Date.now() / 1000),
    rawSensors: {
      o2PartialPressureKpa: Number(parsedO2.toFixed(2)),
      co2Ppm: Math.round(parsedCo2),
      skinTempC: Number(parsedTemp.toFixed(2)),
      mcpTensionNewtons: Number(parsedTension.toFixed(1)),
      photobioreactorLux: Number.isFinite(Number(lux)) ? Math.round(Number(lux)) : 12000,
    },
    hardwareFlags: {
      sensorDriftWarning: false,
      packetLossDetected: false,
      actuatorLatencyMs: 18,
      activeFaultBanner: typeof faultBanner === 'string' && faultBanner.trim() ? faultBanner.trim() : null,
    },
  };

  physicalHardwareBus.emit('packet', packet);

  const commandToDispatch = pendingCloudCommand;
  pendingCloudCommand = null;

  return res.status(202).json({
    status: 'ACCEPTED',
    timestampMs: packet.timestampMs,
    command: commandToDispatch,
  });
});

router.post('/api/physical-hardware/command', (req: Request, res: Response) => {
  const { command } = (req.body ?? {}) as { command?: string };
  if (!command || !VALID_ACTUATOR_COMMANDS.includes(command as (typeof VALID_ACTUATOR_COMMANDS)[number])) {
    return res.status(400).json({ error: 'Invalid actuator command' });
  }
  pendingCloudCommand = command;
  return res.json({ queuedCommand: pendingCloudCommand });
});

router.get('/api/physical-hardware/stream', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const onPacket = (packet: VirtualSensorPacket) => {
    res.write(`data: ${JSON.stringify(packet)}\n\n`);
  };

  physicalHardwareBus.on('packet', onPacket);

  req.on('close', () => {
    physicalHardwareBus.off('packet', onPacket);
    res.end();
  });
});

export default router;
