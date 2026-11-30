/**
 * In-browser simulator that behaves like the ESP32 described in SPEC.md.
 * Lets the dashboard be built and demonstrated before the hardware exists:
 * sensor values, control logic, faults, command handling, outages and offline buffering.
 */
import { DEFAULT_SETTINGS, FAULTS, SETTING_FIELDS } from '../config';
import { localMinuteOfDay } from '../lib/time';
import type {
  AppUser, CommandRecord, FaultCode, FaultLogEntry, ManualPayload, NewCommand, Reading, Role, SettingKey, Settings, Status,
} from '../types';
import { checkField, lightScheduledOn } from '../validation';
import type { DataSource, SimulatorControls, SimulatorState, Unsubscribe } from './source';

const TICK_MS = 5_000;
const UPLOAD_MS = 60_000;
const HISTORY_HOURS = 48;
const BUFFER_MAX = 60;
const MANUAL_EXPIRY_MS = 5 * 60_000;

type SensorFault = 'DHT_FAIL' | 'SOIL_FAIL' | 'WATER_SENSOR_FAIL';

// ---------------------------------------------------------------- tiny event emitter
type Topic = 'status' | 'settings' | 'readings' | 'commands' | 'faultLog' | 'auth' | 'sim';
const listeners = new Map<Topic, Set<() => void>>();
function on(topic: Topic, fn: () => void): Unsubscribe {
  if (!listeners.has(topic)) listeners.set(topic, new Set());
  listeners.get(topic)!.add(fn);
  return () => listeners.get(topic)!.delete(fn);
}
function emit(...topics: Topic[]) {
  for (const t of topics) listeners.get(t)?.forEach((fn) => fn());
}

// ---------------------------------------------------------------- simulated world
const world = {
  temperature: 25,
  humidity: 60,
  soil: 48,
  waterLow: false,
  heatwave: false,
  sensorFaults: {} as Partial<Record<SensorFault, boolean>>,
};

// ---------------------------------------------------------------- simulated ESP32
const esp = {
  online: true,
  settings: { ...DEFAULT_SETTINGS } as Settings,
  fan: false,
  pump: false,
  light: false,
  pumpStartedAt: 0,
  lastWateringAt: 0,
  manualPumpRequest: false,
  overrides: {} as Partial<Record<'fan' | 'light', { state: boolean; until: number }>>,
  faults: {} as Partial<Record<FaultCode, boolean>>,
  openFaultLogIds: {} as Partial<Record<FaultCode, string>>,
  buffer: [] as Reading[],
  commandDelaySec: 0,
};

// ---------------------------------------------------------------- "cloud database"
const db = {
  status: null as Status | null,
  settings: null as Settings | null,
  readings: [] as Reading[],
  commands: [] as CommandRecord[],
  faultLog: [] as FaultLogEntry[],
};

let idCounter = 0;
const newId = () => `-M${Date.now().toString(36)}${(idCounter++).toString(36).padStart(4, '0')}`;
const now = () => Date.now();

// ---------------------------------------------------------------- physics
function targetTemperature(t: number): number {
  const minute = localMinuteOfDay(t);
  const daily = 3.5 * Math.sin((2 * Math.PI * (minute - 9 * 60)) / 1440); // peak mid-afternoon
  return 25 + daily + (esp.light ? 1.5 : 0) - (esp.fan ? 2 : 0) + (world.heatwave ? 12 : 0);
}

