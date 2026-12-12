import React, { useMemo, useState } from 'react';
import type { TelemetryFrame } from '../engine/biosuitPhysics';

interface TelemetryChartsProps {
  telemetry: TelemetryFrame[];
}

function formatMissionClock(elapsedSeconds: number): string {
  const totalMins = Math.floor(elapsedSeconds / 60);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function buildPolylinePoints(
  values: number[],
  width: number,
  height: number,
  padX: number,
  padY: number,
  minVal: number,
  maxVal: number
): string {
  if (values.length === 0) return '';
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const span = Math.max(0.001, maxVal - minVal);
  return values
    .map((val, idx) => {
      const x = padX + (idx / Math.max(1, values.length - 1)) * innerW;
      const clamped = Math.min(maxVal, Math.max(minVal, val));
      const y = height - padY - ((clamped - minVal) / span) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function buildAreaPolygon(
  values: number[],
  width: number,
  height: number,
  padX: number,
  padY: number,
  minVal: number,
  maxVal: number
): string {
  if (values.length < 2) return '';
  const innerW = width - padX * 2;
  const pts = buildPolylinePoints(values, width, height, padX, padY, minVal, maxVal);
  const startX = padX.toFixed(1);
  const endX = (padX + innerW).toFixed(1);
  const baseY = (height - padY).toFixed(1);
  return `${startX},${baseY} ${pts} ${endX},${baseY}`;
}

export const TelemetryCharts: React.FC<TelemetryChartsProps> = ({ telemetry }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const height = 164;
  const padX = 14;
  const padY = 16;

  const series = useMemo(() => {
    const o2 = telemetry.map((f) => f.vitals.o2Grams);
    const co2 = telemetry.map((f) => f.vitals.co2Kpa);
    const skinTemp = telemetry.map((f) => f.vitals.skinTempC);
    const integrity = telemetry.map((f) => f.vitals.suitIntegrityPct);
    const battery = telemetry.map((f) => f.resources.batteryWh);
    const water = telemetry.map((f) => f.resources.potableWaterGrams);

    const o2Max = Math.max(950, ...o2, 100);
    const co2Max = Math.max(1.2, ...co2);
    const tempMin = Math.min(32, ...skinTemp);
    const tempMax = Math.max(39, ...skinTemp);
    const batteryMax = Math.max(1200, ...battery, 100);
    const waterMax = Math.max(2000, ...water, 100);

    const faultPins = telemetry
      .map((f, idx) => ({
        idx,
        hasFault: f.activeFaults.length > 0,
        hasCriticalAi: f.aiStatus.alertLevel === 'CRITICAL',
        faultType: f.activeFaults[0]?.type ?? '',
      }))
      .filter((p) => p.hasFault);

    return {
      o2,
      co2,
      skinTemp,
      integrity,
      battery,
      water,
      o2Max,
      co2Max,
      tempMin,
      tempMax,
      batteryMax,
      waterMax,
      faultPins,
    };
  }, [telemetry]);

  const activeIndex = hoverIdx !== null && telemetry[hoverIdx] ? hoverIdx : telemetry.length - 1;
  const activeFrame = telemetry[activeIndex];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (telemetry.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const idx = Math.min(telemetry.length - 1, Math.round(relX * (telemetry.length - 1)));
    setHoverIdx(idx);
  };

  const crosshairX =
    telemetry.length > 1
      ? padX + (activeIndex / (telemetry.length - 1)) * (width - padX * 2)
      : padX;

  const co2ThresholdY =
    height - padY - (0.5 / Math.max(0.001, series.co2Max)) * (height - padY * 2);

  const timeTicks = useMemo(() => {
    if (telemetry.length < 2) return [];
    const ratios = [0, 0.25, 0.5, 0.75, 1];
    return ratios.map((r) => {
      const idx = Math.min(telemetry.length - 1, Math.round(r * (telemetry.length - 1)));
      return formatMissionClock(telemetry[idx].elapsedSeconds);
    });
  }, [telemetry]);

  if (telemetry.length === 0) {
    return (
      <div className="bg-[#0E131D] border border-slate-800 rounded-lg p-8 text-center text-sm text-slate-400">
        Run a simulation to inspect synchronized telemetry curves.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Synchronized Crosshair Readout Bar */}
      {activeFrame && (
        <div className="bg-[#0E131D] border border-slate-800 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-4 text-xs font-mono tabular-nums">
          <div className="flex items-center gap-3 text-slate-300">
            <span className="text-slate-400">T+</span>
            <span className="font-semibold text-slate-100">
              {formatMissionClock(activeFrame.elapsedSeconds)}
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className="text-slate-400">
              Activity {activeFrame.activityLevel.toFixed(2)}x
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span
              className={
                activeFrame.aiStatus.alertLevel === 'CRITICAL'
                  ? 'text-rose-400'
                  : activeFrame.aiStatus.alertLevel === 'DEGRADED'
                    ? 'text-amber-400'
                    : activeFrame.aiStatus.alertLevel === 'PREDICTIVE_ADJUST'
                      ? 'text-cyan-300'
                      : 'text-emerald-400'
              }
            >
              {activeFrame.aiStatus.alertLevel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-slate-300">
            <span>
              O₂ <strong className="text-cyan-300">{activeFrame.vitals.o2Grams} g</strong>
            </span>
            <span>
              CO₂ <strong className="text-amber-300">{activeFrame.vitals.co2Kpa} kPa</strong>
            </span>
            <span>
              Skin <strong className="text-orange-300">{activeFrame.vitals.skinTempC} °C</strong>
            </span>
            <span>
              MCP <strong className="text-emerald-300">{activeFrame.vitals.suitIntegrityPct}%</strong>
            </span>
            <span>
              Batt <strong className="text-violet-300">{activeFrame.resources.batteryWh} Wh</strong>
            </span>
            <span>
              H₂O <strong className="text-sky-300">{activeFrame.resources.potableWaterGrams} g</strong>
            </span>
          </div>
        </div>
      )}

      {/* Chart A: Atmosphere & Respiration */}
      <div className="bg-[#0E131D] border border-slate-800 rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Chart A — Atmosphere & Respiration
            </h3>
            <p className="text-xs text-slate-400">
              Breathable O₂ reserve (g) vs. CO₂ partial pressure (kPa) with 0.5 kPa safety ceiling
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-mono text-slate-300">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-cyan-400 inline-block" /> O₂ Reserve
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-amber-400 inline-block" /> CO₂ (kPa)
            </span>
            <span className="flex items-center gap-1.5 text-rose-400">
              <span className="w-3 h-0.5 border-t border-dashed border-rose-400 inline-block" /> 0.5 kPa Max
            </span>
          </div>
        </div>

        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          className="w-full h-40 bg-[#07090E] rounded border border-slate-800/80 cursor-crosshair"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          data-testid="chart-atmosphere"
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

          {/* Fault marker pins */}
          {series.faultPins.map((pin) => {
            const x = padX + (pin.idx / Math.max(1, telemetry.length - 1)) * (width - padX * 2);
            return (
              <line
                key={`pin-a-${pin.idx}`}
                x1={x}
                y1={padY}
                x2={x}
                y2={height - padY}
                stroke="rgba(244, 63, 94, 0.45)"
                strokeWidth="1"
                strokeDasharray="3 3"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}

          {/* 0.5 kPa CO2 limit */}
          <line
            x1={padX}
            y1={co2ThresholdY}
            x2={width - padX}
            y2={co2ThresholdY}
            stroke="#f43f5e"
            strokeWidth="1.2"
            strokeDasharray="5 4"
            opacity="0.85"
            vectorEffect="non-scaling-stroke"
          />

          <polyline
            fill="none"
            stroke="#22d3ee"
            strokeWidth="2.2"
            vectorEffect="non-scaling-stroke"
            points={buildPolylinePoints(series.o2, width, height, padX, padY, 0, series.o2Max)}
          />
          <polyline
            fill="none"
            stroke="#fbbf24"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            points={buildPolylinePoints(series.co2, width, height, padX, padY, 0, series.co2Max)}
          />

          {/* Synchronized crosshair */}
          <line
            x1={crosshairX}
            y1={0}
            x2={crosshairX}
            y2={height}
            stroke="#94a3b8"
            strokeWidth="1"
            opacity="0.65"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>

      {/* Chart B: Thermal & Structural Integrity */}
      <div className="bg-[#0E131D] border border-slate-800 rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Chart B — Thermal & MCP Structural Integrity
            </h3>
            <p className="text-xs text-slate-400">
              Astronaut skin temperature (°C) vs. self-healing nanogel suit integrity (%)
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-mono text-slate-300">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-emerald-400 inline-block" /> MCP Integrity (%)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-orange-400 inline-block" /> Skin Temp (°C)
            </span>
          </div>
        </div>

        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          className="w-full h-40 bg-[#07090E] rounded border border-slate-800/80 cursor-crosshair"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          data-testid="chart-thermal"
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

          {series.faultPins.map((pin) => {
            const x = padX + (pin.idx / Math.max(1, telemetry.length - 1)) * (width - padX * 2);
            return (
              <g key={`pin-b-${pin.idx}`}>
                <line
                  x1={x}
                  y1={padY}
                  x2={x}
                  y2={height - padY}
                  stroke="rgba(244, 63, 94, 0.45)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                />
                <line
                  x1={x}
                  y1={padY - 5}
                  x2={x}
                  y2={padY + 3}
                  stroke="#f43f5e"
                  strokeWidth="3"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            );
          })}

          <polyline
            fill="none"
            stroke="#34d399"
            strokeWidth="2.2"
            vectorEffect="non-scaling-stroke"
            points={buildPolylinePoints(series.integrity, width, height, padX, padY, 0, 100)}
          />
          <polyline
            fill="none"
            stroke="#fb923c"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            points={buildPolylinePoints(
              series.skinTemp,
              width,
              height,
              padX,
              padY,
              series.tempMin,
              series.tempMax
            )}
          />

          <line
            x1={crosshairX}
            y1={0}
            x2={crosshairX}
            y2={height}
            stroke="#94a3b8"
            strokeWidth="1"
            opacity="0.65"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>

      {/* Chart C: Energy & Water Balance */}
      <div className="bg-[#0E131D] border border-slate-800 rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Chart C — Energy & Potable Water Balance
            </h3>
            <p className="text-xs text-slate-400">
              Battery reserve (Wh) and closed-loop reclaimed potable water (g)
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-mono text-slate-300">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-violet-400 inline-block" /> Battery (Wh)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-sky-400 inline-block" /> Potable H₂O (g)
            </span>
          </div>
        </div>

        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          className="w-full h-40 bg-[#07090E] rounded border border-slate-800/80 cursor-crosshair"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          data-testid="chart-resources"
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

          <polygon
            points={buildAreaPolygon(series.battery, width, height, padX, padY, 0, series.batteryMax)}
            fill="rgba(167, 139, 250, 0.1)"
          />
          <polygon
            points={buildAreaPolygon(series.water, width, height, padX, padY, 0, series.waterMax)}
            fill="rgba(56, 189, 248, 0.08)"
          />

          <polyline
            fill="none"
            stroke="#a78bfa"
            strokeWidth="2.2"
            vectorEffect="non-scaling-stroke"
            points={buildPolylinePoints(series.battery, width, height, padX, padY, 0, series.batteryMax)}
          />
          <polyline
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            points={buildPolylinePoints(series.water, width, height, padX, padY, 0, series.waterMax)}
          />

          <line
            x1={crosshairX}
            y1={0}
            x2={crosshairX}
            y2={height}
            stroke="#94a3b8"
            strokeWidth="1"
            opacity="0.65"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {/* Shared X-Axis timeline labels */}
        <div className="flex items-center justify-between px-1 pt-2 text-[11px] font-mono tabular-nums text-slate-500">
          {timeTicks.map((label, i) => (
            <span key={`${label}-${i}`}>T+{label}</span>
          ))}
        </div>
      </div>
    </div>
  );
};
