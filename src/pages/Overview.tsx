import { useMemo, useState, type ReactNode } from 'react';
import { CommandStatusPill, describeCommand, linkState } from '../components/common';
import {
  IconAlert, IconArrowDown, IconArrowUp, IconCheck, IconCloudOff, IconDrop, IconFan, IconFlat, IconLight, IconPump, IconSoil,
  IconTank, IconThermo,
} from '../components/Icons';
import { Sparkline } from '../components/Sparkline';
import { FAULTS } from '../config';
import { useCommands, useData, useNow, useReadings, useSettings, useStatus, useUser } from '../data';
import { fmtAge, fmtDateTime, fmtDuration, fmtTime, localMinuteOfDay } from '../lib/time';
import type { FaultCode, ManualPayload, Reading, Settings, Status } from '../types';
import { lightHours, lightScheduledOn, toMinutes } from '../validation';

const TREND_WINDOW_MS = 6 * 3600_000;

export function Overview() {
  const status = useStatus();
  const settings = useSettings();
  const now = useNow();

  // Trend window start, moved forward every 10 minutes (keeps the subscription stable).
  const since = useMemo(() => Math.floor((now - TREND_WINDOW_MS) / 600_000) * 600_000, [Math.floor(now / 600_000)]);
  const readings = useReadings(since);

  if (status === undefined) return <OverviewSkeleton />;
  if (status === null) {
    return (
      <div className="card empty">
        <IconCloudOff size={32} className="muted" />
        <h2>No data from the greenhouse yet</h2>
        <p className="muted">The ESP32 hasn't written <code>greenhouse/status</code> yet. Check that it is powered and online.</p>
      </div>
    );
  }

  const link = linkState(status, now);
  const age = now - status.lastSeen;
  const series = (key: 'temperature' | 'humidity' | 'soilMoisture') =>
    (readings ?? []).map((r: Reading) => ({ t: r.ts!, v: r[key] }));

  return (
    <div className="stack">
      {link !== 'live' && (
        <div className={`banner ${link === 'offline' ? 'bad' : 'warn'}`} role="status">
          <IconCloudOff />
          <div>
            <strong>{link === 'offline' ? 'Greenhouse offline.' : 'Data is delayed.'}</strong> Last update {fmtAge(age)}{' '}
            ({fmtDateTime(status.lastSeen)}). The ESP32 keeps controlling the greenhouse on its own and uploads the readings it
            missed when it reconnects. Values below are the last known ones.
          </div>
        </div>
      )}
      <FaultBanner status={status} />
      {link === 'live' && !hasFaults(status) && <AllGood status={status} />}

      <section>
        <div className="section-head">
          <h2>Readings</h2>
          <span className="muted small">
            Measured {status.ts ? fmtTime(status.ts) : 'at unknown time'} · received {fmtAge(age)} · trend: last 6 h
          </span>
        </div>
        <div className={`grid readings ${link !== 'live' ? 'dim' : ''}`}>
          <ReadingCard icon={<IconThermo />} label="Temperature" value={status.temperature} unit="°C" decimals={1}
            fault={status.faults?.DHT_FAIL} color="var(--c-temp)" points={series('temperature')} from={since} to={now}
            refLine={settings?.fanOnTemp} trendStep={0.3}
            note={settings ? `Fan on at ${settings.fanOnTemp} °C` : undefined}
            level={status.temperature == null ? undefined : status.temperature > 35 ? 'bad' : settings && status.temperature >= settings.fanOnTemp ? 'warn' : 'ok'} />
          <ReadingCard icon={<IconDrop />} label="Humidity" value={status.humidity} unit="%" decimals={1}
            fault={status.faults?.DHT_FAIL} color="var(--c-hum)" points={series('humidity')} from={since} to={now} trendStep={1}
            note="Air, relative" />
          <ReadingCard icon={<IconSoil />} label="Soil moisture" value={status.soilMoisture} unit="%" decimals={0}
            fault={status.faults?.SOIL_FAIL} color="var(--c-soil)" points={series('soilMoisture')} from={since} to={now}
            refLine={settings?.soilThreshold} trendStep={1}
            note={`${settings ? `Waters below ${settings.soilThreshold} % · ` : ''}raw ${status.soilRaw ?? '–'}`}
            level={status.soilMoisture == null || !settings ? undefined : status.soilMoisture < settings.soilThreshold ? 'warn' : 'ok'} />
          <div className={`card reading ${status.faults?.WATER_SENSOR_FAIL || status.waterLevel === 'LOW' ? 'lvl-bad' : status.waterLevel === 'OK' ? 'lvl-ok' : ''}`}>
            <div className="reading-head"><span className="label"><IconTank /> Water tank</span></div>
            <div className="value">
              {status.faults?.WATER_SENSOR_FAIL ? <span className="sensor-fail">Sensor fault</span> : status.waterLevel ?? '–'}
            </div>
            <div className="tank-note">
              {status.waterLevel === 'LOW' ? 'Below the low mark – refill the tank. The pump is blocked until then.'
                : status.waterLevel === 'OK' ? 'Above the low mark, so the pump is allowed to run.' : 'No valid reading from the level sensor.'}
            </div>
            <div className="note muted">The level sensor only reports OK or LOW.</div>
          </div>
        </div>
      </section>

      <section>
        <div className="section-head">
          <h2>Devices</h2>
          <span className="muted small">Relay state set by the ESP32 (there are no feedback sensors)</span>
        </div>
        <div className="grid devices">
          <DeviceCard device="light" status={status} settings={settings ?? null} now={now} />
          <DeviceCard device="fan" status={status} settings={settings ?? null} now={now} />
          <DeviceCard device="pump" status={status} settings={settings ?? null} now={now} />
        </div>
      </section>

      <RecentCommands />
    </div>
  );
}

