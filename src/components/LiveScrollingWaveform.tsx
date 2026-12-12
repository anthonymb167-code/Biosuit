import React, { useMemo } from 'react';
import type { WaveformPoint } from '../hooks/useVirtualSensorStream';

interface LiveScrollingWaveformProps {
  history: WaveformPoint[];
  channel: 'o2' | 'co2';
  onChangeChannel: (channel: 'o2' | 'co2') => void;
}

export const LiveScrollingWaveform: React.FC<LiveScrollingWaveformProps> = ({
  history,
  channel,
  onChangeChannel,
}) => {
  const width = 760;
  const height = 210;
  const padX = 16;
  const padY = 18;

  const waveform = useMemo(() => {
    const rawValues = history.map((p) => (channel === 'o2' ? p.rawO2 : p.rawCo2));
    const filteredValues = history.map((p) => (channel === 'o2' ? p.filteredO2 : p.filteredCo2));
    const combined = [...rawValues, ...filteredValues];

    let minVal = channel === 'o2' ? 16 : 300;
    let maxVal = channel === 'o2' ? 24 : 1200;

    if (combined.length > 0) {
      const obsMin = Math.min(...combined);
      const obsMax = Math.max(...combined);
      const margin = channel === 'o2' ? 0.6 : 80;
      minVal = Math.min(minVal, obsMin - margin);
      maxVal = Math.max(maxVal, obsMax + margin);
    }

    const span = Math.max(0.01, maxVal - minVal);
    const innerW = width - padX * 2;
    const innerH = height - padY * 2;

    const toPts = (vals: number[]) =>
      vals
        .map((v, i) => {
          const x = padX + (i / Math.max(1, vals.length - 1)) * innerW;
          const y = height - padY - ((v - minVal) / span) * innerH;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');

    const rawPoints = toPts(rawValues);
    const filteredPoints = toPts(filteredValues);

    let areaPolygon = '';
    if (filteredValues.length >= 2) {
      areaPolygon = `${padX},${height - padY} ${filteredPoints} ${padX + innerW},${height - padY}`;
    }

    let lastPoint: { x: number; y: number } | null = null;
    if (filteredValues.length > 0) {
      const lastVal = filteredValues[filteredValues.length - 1];
      lastPoint = {
        x: filteredValues.length === 1 ? padX : padX + innerW,
        y: height - padY - ((lastVal - minVal) / span) * innerH,
      };
    }

    return {
      minVal,
      maxVal,
      rawPoints,
      filteredPoints,
      areaPolygon,
      lastPoint,
    };
  }, [history, channel]);

  const accentStroke = channel === 'o2' ? '#22d3ee' : '#34d399';
  const fillTint = channel === 'o2' ? 'rgba(34, 211, 238, 0.11)' : 'rgba(52, 211, 153, 0.11)';

  return (
    <section className="bg-[#0E131D] border border-slate-800 rounded-lg p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            60-Second Dual-Trace Oscilloscope
          </h2>
          <div className="flex flex-wrap items-center gap-4 mt-1 text-xs font-mono">
            <span className="flex items-center gap-1.5 text-slate-400">
              <span className="w-4 h-0.5 border-t-2 border-dashed border-amber-400/80 inline-block" />
              Raw Noisy Sensor
            </span>
            <span className="flex items-center gap-1.5 text-cyan-300">
              <span
                className="w-4 h-0.5 inline-block"
                style={{ backgroundColor: accentStroke }}
              />
              AI-Filtered EMA Signal
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono tabular-nums text-slate-400 mr-2">
            Range: {waveform.minVal.toFixed(channel === 'o2' ? 1 : 0)}–
            {waveform.maxVal.toFixed(channel === 'o2' ? 1 : 0)}{' '}
            {channel === 'o2' ? 'kPa' : 'ppm'}
          </span>
          <div className="flex items-center p-1 bg-[#07090E] border border-slate-800 rounded-md">
            <button
              type="button"
              onClick={() => onChangeChannel('o2')}
              className={`px-3 py-1 rounded text-xs font-medium whitespace-nowrap transition-colors ${
                channel === 'o2'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              O₂ (kPa)
            </button>
            <button
              type="button"
              onClick={() => onChangeChannel('co2')}
              className={`px-3 py-1 rounded text-xs font-medium whitespace-nowrap transition-colors ${
                channel === 'co2'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              CO₂ (ppm)
            </button>
          </div>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="w-full h-52 bg-[#07090E] rounded border border-slate-800/80"
        data-testid="live-oscilloscope"
      >
        {[0.25, 0.5, 0.75].map((r) => {
          const y = padY + r * (height - padY * 2);
          return (
            <line
              key={r}
              x1={padX}
              y1={y}
              x2={width - padX}
              y2={y}
              stroke="#1e293b"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          );
        })}

        {waveform.areaPolygon && <polygon points={waveform.areaPolygon} fill={fillTint} />}

        {waveform.rawPoints && (
          <polyline
            fill="none"
            stroke="rgba(251, 191, 36, 0.55)"
            strokeWidth="1.6"
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
            points={waveform.rawPoints}
          />
        )}

        {waveform.filteredPoints && (
          <polyline
            fill="none"
            stroke={accentStroke}
            strokeWidth="2.4"
            vectorEffect="non-scaling-stroke"
            points={waveform.filteredPoints}
          />
        )}

        {waveform.lastPoint && (
          <line
            x1={waveform.lastPoint.x}
            y1={Math.max(padY, waveform.lastPoint.y - 10)}
            x2={waveform.lastPoint.x}
            y2={Math.min(height - padY, waveform.lastPoint.y + 10)}
            stroke={accentStroke}
            strokeWidth="3"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>

      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
        <span>-60s</span>
        <span>-45s</span>
        <span>-30s</span>
        <span>-15s</span>
        <span className="text-cyan-400">LIVE (0s)</span>
      </div>
    </section>
  );
};