function stepPhysics(t: number, dtSec: number) {
  const k = 1 - Math.exp(-dtSec / 300);
  world.temperature += (targetTemperature(t) - world.temperature) * k + (Math.random() - 0.5) * 0.15;
  const targetHum = 75 - (world.temperature - 20) * 1.2 - (esp.fan ? 4 : 0);
  world.humidity += (targetHum - world.humidity) * k + (Math.random() - 0.5) * 0.4;
  world.humidity = clamp(world.humidity, 20, 95);
  const dryRate = 0.045 * (1 + (world.temperature - 25) / 20) * (esp.light ? 1.3 : 0.8);
  world.soil = clamp(world.soil - (dryRate * dtSec) / 60, 5, 95);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round1 = (v: number) => Math.round(v * 10) / 10;

function readSensors() {
  const dht = !world.sensorFaults.DHT_FAIL;
  const soilOk = !world.sensorFaults.SOIL_FAIL;
  const waterOk = !world.sensorFaults.WATER_SENSOR_FAIL;
  const soilRaw = Math.round(3300 - world.soil * 22 + (Math.random() - 0.5) * 20);
  return {
    temperature: dht ? round1(world.temperature) : null,
    humidity: dht ? round1(world.humidity) : null,
    soilMoisture: soilOk ? Math.round(world.soil) : null,
    soilRaw: soilOk ? soilRaw : 4095,
    waterLevel: waterOk ? (world.waterLow ? 'LOW' : 'OK') : null,
  } as const;
}

// ---------------------------------------------------------------- control loop (runs every 5 s)
function controlStep(t: number, live: boolean): boolean {
  const s = readSensors();
  const before = JSON.stringify(esp.faults);
  const f = esp.faults;

  f.DHT_FAIL = s.temperature === null || undefined;
  f.SOIL_FAIL = s.soilMoisture === null || undefined;
  f.WATER_SENSOR_FAIL = s.waterLevel === null || undefined;
  f.LOW_WATER = s.waterLevel === 'LOW' || undefined;
  if (s.temperature !== null) {
    if (s.temperature > 35) f.HIGH_TEMP = true;
    else if (s.temperature < 33) f.HIGH_TEMP = undefined;
  }
  for (const k of Object.keys(f) as FaultCode[]) if (!f[k]) delete f[k];

  // expire overrides
  for (const d of ['fan', 'light'] as const) {
    const o = esp.overrides[d];
    if (o && o.until <= t) delete esp.overrides[d];
  }

  const st = esp.settings;
  const heatSafety = f.DHT_FAIL || f.HIGH_TEMP;

  // light
  let light = lightScheduledOn(st, localMinuteOfDay(t));
  if (esp.overrides.light) light = esp.overrides.light.state;
  if (heatSafety) light = false;

  // fan (hysteresis)
  let fan = esp.fan;
  if (s.temperature !== null) {
    if (s.temperature >= st.fanOnTemp) fan = true;
    else if (s.temperature <= st.fanOffTemp) fan = false;
  }
  if (esp.overrides.fan) fan = esp.overrides.fan.state;
  if (heatSafety) fan = true;

  // pump
  const pumpBlocked = f.SOIL_FAIL || f.WATER_SENSOR_FAIL || f.LOW_WATER || f.PUMP_TIMEOUT;
  if (pumpBlocked) stopPump();
  const intervalOk = t - esp.lastWateringAt >= st.minWateringIntervalMin * 60_000;
  const wantsWater = (s.soilMoisture !== null && s.soilMoisture < st.soilThreshold) || esp.manualPumpRequest;
  if (!esp.pump && !pumpBlocked && intervalOk && wantsWater) {
    esp.manualPumpRequest = false;
    if (live) startPump(t);
    else {
      world.soil += st.pumpMaxRuntimeSec * 1.6;
      esp.lastWateringAt = t;
    }
  }

  esp.light = light;
  esp.fan = fan;
  return JSON.stringify(esp.faults) !== before;
}

let pumpTimer: ReturnType<typeof setTimeout> | undefined;
function startPump(t: number) {
  esp.pump = true;
  esp.pumpStartedAt = t;
  esp.lastWateringAt = t;
  clearTimeout(pumpTimer);
  pumpTimer = setTimeout(() => {
    if (!esp.pump) return;
    stopPump();
    publishStatus();
  }, esp.settings.pumpMaxRuntimeSec * 1000);
}
function stopPump() {
  if (esp.pump) world.soil += ((now() - esp.pumpStartedAt) / 1000) * 1.6;
  esp.pump = false;
  clearTimeout(pumpTimer);
}

function syncFaultLog(t: number) {
  for (const code of Object.keys(FAULTS) as FaultCode[]) {
    const active = !!esp.faults[code];
    const openId = esp.openFaultLogIds[code];
    if (active && !openId) {
      const id = newId();
      db.faultLog.unshift({ id, fault: code, startedAt: t, clearedAt: null, ackBy: null });
      esp.openFaultLogIds[code] = id;
    } else if (!active && openId) {
      const entry = db.faultLog.find((e) => e.id === openId);
      if (entry) entry.clearedAt = t;
      delete esp.openFaultLogIds[code];
    }
  }
}

function makeReading(t: number): Reading {
  const s = readSensors();
  return {
    ts: t,
    timeValid: true,
    ...s,
    fan: esp.fan,
    pump: esp.pump,
    light: esp.light,
    mode: Object.keys(esp.faults).length ? 'SAFE' : 'NORMAL',
    faultCount: Object.keys(esp.faults).length,
  };
}

function publishStatus() {
  if (!esp.online) return;
  const t = now();
  const { faultCount: _ignored, ...r } = makeReading(t);
  db.status = {
    ...r,
    lastSeen: t,
    faults: { ...esp.faults },
    overrides: Object.keys(esp.overrides).length ? structuredClone(esp.overrides) : undefined,
  };
  emit('status');
}

function publishSettings() {
  esp.settings.updatedAt = now();
  db.settings = { ...esp.settings };
  emit('settings');
}

// ---------------------------------------------------------------- command handling (SPEC.md §5)
function handleCommand(cmd: CommandRecord, t: number): { ok: true } | { ok: false; reason: string } {
  switch (cmd.type) {
    case 'SET_SETTINGS': {
      const payload = cmd.payload ?? {};
      for (const [k, v] of Object.entries(payload)) {
        if (!(k in SETTING_FIELDS)) return { ok: false, reason: 'UNKNOWN_FIELD' };
        if (checkField(k as SettingKey, v)) return { ok: false, reason: 'OUT_OF_RANGE' };
      }
      const merged = { ...esp.settings, ...payload } as Settings;
      if (merged.fanOffTemp >= merged.fanOnTemp) return { ok: false, reason: 'FAN_OFF_NOT_BELOW_ON' };
      if (merged.lightOn === merged.lightOff) return { ok: false, reason: 'LIGHT_TIMES_EQUAL' };
      esp.settings = merged;
      publishSettings();
      return { ok: true };
    }
    case 'MANUAL': {
      if (t - cmd.createdAt > MANUAL_EXPIRY_MS) return { ok: false, reason: 'EXPIRED' };
      return handleManual(cmd.payload, t);
    }
    case 'ACK_FAULT': {
      const code = cmd.payload?.fault;
      if (!code || !FAULTS[code]?.manualAck) return { ok: false, reason: 'UNKNOWN_FIELD' };
      if (!esp.faults[code]) return { ok: false, reason: 'NOT_ACTIVE' };
      delete esp.faults[code];
      syncFaultLog(t);
      const entry = db.faultLog.find((e) => e.fault === code && e.ackBy == null && e.clearedAt === t);
      if (entry) entry.ackBy = cmd.createdBy;
      return { ok: true };
    }
    default:
      return { ok: false, reason: 'UNKNOWN_COMMAND' };
  }
}

function handleManual(p: ManualPayload, t: number): { ok: true } | { ok: false; reason: string } {
  const f = esp.faults;
  if (p.device === 'pump') {
    if (p.action !== 'RUN') return { ok: false, reason: 'UNKNOWN_FIELD' };
    if (f.LOW_WATER) return { ok: false, reason: 'LOW_WATER_LEVEL' };
    if (f.SOIL_FAIL || f.WATER_SENSOR_FAIL) return { ok: false, reason: 'SENSOR_FAULT' };
    if (f.PUMP_TIMEOUT) return { ok: false, reason: 'SAFETY_LOCK' };
    if (esp.pump || t - esp.lastWateringAt < esp.settings.minWateringIntervalMin * 60_000) {
      return { ok: false, reason: 'WATERING_TOO_SOON' };
    }
    startPump(t);
    return { ok: true };
  }
  if (p.device !== 'fan' && p.device !== 'light') return { ok: false, reason: 'UNKNOWN_FIELD' };
  if (p.action === 'AUTO') {
    delete esp.overrides[p.device];
    return { ok: true };
  }
  if (p.action !== 'ON' && p.action !== 'OFF') return { ok: false, reason: 'UNKNOWN_FIELD' };
  const dur = p.durationMin;
  if (!Number.isInteger(dur) || dur < 1 || dur > 60) return { ok: false, reason: 'OUT_OF_RANGE' };
  const heatSafety = f.DHT_FAIL || f.HIGH_TEMP;
  if (heatSafety && ((p.device === 'fan' && p.action === 'OFF') || (p.device === 'light' && p.action === 'ON'))) {
    return { ok: false, reason: 'SAFETY_LOCK' };
  }
  esp.overrides[p.device] = { state: p.action === 'ON', until: t + dur * 60_000 };
  return { ok: true };
}

function processCommands(t: number): boolean {
  let changed = false;
  for (const cmd of db.commands) {
    if (cmd.status !== 'PENDING') continue;
    if (t - cmd.createdAt < esp.commandDelaySec * 1000) continue;
    const res = handleCommand(cmd, t);
    cmd.status = res.ok ? 'APPLIED' : 'REJECTED';
    if (!res.ok) cmd.reason = res.reason;
    cmd.handledAt = t;
    changed = true;
  }
  if (changed) {
    db.commands = [...db.commands];
    emit('commands');
  }
  return changed;
}

// ---------------------------------------------------------------- main loops
let lastUpload = 0;
function tick() {
  const t = now();
  stepPhysics(t, TICK_MS / 1000);
  const faultsChanged = controlStep(t, true);
  if (faultsChanged) {
    syncFaultLog(t);
    if (esp.online) emit('faultLog');
  }
  const commandsChanged = esp.online && processCommands(t);
  if (commandsChanged) {
    controlStep(t, true);
    syncFaultLog(t);
    emit('faultLog');
  }

  if (t - lastUpload >= UPLOAD_MS) {
    lastUpload = t;
    const r = makeReading(t);
    if (esp.online) {
      db.readings.push(r);
      emit('readings');
      publishStatus();
    } else {
      esp.buffer.push(r);
      if (esp.buffer.length > BUFFER_MAX) esp.buffer.shift();
      emit('sim');
    }
  } else if (faultsChanged || commandsChanged) {
    publishStatus();
  }
}

function flushBuffer() {
  if (!esp.online || esp.buffer.length === 0) return;
  const batch = esp.buffer.splice(0, 10);
  db.readings.push(...batch);
  db.readings.sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0));
  emit('readings', 'sim');
  if (esp.buffer.length) setTimeout(flushBuffer, 800);
}

