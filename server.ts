import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import simulateRoutes from './src/routes/simulateRoutes';
import physicalHardwareRoutes from './src/routes/physicalHardwareRoutes';
import {
  VirtualBiosuitSensorNode,
  type LiveFaultCommand,
  type VirtualSensorPacket,
} from './src/virtualHardware/sensorNodeSimulator';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '5mb' }));

  // Phase 1 Simulation & A/B Comparison Routes + Phase 3 Physical Hardware Bridge
  app.use(simulateRoutes);
  app.use(physicalHardwareRoutes);

  // Shared Phase 2 Virtual Hardware Node for interactive fault testing
  const sharedVirtualNode = new VirtualBiosuitSensorNode('BIOSUIT-PROTO-01', 1);
  let activeListeners = 0;

  // Phase 2 Live Telemetry SSE Stream
  app.get('/api/virtual-hardware/stream', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    activeListeners++;
    if (activeListeners === 1) {
      sharedVirtualNode.startStream();
    }

    const onPacket = (packet: VirtualSensorPacket) => {
      res.write(`data: ${JSON.stringify(packet)}\n\n`);
    };

    sharedVirtualNode.on('packet', onPacket);

    req.on('close', () => {
      sharedVirtualNode.off('packet', onPacket);
      activeListeners = Math.max(0, activeListeners - 1);
      if (activeListeners === 0) {
        sharedVirtualNode.stopStream();
      }
      res.end();
    });
  });

  // Phase 2 Interactive Fault-Injection Command Endpoint
  app.post('/api/virtual-hardware/fault', (req: Request, res: Response) => {
    const { command } = (req.body ?? {}) as { command?: LiveFaultCommand };
    const validCommands: LiveFaultCommand[] = [
      'MICROMETEOROID_PUNCTURE',
      'SOLAR_FLARE',
      'SENSOR_SPIKE_GLITCH',
      'RECALIBRATE',
    ];

    if (!command || !validCommands.includes(command)) {
      return res.status(400).json({ error: 'Invalid fault command' });
    }

    sharedVirtualNode.triggerLiveFault(command);
    return res.json({ status: 'INJECTED', command, timestampMs: Date.now() });
  });

  // Health check
  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'biosuit-space-foundry' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bio-Suit Space Foundry server running on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Bio-Suit Space Foundry server:', err);
  process.exit(1);
});