const hasFaults = (s: Status) => Object.values(s.faults ?? {}).some(Boolean);

function AllGood({ status }: { status: Status }) {
  const names = { light: 'grow light', fan: 'fan', pump: 'pump' } as const;
  const on = (['light', 'fan', 'pump'] as const).filter((d) => status[d]).map((d) => names[d]);
  const what = on.length ? `${list(on)} on` : 'all devices off';
  return (
    <div className="summary ok" role="status">
      <IconCheck />
      <span><b>All normal</b> — no faults, {what}, running automatically.</span>
    </div>
  );
}

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

function OverviewSkeleton() {
  return (
    <div className="stack" aria-busy="true" aria-label="Loading">
      <div className="grid readings">{[0, 1, 2, 3].map((i) => <div key={i} className="card skeleton" style={{ height: 150 }} />)}</div>
      <div className="grid devices">{[0, 1, 2].map((i) => <div key={i} className="card skeleton" style={{ height: 140 }} />)}</div>
    </div>
  );
}

interface ReadingProps {
  icon: ReactNode;
  label: string;
  value: number | null;
  unit: string;
  decimals: number;
  fault?: boolean;
  note?: string;
  level?: 'ok' | 'warn' | 'bad';
  color: string;
  points: { t: number; v: number | null }[];
  from: number;
  to: number;
  refLine?: number;
  trendStep: number;
}

function ReadingCard(p: ReadingProps) {
  const trend = trendOf(p.points, p.trendStep);
  return (
    <div className={`card reading ${p.level ? `lvl-${p.level}` : ''}`}>
      <div className="reading-head">
        <span className="label">{p.icon} {p.label}</span>
        {!p.fault && trend && (
          <span className={`trend ${trend}`} title={`Over the last 30 min: ${trend}`}>
            {trend === 'rising' ? <IconArrowUp size={14} /> : trend === 'falling' ? <IconArrowDown size={14} /> : <IconFlat size={14} />}
          </span>
        )}
      </div>
      <div className="value">
        {p.fault ? <span className="sensor-fail">Sensor fault</span> : p.value == null ? '–' : (
          <>
            {p.value.toFixed(p.decimals)}
            <small>{p.unit}</small>
          </>
        )}
      </div>
      <Sparkline points={p.points} from={p.from} to={p.to} color={p.color} refLine={p.refLine} />
      {p.note && <div className="note muted">{p.note}</div>}
    </div>
  );
}

/** Compares the latest value with the value ~30 min earlier. */
function trendOf(points: { t: number; v: number | null }[], step: number): 'rising' | 'falling' | 'steady' | null {
  const valid = points.filter((p) => p.v !== null) as { t: number; v: number }[];
  if (valid.length < 5) return null;
  const last = valid[valid.length - 1];
  const earlier = [...valid].reverse().find((p) => last.t - p.t >= 30 * 60_000);
  if (!earlier) return null;
  const diff = last.v - earlier.v;
  return diff > step ? 'rising' : diff < -step ? 'falling' : 'steady';
}

