import { useCallback, useRef, useState } from 'react';
import { BiosuitSensorFilter, type FilteredSensorState } from '../engine/sensorFilter';
import type { VirtualSensorPacket } from '../virtualHardware/sensorNodeSimulator';
import type { WaveformPoint } from './useVirtualSensorStream';

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  getInfo: () => { usbVendorId?: number; usbProductId?: number };
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}

export function useWebSerialHardware(maxHistoryPoints: number = 60) {
  const [isConnected, setIsConnected] = useState(false);
  const [portInfo, setPortInfo] = useState<string | null>(null);
  const [latestRaw, setLatestRaw] = useState<VirtualSensorPacket | null>(null);
  const [latestFiltered, setLatestFiltered] = useState<FilteredSensorState | null>(null);
  const [waveformHistory, setWaveformHistory] = useState<WaveformPoint[]>([]);
  const [totalRecordedFrames, setTotalRecordedFrames] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const portRef = useRef<SerialPortLike | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<string> | null>(null);
  const keepReadingRef = useRef(false);
  const seqRef = useRef(0);
  const filterRef = useRef(new BiosuitSensorFilter(0.25));
  const fullSessionLogRef = useRef<WaveformPoint[]>([]);

  const connectSerialDevice = useCallback(
    async (baudRate: number = 115200) => {
      setError(null);
      if (typeof navigator === 'undefined' || !('serial' in navigator)) {
        setError('Web Serial API is not supported in this browser. Use Chrome, Edge, or Brave on desktop.');
        return;
      }

      try {
        const serialApi = (navigator as unknown as {
          serial: { requestPort: () => Promise<SerialPortLike> };
        }).serial;
        const port = await serialApi.requestPort();
        await port.open({ baudRate });

        portRef.current = port;
        keepReadingRef.current = true;
        seqRef.current = 0;
        filterRef.current = new BiosuitSensorFilter(0.25);

        const info = port.getInfo();
        setPortInfo(`USB VID:${info.usbVendorId ?? 'N/A'} PID:${info.usbProductId ?? 'N/A'}`);
        setIsConnected(true);

        if (!port.readable) return;
        const textDecoder = new TextDecoderStream();
        void port.readable.pipeTo(textDecoder.writable as unknown as WritableStream<Uint8Array>);
        const reader = textDecoder.readable.getReader();
        readerRef.current = reader;

        let lineBuffer = '';

        while (keepReadingRef.current) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) {
            lineBuffer += value;
            const lines = lineBuffer.split('\n');
            lineBuffer = lines.pop() || '';

            for (const rawLine of lines) {
              const trimmed = rawLine.trim();
              if (!trimmed) continue;

              try {
                const hwPayload = JSON.parse(trimmed) as Record<string, unknown>;
                seqRef.current += 1;

                const normalizedPacket: VirtualSensorPacket = {
                  deviceId: String(hwPayload.deviceId || 'PHYSICAL-MCU-01'),
                  timestampMs: Date.now(),
                  sequenceNumber: seqRef.current,
                  rawSensors: {
                    o2PartialPressureKpa: Number(hwPayload.o2Kpa ?? 21.3),
                    co2Ppm: Number(hwPayload.co2Ppm ?? 410),
                    skinTempC: Number(hwPayload.skinTempC ?? 34.0),
                    mcpTensionNewtons: Number(hwPayload.mcpTensionN ?? 145.0),
                    photobioreactorLux: Number(hwPayload.lux ?? 12000),
                  },
                  hardwareFlags: {
                    sensorDriftWarning: false,
                    packetLossDetected: false,
                    actuatorLatencyMs: 5,
                    activeFaultBanner: hwPayload.faultBanner ? String(hwPayload.faultBanner) : null,
                  },
                };

                const cleanState = filterRef.current.processPacket(normalizedPacket);
                setLatestRaw(normalizedPacket);
                setLatestFiltered(cleanState);

                const point: WaveformPoint = {
                  sequenceNumber: normalizedPacket.sequenceNumber,
                  timestampMs: normalizedPacket.timestampMs,
                  isoTimestamp: new Date(normalizedPacket.timestampMs).toISOString(),
                  rawO2: normalizedPacket.rawSensors.o2PartialPressureKpa,
                  filteredO2: cleanState.filtered.o2PartialPressureKpa,
                  rawCo2: normalizedPacket.rawSensors.co2Ppm,
                  filteredCo2: cleanState.filtered.co2Ppm,
                  skinTempC: cleanState.filtered.skinTempC,
                  mcpTensionNewtons: cleanState.filtered.mcpTensionNewtons,
                  signalConfidencePct: cleanState.diagnostics.signalConfidencePct,
                  activeFaultBanner: normalizedPacket.hardwareFlags.activeFaultBanner || 'NONE',
                };

                fullSessionLogRef.current.push(point);
                setTotalRecordedFrames(fullSessionLogRef.current.length);
                setWaveformHistory((prev) => {
                  const next = [...prev, point];
                  return next.length > maxHistoryPoints
                    ? next.slice(next.length - maxHistoryPoints)
                    : next;
                });
              } catch {
                // Ignore malformed partial serial lines on initial connect
              }
            }
          }
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to open serial port.';
        setError(message);
        setIsConnected(false);
      }
    },
    [maxHistoryPoints]
  );

  const sendActuatorCommand = useCallback(async (commandString: string) => {
    if (!portRef.current || !portRef.current.writable) return;
    const encoder = new TextEncoder();
    const writer = portRef.current.writable.getWriter();
    await writer.write(encoder.encode(`${commandString}\n`));
    writer.releaseLock();
  }, []);

  const disconnectSerialDevice = useCallback(async () => {
    keepReadingRef.current = false;
    try {
      if (readerRef.current) {
        await readerRef.current.cancel();
        readerRef.current = null;
      }
      if (portRef.current) {
        await portRef.current.close();
        portRef.current = null;
      }
    } finally {
      setIsConnected(false);
      setPortInfo(null);
    }
  }, []);

  const clearSessionLog = useCallback(() => {
    fullSessionLogRef.current = [];
    setTotalRecordedFrames(0);
    setWaveformHistory([]);
  }, []);

  return {
    isConnected,
    portInfo,
    latestRaw,
    latestFiltered,
    waveformHistory,
    fullSessionLogRef,
    totalRecordedFrames,
    clearSessionLog,
    error,
    connectSerialDevice,
    disconnectSerialDevice,
    sendActuatorCommand,
  };
}