// ---------------------------------------------------------------- seed history so charts aren't empty
function seed() {
  const end = now();
  let t = end - HISTORY_HOURS * 3600_000;
  world.temperature = targetTemperature(t);
  esp.lastWateringAt = t - 3600_000;
  // a refill event + a settings change in the past, for realistic logs
  const lowStart = end - 20 * 3600_000;
  const lowEnd = lowStart + 95 * 60_000;
  while (t < end - UPLOAD_MS) {
    world.waterLow = t >= lowStart && t < lowEnd;
    stepPhysics(t, 60);
    if (controlStep(t, false)) syncFaultLog(t);
    db.readings.push(makeReading(t));
    t += UPLOAD_MS;
  }
  world.waterLow = false;
  controlStep(t, false);
  syncFaultLog(t);

  const cmdTime = end - 30 * 3600_000;
  db.commands.push(
    {
      id: newId(), type: 'SET_SETTINGS', payload: { lightOn: '07:00', lightOff: '21:00' },
      status: 'APPLIED', createdBy: 'demo-operator', createdAt: cmdTime, handledAt: cmdTime + 4000,
    },
    {
      id: newId(), type: 'MANUAL', payload: { device: 'pump', action: 'RUN' },
      status: 'REJECTED', reason: 'LOW_WATER_LEVEL', createdBy: 'demo-operator',
      createdAt: lowStart + 10 * 60_000, handledAt: lowStart + 10 * 60_000 + 3000,
    },
  );
  db.commands.sort((a, b) => b.createdAt - a.createdAt);
  db.faultLog.sort((a, b) => b.startedAt - a.startedAt);

  publishSettings();
  lastUpload = end;
  db.readings.push(makeReading(end));
  publishStatus();
}

