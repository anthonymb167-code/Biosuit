import type { WaveformPoint } from '../hooks/useVirtualSensorStream';

export function downloadTelemetryCsv(
  records: WaveformPoint[],
  deviceId: string = 'BIOSUIT-PROTO-01'
) {
  if (!records || records.length === 0) return;

  const headers = [
    'sequence_number',
    'iso_timestamp',
    'timestamp_ms',
    'raw_o2_kpa',
    'filtered_o2_kpa',
    'raw_co2_ppm',
    'filtered_co2_ppm',
    'filtered_skin_temp_c',
    'mcp_tension_newtons',
    'signal_confidence_pct',
    'active_fault_state',
  ];

  const rows = records.map((row) => [
    row.sequenceNumber,
    row.isoTimestamp,
    row.timestampMs,
    row.rawO2,
    row.filteredO2,
    row.rawCo2,
    row.filteredCo2,
    row.skinTempC,
    row.mcpTensionNewtons,
    row.signalConfidencePct,
    `"${row.activeFaultBanner.replace(/"/g, '""')}"`,
  ]);

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const timestampSlug = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `${deviceId}_telemetry_${timestampSlug}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
