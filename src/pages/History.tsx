import { useMemo, useState } from 'react';
import { Loading } from '../components/common';
import { CHART_PAD, LineChart } from '../components/LineChart';
import { useData, useReadings, useSettings } from '../data';
import { fmtDateTime, fmtDuration } from '../lib/time';
import type { Reading } from '../types';

const RANGES = [
  { label: '6 h', ms: 6 * 3600_000 },
  { label: '24 h', ms: 24 * 3600_000 },
  { label: '48 h', ms: 48 * 3600_000 },
  { label: '7 days', ms: 7 * 24 * 3600_000 },
];
const GAP_MS = 3 * 60_000;

export function History() {
  const ds = useData();
  const settings = useSettings();
  const [rangeMs, setRangeMs] = useState(RANGES[1].ms);
  // Recompute "since" only when the range changes, so the subscription stays stable.
  const since = useMemo(() => ds.serverNow() - rangeMs, [ds, rangeMs]);
  const readings = useReadings(since);
  const to = readings?.length ? Math.max(ds.serverNow(), readings[readings.length - 1].ts!) : ds.serverNow();

  const stats = useMemo(() => (readings ? summarise(readings) : null), [readings]);

  return (
    <div className="stack">
      <div className="section-head">
        <h2>History</h2>
        <div className="seg">
          {RANGES.map((r) => (
            <button key={r.label} className={r.ms === rangeMs ? 'active' : ''} onClick={() => setRangeMs(r.ms)}>
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {!readings ? <Loading /> : readings.length === 0 ? (
        <div className="card empty muted">No readings in this period.</div>
      ) : (
        <>
          <div className="grid stats">
            <Stat label="Readings" value={String(readings.length)} />
            <Stat label="Temperature" value={stats!.temp} />
            <Stat label="Light on" value={stats!.lightHours} />
            <Stat label="Soil moisture" value={stats!.soil} />
            <Stat label="Gaps (offline)" value={stats!.gaps.length ? `${stats!.gaps.length} · ${fmtDuration(stats!.gapTotal)}` : 'None'}
              warn={stats!.gaps.length > 0} />
          </div>

          <div className="card">
            <h3>Temperature</h3>
            <LineChart from={since} to={to} gapMs={GAP_MS}
              series={[{ label: 'Temperature', unit: ' °C', color: 'var(--c-temp)', points: pts(readings, 'temperature') }]}
              refLines={settings ? [
                { value: settings.fanOnTemp, label: `Fan on ${settings.fanOnTemp}°`, color: 'var(--c-warn)' },
                { value: 35, label: 'High-temp fault 35°', color: 'var(--c-bad)' },
              ] : []} />
          </div>
          <div className="card">
            <h3>Humidity &amp; soil moisture</h3>
            <LineChart from={since} to={to} gapMs={GAP_MS} yMin={0} yMax={100}
              series={[
                { label: 'Humidity', unit: ' %', color: 'var(--c-hum)', points: pts(readings, 'humidity') },
                { label: 'Soil moisture', unit: ' %', color: 'var(--c-soil)', points: pts(readings, 'soilMoisture') },
              ]}
              refLines={settings ? [{ value: settings.soilThreshold, label: `Watering threshold ${settings.soilThreshold}%`, color: 'var(--c-soil)' }] : []} />
          </div>
          <div className="card">
            <h3>Devices</h3>
            <DeviceStrips readings={readings} from={since} to={to} />
          </div>

          {stats!.gaps.length > 0 && (
            <div className="card">
              <h3>Periods without data</h3>
              <ul className="plain">
                {stats!.gaps.map((g) => (
                  <li key={g.from}>{fmtDateTime(g.from)} → {fmtDateTime(g.to)} ({fmtDuration(g.to - g.from)})</li>
                ))}
              </ul>
            </div>
          )}

          <div className="right">
            <button className="btn ghost" onClick={() => downloadCsv(readings)}>Download CSV</button>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className={`card stat ${warn ? 'lvl-warn' : ''}`}>
      <div className="label">{label}</div>
      <div className="stat-value">{value}</div>
    </div>
  );
}

function pts(rs: Reading[], key: 'temperature' | 'humidity' | 'soilMoisture') {
  return rs.map((r) => ({ t: r.ts!, v: r[key] }));
}

function summarise(rs: Reading[]) {
  const temps = rs.map((r) => r.temperature).filter((v): v is number => v !== null);
  const gaps: { from: number; to: number }[] = [];
  let lightMs = 0;
  for (let i = 1; i < rs.length; i++) {
    const dt = rs[i].ts! - rs[i - 1].ts!;
    if (dt > GAP_MS) gaps.push({ from: rs[i - 1].ts!, to: rs[i].ts! });
    else if (rs[i - 1].light) lightMs += dt;
  }
  const soils = rs.map((r) => r.soilMoisture).filter((v): v is number => v !== null);
  return {
    temp: temps.length ? `${Math.min(...temps)}–${Math.max(...temps)} °C` : '–',
    soil: soils.length ? `${Math.min(...soils)}–${Math.max(...soils)} %` : '–',
    lightHours: `${(lightMs / 3600_000).toFixed(1)} h`,
    gaps,
    gapTotal: gaps.reduce((s, g) => s + g.to - g.from, 0),
  };
}

function DeviceStrips({ readings, from, to }: { readings: Reading[]; from: number; to: number }) {
  const rows = [
    { key: 'light' as const, label: 'Grow light', color: 'var(--c-light)' },
    { key: 'fan' as const, label: 'Fan', color: 'var(--c-hum)' },
    { key: 'pump' as const, label: 'Pump (seen at a reading)', color: 'var(--c-soil)' },
    { key: 'safe' as const, label: 'Safe mode', color: 'var(--c-bad)' },
  ];
  const pct = (t: number) => ((t - from) / (to - from)) * 100;
  return (
    <div className="strips" style={{ paddingLeft: CHART_PAD.left, paddingRight: CHART_PAD.right }}>
      {rows.map((row) => {
        const spans = toSpans(readings, (r) => (row.key === 'safe' ? r.mode === 'SAFE' : r[row.key]));
        return (
          <div key={row.key} className="strip">
            <span className="strip-label">{row.label}</span>
            <div className="strip-track" role="img" aria-label={`${row.label}: ${spans.length} period${spans.length === 1 ? '' : 's'} on`}>
              {spans.map((sp) => (
                <span key={sp.from} title={`${fmtDateTime(sp.from)} → ${fmtDateTime(sp.to)}`}
                  style={{ left: `${pct(Math.max(sp.from, from))}%`, width: `${Math.max(0.4, pct(sp.to) - pct(Math.max(sp.from, from)))}%`, background: row.color }} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Merges consecutive "on" readings into periods; a gap in the data ends a period. */
function toSpans(rs: Reading[], isOn: (r: Reading) => boolean) {
  const out: { from: number; to: number }[] = [];
  let cur: { from: number; to: number } | null = null;
  for (let i = 0; i < rs.length; i++) {
    const r = rs[i];
    const next = rs[i + 1]?.ts ?? r.ts! + 60_000;
    const end = Math.min(next, r.ts! + GAP_MS);
    if (isOn(r)) {
      if (cur && r.ts! - cur.to <= 1000) cur.to = end;
      else {
        cur = { from: r.ts!, to: end };
        out.push(cur);
      }
    } else cur = null;
  }
  return out;
}

function downloadCsv(rs: Reading[]) {
  const cols: (keyof Reading)[] = ['ts', 'temperature', 'humidity', 'soilMoisture', 'soilRaw', 'waterLevel', 'fan', 'pump', 'light', 'mode', 'faultCount'];
  const lines = [['time_utc', ...cols.slice(1)].join(',')];
  for (const r of rs) {
    lines.push([new Date(r.ts!).toISOString(), ...cols.slice(1).map((c) => r[c] ?? '')].join(','));
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `greenhouse-readings-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