let started = false;
function start() {
  if (started) return;
  started = true;
  seed();
  setInterval(tick, TICK_MS);
}

// ---------------------------------------------------------------- simulator controls (test panel)
const simulator: SimulatorControls = {
  getState(): SimulatorState {
    return {
      online: esp.online,
      bufferedReadings: esp.buffer.length,
      sensorFaults: { ...world.sensorFaults },
      waterLow: world.waterLow,
      heatwave: world.heatwave,
      commandDelaySec: esp.commandDelaySec,
    };
  },
  subscribe: (cb) => on('sim', cb),
  setOnline(online) {
    esp.online = online;
    emit('sim');
    if (online) {
      publishStatus();
      emit('faultLog', 'commands');
      flushBuffer();
    }
  },
  setFault(fault, active) {
    world.sensorFaults[fault] = active || undefined;
    emit('sim');
    tick();
  },
  setWaterLow(low) {
    world.waterLow = low;
    emit('sim');
    tick();
  },
  setHeatwave(onOff) {
    world.heatwave = onOff;
    if (onOff) world.temperature = Math.max(world.temperature, 36);
    emit('sim');
    tick();
  },
  triggerPumpTimeout() {
    esp.faults.PUMP_TIMEOUT = true;
    stopPump();
    syncFaultLog(now());
    publishStatus();
    if (esp.online) emit('faultLog');
  },
  setCommandDelaySec(sec) {
    esp.commandDelaySec = sec;
    emit('sim');
  },
};

