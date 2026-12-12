import { useCallback, useEffect, useRef, useState } from 'react';
import { BiosuitSensorFilter, type FilteredSensorState } from '../engine/sensorFilter';
import type { VirtualSensorPacket } from '../virtualHardware/sensorNodeSimulator';

export interface WaveformPoint {
  sequenceNumber: number;
  timestampMs: number;
  isoTimestamp: string;
  rawO2: number;
  filteredO2: number;
  rawCo2: number;
  filteredCo2: number;
  skinTempC: number;
  mcpTensionNewtons: number;
  signalConfidencePct: number;
  activeFaultBanner: string;
}

interface StreamOptions {
  streamUrl?: string;
  maxHistoryPoints?: number;
  enabled?: boolean;
}

export function useVirtualSensorStream({
  streamUrl = '/api/virtual-hardware/stream',
  maxHistoryPoints = 60,
  enabled = true,
}: StreamOptions = {}) {
  const [isConnected, setIsConnected] = useState(false);
  const [latestRaw, setLatestRaw] = useState<VirtualSensorPacket | null>(null);
  const [latestFiltered, setLatestFiltered] = useState<FilteredSensorState | null>(null);
  const [waveformHistory, setWaveformHistory] = useState<WaveformPoint[]>([]);
  const [totalRecordedFrames, setTotalRecordedFrames] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const filterRef = useRef<BiosuitSensorFilter>(new BiosuitSensorFilter(0.25));
  const fullSessionLogRef = useRef<WaveformPoint[]>([]);

  useEffect(() => {
    if (!enabled) {
      setIsConnected(false);
      return;
    }

    filterRef.current = new BiosuitSensorFilter(0.25);
    const eventSource = new EventSource(streamUrl);

    eventSource.onopen = () => {
      setIsConnected(true);
      setError(null);
    };

    eventSource.onmessage = (event) => {
      try {
        const rawPacket: VirtualSensorPacket = JSON.parse(event.data);
        const cleanState = filterRef.current.processPacket(rawPacket);

        setLatestRaw(rawPacket);
        setLatestFiltered(cleanState);

        const nextPoint: WaveformPoint = {
          sequenceNumber: rawPacket.sequenceNumber,
          timestampMs: rawPacket.timestampMs,
          isoTimestamp: new Date(rawPacket.timestampMs).toISOString(),
          rawO2: rawPacket.rawSensors.o2PartialPressureKpa,
          filteredO2: cleanState.filtered.o2PartialPressureKpa,
          rawCo2: rawPacket.rawSensors.co2Ppm,
          filteredCo2: cleanState.filtered.co2Ppm,
          skinTempC: cleanState.filtered.skinTempC,
          mcpTensionNewtons: cleanState.filtered.mcpTensionNewtons,
          signalConfidencePct: cleanState.diagnostics.signalConfidencePct,
          activeFaultBanner: rawPacket.hardwareFlags.activeFaultBanner || 'NONE',
        };

        fullSessionLogRef.current.push(nextPoint);
        setTotalRecordedFrames(fullSessionLogRef.current.length);

        setWaveformHistory((prev) => {
          const updated = [...prev, nextPoint];
          return updated.length > maxHistoryPoints
            ? updated.slice(updated.length - maxHistoryPoints)
            : updated;
        });
      } catch (err) {
        console.error('Failed to parse virtual sensor packet:', err);
      }
    };

    eventSource.onerror = () => {
      setIsConnected(false);
      setError('Telemetry stream interrupted. Reconnecting...');
    };

    return () => {
      eventSource.close();
      setIsConnected(false);
    };
  }, [streamUrl, maxHistoryPoints, enabled]);

  const clearSessionLog = useCallback(() => {
    fullSessionLogRef.current = [];
    setTotalRecordedFrames(0);
    setWaveformHistory([]);
  }, []);

  return {
    isConnected,
    latestRaw,
    latestFiltered,
    waveformHistory,
    fullSessionLogRef,
    totalRecordedFrames,
    clearSessionLog,
    error,
  };
}