function FaultBanner({ status }: { status: Status }) {
  const ds = useData();
  const user = useUser();
  const [busy, setBusy] = useState<FaultCode | null>(null);
  const active = (Object.keys(status.faults ?? {}) as FaultCode[]).filter((f) => status.faults?.[f]);
  if (!active.length) return null;

  async function ack(fault: FaultCode) {
    setBusy(fault);
    try {
      await ds.sendCommand({ type: 'ACK_FAULT', payload: { fault } });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="banner bad" role="alert">
      <IconAlert />
      <div className="grow">
        <strong>{active.length === 1 ? 'Active fault – safe mode' : `${active.length} active faults – safe mode`}</strong>
        <ul className="faults">
          {active.map((f) => (
            <li key={f}>
              <span>
                <b>{FAULTS[f]?.label ?? f}.</b> <span className="muted-on-bad">Safe action: {FAULTS[f]?.action ?? '?'} · clears: {lowerFirst(FAULTS[f]?.clears ?? '?')}</span>
              </span>
              {FAULTS[f]?.manualAck && user?.role === 'operator' && (
                <button className="btn small" disabled={busy === f} onClick={() => ack(f)}>
                  {busy === f ? 'Sending…' : 'Acknowledge'}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const lowerFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

const DURATIONS = [10, 30, 60];
const DEVICE_META = {
  light: { title: 'Grow light', icon: <IconLight size={20} /> },
  fan: { title: 'Fan', icon: <IconFan size={20} /> },
  pump: { title: 'Water pump', icon: <IconPump size={20} /> },
} as const;

function DeviceCard({ device, status, settings, now }: { device: 'light' | 'fan' | 'pump'; status: Status; settings: Settings | null; now: number }) {
  const ds = useData();
  const user = useUser();
  const commands = useCommands(10);
  const [duration, setDuration] = useState(10);
  const [lastId, setLastId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const on = status[device];
  const override = device !== 'pump' ? status.overrides?.[device] : undefined;
  const canControl = user?.role === 'operator';
  const last = lastId ? commands?.find((c) => c.id === lastId) : undefined;
  const heatSafety = !!(status.faults?.DHT_FAIL || status.faults?.HIGH_TEMP);
  const pumpBlocked = !!(status.faults?.LOW_WATER || status.faults?.SOIL_FAIL || status.faults?.WATER_SENSOR_FAIL || status.faults?.PUMP_TIMEOUT);

  async function send(payload: ManualPayload) {
    setError(null);
    try {
      setLastId(await ds.sendCommand({ type: 'MANUAL', payload }));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  let mode: ReactNode = null;
  let detail = '';
  if (override) {
    mode = <span className="pill warn">Manual {override.state ? 'ON' : 'OFF'} · {fmtDuration(override.until - now)} left</span>;
  } else if ((device === 'light' || device === 'fan') && heatSafety) {
    mode = <span className="pill bad">Held {device === 'fan' ? 'ON' : 'OFF'} by safety</span>;
  } else if (device === 'pump' && pumpBlocked) {
    mode = <span className="pill bad">Blocked by fault</span>;
  } else {
    mode = <span className="pill">Automatic</span>;
  }
  if (settings) {
    if (device === 'light') detail = lightDetail(settings, now);
    if (device === 'fan') detail = `On at ${settings.fanOnTemp} °C, off at ${settings.fanOffTemp} °C`;
    if (device === 'pump') detail = `Waters below ${settings.soilThreshold} % · ${settings.pumpMaxRuntimeSec} s runs, at least ${settings.minWateringIntervalMin} min apart`;
  }

  return (
    <div className={`card device ${on ? 'is-on' : ''}`}>
      <div className="device-head">
        <span className={`device-icon ${on ? 'on' : ''}`}>{DEVICE_META[device].icon}</span>
        <span className="device-title">{DEVICE_META[device].title}</span>
        <span className={`state ${on ? 'on' : 'off'}`}>{on ? 'ON' : 'OFF'}</span>
      </div>
      <div className="device-mode">{mode}</div>
      <div className="note muted">{detail}</div>

      {canControl && (
        <div className="controls">
          {device === 'pump' ? (
            <button className="btn" onClick={() => send({ device: 'pump', action: 'RUN' })} disabled={pumpBlocked}
              title={pumpBlocked ? 'Blocked while a water or sensor fault is active' : undefined}>
              Water now
            </button>
          ) : (
            <>
              <div className="btn-group" role="group" aria-label={`${DEVICE_META[device].title} manual control`}>
                <button className="btn" onClick={() => send({ device, action: 'ON', durationMin: duration })}>On</button>
                <button className="btn" onClick={() => send({ device, action: 'OFF', durationMin: duration })}>Off</button>
              </div>
              <select value={duration} onChange={(e) => setDuration(Number(e.target.value))} aria-label="Override duration">
                {DURATIONS.map((d) => <option key={d} value={d}>for {d} min</option>)}
              </select>
              {override && <button className="btn ghost" onClick={() => send({ device, action: 'AUTO' })}>Back to auto</button>}
            </>
          )}
        </div>
      )}
      {(last || error) && (
        <div className="cmd-feedback" aria-live="polite">
          {last && <CommandStatusPill cmd={last} />}
          {error && <span className="error small">{error}</span>}
        </div>
      )}
    </div>
  );
}

function lightDetail(s: Settings, now: number): string {
  const minute = localMinuteOfDay(now);
  const onNow = lightScheduledOn(s, minute);
  const next = onNow ? s.lightOff : s.lightOn;
  const inMin = (toMinutes(next) - minute + 1440) % 1440 || 1440;
  return `${s.lightOn}–${s.lightOff} (${lightHours(s)} h) · schedule turns it ${onNow ? 'off' : 'on'} at ${next}, in ${fmtDuration(inMin * 60_000)}`;
}

function RecentCommands() {
  const commands = useCommands(5);
  if (!commands?.length) return null;
  return (
    <section>
      <div className="section-head">
        <h2>Recent commands</h2>
        <a href="#/activity" className="small">See all →</a>
      </div>
      <div className="card list">
        {commands.map((c) => (
          <div key={c.id} className="list-row">
            <span className="list-main">{describeCommand(c)}</span>
            <span className="muted small nowrap">{fmtDateTime(c.createdAt)}</span>
            <CommandStatusPill cmd={c} />
          </div>
        ))}
      </div>
    </section>
  );
}