// ---------------------------------------------------------------- auth (fake)
const SESSION_KEY = 'greenhouse-mock-user';
let user: AppUser | null = loadUser();
function loadUser(): AppUser | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as AppUser) : null;
  } catch {
    return null;
  }
}
function saveUser(u: AppUser | null) {
  try {
    if (u) sessionStorage.setItem(SESSION_KEY, JSON.stringify(u));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage unavailable – keep in memory only */
  }
}

// ---------------------------------------------------------------- DataSource
export function createMockSource(): DataSource {
  start();
  return {
    kind: 'mock',
    simulator,

    onAuthChange(cb) {
      cb(user);
      return on('auth', () => cb(user));
    },
    async signIn(email) {
      const role: Role = email.toLowerCase().startsWith('supervisor') ? 'supervisor' : 'operator';
      user = { uid: `mock-${role}`, email, role };
      saveUser(user);
      emit('auth');
    },
    async signOut() {
      user = null;
      saveUser(null);
      emit('auth');
    },

    subscribeStatus(cb) {
      cb(db.status);
      return on('status', () => cb(db.status));
    },
    subscribeSettings(cb) {
      cb(db.settings);
      return on('settings', () => cb(db.settings));
    },
    subscribeReadings(sinceMs, cb) {
      const send = () => cb(db.readings.filter((r) => r.ts !== null && r.ts >= sinceMs));
      send();
      return on('readings', send);
    },
    subscribeCommands(limit, cb) {
      const send = () => cb(db.commands.slice(0, limit));
      send();
      return on('commands', send);
    },
    subscribeFaultLog(limit, cb) {
      const send = () => cb(db.faultLog.slice(0, limit).map((e) => ({ ...e })));
      send();
      return on('faultLog', send);
    },

    async sendCommand(cmd: NewCommand) {
      if (!user || user.role !== 'operator') throw new Error('Only operators can send commands');
      const record = {
        ...cmd, id: newId(), status: 'PENDING', createdBy: user.uid, createdAt: now(),
      } as CommandRecord;
      db.commands = [record, ...db.commands];
      emit('commands');
      return record.id;
    },

    serverNow: now,
  };
}
