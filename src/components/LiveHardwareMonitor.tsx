import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Usb,
  Wifi,
  Zap,
} from 'lucide-react';
import { useVirtualSensorStream } from '../hooks/useVirtualSensorStream';
import { useWebSerialHardware } from '../hooks/useWebSerialHardware';
import { ESP32_DUAL_MODE_SKETCH, ESP32_WIRING_TABLE } from '../utils/esp32Firmware';
import { downloadTelemetryCsv } from '../utils/exportTelemetryCsv';
import type { LiveFaultCommand } from '../virtualHardware/sensorNodeSimulator';
import { LiveScrollingWaveform } from './LiveScrollingWaveform';

type HardwareBusMode = 'VIRTUAL_SIM' | 'PHYSICAL_USB' | 'REMOTE_INGEST';

export const LiveHardwareMonitor: React.FC = () => {
  const [mode, setMode] = useState<HardwareBusMode>('VIRTUAL_SIM');
  const [paused, setPaused] = useState(false);
  const [channel, setChannel] = useState<'o2' | 'co2'>('o2');
  const [faultFeedback, setFaultFeedback] = useState<string | null>(null);
  const [actuatorFeedback, setActuatorFeedback] = useState<string | null>(null);
  const [firmwareExpanded, setFirmwareExpanded] = useState(false);
  const [copiedSketch, setCopiedSketch] = useState(false);

  const virtualStream = useVirtualSensorStream({
    streamUrl: '/api/virtual-hardware/stream',
    maxHistoryPoints: 60,
    enabled: mode === 'VIRTUAL_SIM' && !paused,
  });

  const remoteStream = useVirtualSensorStream({
    streamUrl: '/api/physical-hardware/stream',
    maxHistoryPoints: 60,
    enabled: mode === 'REMOTE_INGEST',
  });

  const serialBus = useWebSerialHardware(60);

  const activeBus =
    mode === 'VIRTUAL_SIM'
      ? virtualStream
      : mode === 'PHYSICAL_USB'
        ? serialBus
        : remoteStream;

  const latestRaw = activeBus.latestRaw;
  const latestFiltered = activeBus.latestFiltered;

  const injectVirtualFault = async (command: LiveFaultCommand) => {
    setFaultFeedback(null);
    try {
      const res = await fetch('/api/virtual-hardware/fault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setFaultFeedback(`Injected: ${command}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to inject fault.';
      setFaultFeedback(msg);
    }
  };

  const dispatchPhysicalCommand = async (
    command: 'OVERDRIVE_O2' | 'COOLING_BOOST' | 'NOMINAL'
  ) => {
    setActuatorFeedback(null);
    if (mode === 'PHYSICAL_USB') {
      await serialBus.sendActuatorCommand(command);
      setActuatorFeedback(`Serial command sent: ${command}`);
      return;
    }

    try {
      const res = await fetch('/api/physical-hardware/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setActuatorFeedback(`Queued for next device poll: ${command}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to queue command.';
      setActuatorFeedback(msg);
    }
  };

  const handleCopySketch = async () => {
    try {
      await navigator.clipboard.writeText(ESP32_DUAL_MODE_SKETCH);
      setCopiedSketch(true);
      setTimeout(() => setCopiedSketch(false), 2000);
    } catch {
      setCopiedSketch(false);
    }
  };

  const handleDownloadSketch = () => {
    const blob = new Blob([ESP32_DUAL_MODE_SKETCH], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'biosuit_esp32_dual_mode.ino');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const activeBanner =
    latestRaw?.hardwareFlags.activeFaultBanner ||
    ((latestFiltered?.diagnostics.outliersRejectedCount ?? 0) > 0 &&
    latestRaw &&
    Math.abs(
      latestRaw.rawSensors.o2PartialPressureKpa -
        (latestFiltered?.filtered.o2PartialPressureKpa ?? 0)
    ) > 1.8
      ? 'EMA SPIKE GUARD: Hardware transient outlier rejected'
      : null);

  return (
    <div className="space-y-5">
      {/* Top Mode Switcher & Stream Toolbar */}
      <section className="bg-[#0E131D] border border-slate-800 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center p-1 bg-[#07090E] border border-slate-800 rounded-md">
            {(
              [
                { id: 'VIRTUAL_SIM', label: 'Virtual Sensor Bus' },
                { id: 'PHYSICAL_USB', label: 'Web Serial USB' },
                { id: 'REMOTE_INGEST', label: 'Remote Wi-Fi Bridge' },
              ] as { id: HardwareBusMode; label: string }[]
            ).map((item) => {
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMode(item.id)}
                  className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Genuine live status indicator */}
          <div className="flex items-center gap-2 text-xs font-mono">
            <span
              className={`w-2 h-2 rounded-full ${
                activeBus.isConnected
                  ? 'bg-emerald-400 animate-pulse'
                  : paused
                    ? 'bg-amber-400'
                    : 'bg-slate-500'
              }`}
            />
            <span className="text-slate-300">
              {mode === 'VIRTUAL_SIM'
                ? paused
                  ? 'Paused'
                  : activeBus.isConnected
                    ? 'SSE Live (1 Hz)'
                    : 'Connecting...'
                : mode === 'PHYSICAL_USB'
                  ? serialBus.isConnected
                    ? `Connected (${serialBus.portInfo ?? 'USB'})`
                    : 'USB Standby'
                  : activeBus.isConnected
                    ? 'Listening on /ingest'
                    : 'Connecting...'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {mode === 'VIRTUAL_SIM' && (
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap"
            >
              {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {paused ? 'Resume Stream' : 'Pause Stream'}
            </button>
          )}

          {mode === 'PHYSICAL_USB' && (
            <button
              type="button"
              onClick={() =>
                serialBus.isConnected
                  ? void serialBus.disconnectSerialDevice()
                  : void serialBus.connectSerialDevice(115200)
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                serialBus.isConnected
                  ? 'bg-rose-950/70 hover:bg-rose-900/80 text-rose-200 border border-rose-700'
                  : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
              }`}
            >
              <Usb className="w-3.5 h-3.5" />
              {serialBus.isConnected ? 'Disconnect USB' : 'Connect Serial Device'}
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              downloadTelemetryCsv(
                activeBus.fullSessionLogRef.current,
                latestRaw?.deviceId || 'BIOSUIT-PROTO-01'
              )
            }
            disabled={activeBus.totalRecordedFrames === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-cyan-300" />
            Export CSV ({activeBus.totalRecordedFrames})
          </button>

          <button
            type="button"
            onClick={activeBus.clearSessionLog}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 transition-colors whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5 text-slate-400" />
            Clear Log
          </button>
        </div>
      </section>

      {/* Fault Injection Bar (Virtual HIL) or Physical Actuator Controls */}
      {mode === 'VIRTUAL_SIM' ? (
        <section className="bg-[#0E131D] border border-slate-800 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono uppercase tracking-wider text-slate-400 mr-2">
              HIL Fault Injection:
            </span>
            <button
              type="button"
              onClick={() => void injectVirtualFault('MICROMETEOROID_PUNCTURE')}
              className="px-3 py-1.5 rounded text-xs font-medium bg-rose-950/50 hover:bg-rose-900/70 text-rose-200 border border-rose-800/70 transition-colors whitespace-nowrap"
            >
              Inject Puncture
            </button>
            <button
              type="button"
              onClick={() => void injectVirtualFault('SOLAR_FLARE')}
              className="px-3 py-1.5 rounded text-xs font-medium bg-amber-950/50 hover:bg-amber-900/70 text-amber-200 border border-amber-800/70 transition-colors whitespace-nowrap"
            >
              Trigger Solar Flare
            </button>
            <button
              type="button"
              onClick={() => void injectVirtualFault('SENSOR_SPIKE_GLITCH')}
              className="px-3 py-1.5 rounded text-xs font-medium bg-violet-950/50 hover:bg-violet-900/70 text-violet-200 border border-violet-800/70 transition-colors whitespace-nowrap"
            >
              Inject Sensor Glitch
            </button>
            <button
              type="button"
              onClick={() => void injectVirtualFault('RECALIBRATE')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              Reset & Recalibrate
            </button>
          </div>
          {faultFeedback && (
            <span className="text-xs font-mono text-cyan-300">{faultFeedback}</span>
          )}
        </section>
      ) : (
        <section className="bg-[#0E131D] border border-slate-800 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono uppercase tracking-wider text-slate-400 mr-2 flex items-center gap-1.5">
              {mode === 'REMOTE_INGEST' && <Wifi className="w-3.5 h-3.5 text-cyan-300" />}
              Two-Way Actuator Control:
            </span>
            <button
              type="button"
              onClick={() => void dispatchPhysicalCommand('OVERDRIVE_O2')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded text-xs font-medium bg-cyan-950/60 hover:bg-cyan-900/70 text-cyan-200 border border-cyan-700/70 transition-colors whitespace-nowrap"
            >
              <Zap className="w-3 h-3" />
              OVERDRIVE_O2
            </button>
            <button
              type="button"
              onClick={() => void dispatchPhysicalCommand('COOLING_BOOST')}
              className="px-3 py-1.5 rounded text-xs font-medium bg-amber-950/60 hover:bg-amber-900/70 text-amber-200 border border-amber-700/70 transition-colors whitespace-nowrap"
            >
              COOLING_BOOST
            </button>
            <button
              type="button"
              onClick={() => void dispatchPhysicalCommand('NOMINAL')}
              className="px-3 py-1.5 rounded text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap"
            >
              NOMINAL
            </button>
          </div>
          <span className="text-xs font-mono text-slate-400">
            {actuatorFeedback ??
              (mode === 'REMOTE_INGEST'
                ? 'POST telemetry to /api/physical-hardware/ingest (x-device-key)'
                : '115200 baud JSON newline packets')}
          </span>
        </section>
      )}

      {/* Active Anomaly or Error Banner */}
      {(activeBanner || activeBus.error) && (
        <div className="bg-rose-950/40 border border-rose-700/60 rounded-lg px-4 py-3 flex items-center gap-3 text-xs font-mono text-rose-200">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{activeBanner || activeBus.error}</span>
        </div>
      )}

      {/* 60-Second Live Oscilloscope */}
      <LiveScrollingWaveform
        history={activeBus.waveformHistory}
        channel={channel}
        onChangeChannel={setChannel}
      />

      {/* 4-Column Raw vs AI-Filtered Telemetry Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0E131D] border border-slate-800 rounded-lg p-4 space-y-1.5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            O₂ Partial Pressure
          </div>
          <div className="text-2xl font-mono font-bold tabular-nums text-cyan-300">
            {latestFiltered ? `${latestFiltered.filtered.o2PartialPressureKpa.toFixed(2)} kPa` : '—'}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-400">
            Raw: {latestRaw ? `${latestRaw.rawSensors.o2PartialPressureKpa.toFixed(2)} kPa` : '—'}
          </div>
        </div>

        <div className="bg-[#0E131D] border border-slate-800 rounded-lg p-4 space-y-1.5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            CO₂ Concentration
          </div>
          <div className="text-2xl font-mono font-bold tabular-nums text-emerald-400">
            {latestFiltered ? `${latestFiltered.filtered.co2Ppm} ppm` : '—'}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-400">
            Raw: {latestRaw ? `${latestRaw.rawSensors.co2Ppm} ppm` : '—'}
          </div>
        </div>

        <div className="bg-[#0E131D] border border-slate-800 rounded-lg p-4 space-y-1.5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            MCP Weave & Thermal
          </div>
          <div className="text-2xl font-mono font-bold tabular-nums text-slate-100">
            {latestFiltered ? `${latestFiltered.filtered.mcpTensionNewtons.toFixed(1)} N` : '—'}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-400">
            Skin Temp: {latestFiltered ? `${latestFiltered.filtered.skinTempC.toFixed(2)} °C` : '—'}
          </div>
        </div>

        <div className="bg-[#0E131D] border border-slate-800 rounded-lg p-4 space-y-1.5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Bus Confidence
          </div>
          <div className="text-2xl font-mono font-bold tabular-nums text-amber-300">
            {latestFiltered ? `${latestFiltered.diagnostics.signalConfidencePct}%` : '—'}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-400">
            Spikes Blocked: {latestFiltered?.diagnostics.outliersRejectedCount ?? 0} · Drops:{' '}
            {latestFiltered?.diagnostics.droppedPacketsCount ?? 0}
          </div>
        </div>
      </div>

      {/* Session Recording Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs font-mono tabular-nums text-slate-400">
        <span>
          Device ID: {latestRaw?.deviceId ?? 'BIOSUIT-PROTO-01'} · Actuator Latency:{' '}
          {latestRaw?.hardwareFlags.actuatorLatencyMs ?? 0} ms
        </span>
        <span>
          Oscilloscope Window: {activeBus.waveformHistory.length} / 60s · Full Session CSV Buffer:{' '}
          {activeBus.totalRecordedFrames} frames
        </span>
      </div>

      {/* Collapsible ESP32 Firmware & Pinout Reference */}
      <section className="bg-[#0E131D] border border-slate-800 rounded-lg overflow-hidden">
        <button
          type="button"
          onClick={() => setFirmwareExpanded((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-900/40 transition-colors"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              ESP32 Dual-Mode Firmware & Hardware Pinout Reference
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Benchtop ADC/I2C wiring table and ready-to-flash Arduino C++ sketch (USB Web Serial +
              Wi-Fi HTTP POST)
            </p>
          </div>
          {firmwareExpanded ? (
            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
          )}
        </button>

        {firmwareExpanded && (
          <div className="p-5 pt-0 space-y-5 border-t border-slate-800">
            <div className="overflow-x-auto pt-4">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 font-mono text-[11px] uppercase">
                    <th className="py-2 pr-4 font-medium">Sensor / Actuator</th>
                    <th className="py-2 pr-4 font-medium">ESP32 Pin</th>
                    <th className="py-2 font-medium">Signal Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {ESP32_WIRING_TABLE.map((row) => (
                    <tr key={row.pin}>
                      <td className="py-2 pr-4 text-slate-200 font-medium">{row.sensor}</td>
                      <td className="py-2 pr-4 font-mono text-cyan-300">{row.pin}</td>
                      <td className="py-2 text-slate-400">{row.purpose}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-mono text-slate-300">
                  biosuit_esp32_dual_mode.ino
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopySketch()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700"
                  >
                    {copiedSketch ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy Sketch
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSketch}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download .ino
                  </button>
                </div>
              </div>

              <pre className="p-4 rounded bg-[#07090E] border border-slate-800 text-[11px] font-mono text-slate-300 overflow-x-auto max-h-72 overflow-y-auto">
                {ESP32_DUAL_MODE_SKETCH}
              </pre>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
