// @ts-check
/**
 * Fake ESP32 – behaves like the greenhouse firmware described in SPEC.md,
 * but runs on your PC and talks to the REAL Firebase project.
 *
 *   npm run fake-esp32
 *
 * Needs in .env (not committed):  ESP32_EMAIL=...  ESP32_PASSWORD=...
 * plus the VITE_FIREBASE_* values the website already uses.
 *
 * It is also a reference for the real firmware: every Firebase read/write the
 * ESP32 has to do is in here, in the same order (see "FIRMWARE:" comments).
 *
 * Keys while running:  w = water low   h = heatwave   d = DHT22 fail   s = soil sensor fail
 *                      p = pump stuck  o = go offline / back online   q = quit
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import {
  equalTo, get, getDatabase, goOffline, goOnline, limitToLast, onValue, orderByChild, push, query, ref, serverTimestamp, set, update,
} from 'firebase/database';

// ------------------------------------------------------------------ config
const env = process.env;
for (const k of ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_DATABASE_URL', 'ESP32_EMAIL', 'ESP32_PASSWORD']) {
  if (!env[k]) {
    console.error(`Missing ${k} in .env – see README ("Fake ESP32").`);
    process.exit(1);
  }
}

const TICK_MS = 5_000; // sensor read + control + command check (SPEC §6)
const UPLOAD_MS = 60_000; // status + readings upload
const BUFFER_MAX = 60; // offline buffer, 1 hour
const BATCH = 10; // upload batch size after reconnect
const MANUAL_EXPIRY_MS = 5 * 60_000;
const TZ = 'Europe/Nicosia';
const SETTINGS_FILE = new URL('./.fake-esp32-settings.json', import.meta.url); // stands in for NVS flash

const DEFAULTS = {
  lightOn: '07:00', lightOff: '21:00', soilThreshold: 35, fanOnTemp: 30, fanOffTemp: 28, pumpMaxRuntimeSec: 5, minWateringIntervalMin: 5,
};
/** @type {Record<string, {time?: true, min?: number, max?: number, step?: number}>} */
const LIMITS = {
  lightOn: { time: true }, lightOff: { time: true },
  soilThreshold: { min: 20, max: 60, step: 1 },
  fanOnTemp: { min: 25, max: 35, step: 0.5 },
  fanOffTemp: { min: 23, max: 33, step: 0.5 },
  pumpMaxRuntimeSec: { min: 1, max: 10, step: 1 },
  minWateringIntervalMin: { min: 5, max: 60, step: 1 },
};
const FAULT_CODES = ['DHT_FAIL', 'SOIL_FAIL', 'WATER_SENSOR_FAIL', 'LOW_WATER', 'HIGH_TEMP', 'PUMP_TIMEOUT'];

// ------------------------------------------------------------------ Firebase
const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL: env.VITE_FIREBASE_DATABASE_URL,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
});
const auth = getAuth(app);
const db = getDatabase(app);
const R = (/** @type {string} */ path) => ref(db, `greenhouse/${path}`);

let serverOffset = 0; // FIRMWARE: on the ESP32 this is NTP time instead
onValue(ref(db, '.info/serverTimeOffset'), (s) => { serverOffset = Number(s.val()) || 0; });
const now = () => Date.now() + serverOffset;

// ------------------------------------------------------------------ state
const world = { temperature: 26, humidity: 60, soil: 45, waterLow: false, heatwave: false, dhtFail: false, soilFail: false };
const esp = {
  online: true,
  settings: loadSettings(),
  fan: false, pump: false, light: false,
  pumpStartedAt: 0, lastWateringAt: 0,
  /** @type {Record<string, {state: boolean, until: number}>} */ overrides: {},
  /** @type {Record<string, true>} */ faults: {},
  /** @type {Record<string, string>} */ openFaultLog: {},
  /** @type {object[]} */ buffer: [],
  /** @type {Set<string>} */ handled: new Set(),
};

function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(readFileSync(SETTINGS_FILE, 'utf8')) };
  } catch {
    return { ...DEFAULTS };
  }
}
function saveSettings() {
  writeFileSync(SETTINGS_FILE, JSON.stringify(esp.settings, null, 2)); // FIRMWARE: Preferences / NVS
}

// ------------------------------------------------------------------ helpers
const clamp = (/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ hi) => Math.min(hi, Math.max(lo, v));
const r1 = (/** @type {number} */ v) => Math.round(v * 10) / 10;
const toMin = (/** @type {string} */ hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
function localMinute(/** @type {number} */ t) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t);
  return Number(p.find((x) => x.type === 'hour')?.value) * 60 + Number(p.find((x) => x.type === 'minute')?.value);
}
function lightScheduled(/** @type {number} */ t) {
  const m = localMinute(t), on = toMin(esp.settings.lightOn), off = toMin(esp.settings.lightOff);
  return on < off ? m >= on && m < off : m >= on || m < off;
}
/** Firebase rejects `undefined` values – drop them. */
const clean = (/** @type {any} */ o) => JSON.parse(JSON.stringify(o));
const time = () => new Date().toLocaleTimeString('en-GB');
const log = (/** @type {any[]} */ ...a) => console.log(`[${time()}]`, ...a);

// ------------------------------------------------------------------ sensors (simulated)
function readSensors() {
  // FIRMWARE: DHT22, analogRead(soil pin), digitalRead(water level pin)
  const t = now();
  const daily = 3.5 * Math.sin((2 * Math.PI * (localMinute(t) - 540)) / 1440);
  const target = 25 + daily + (esp.light ? 1.5 : 0) - (esp.fan ? 2 : 0) + (world.heatwave ? 12 : 0);
  world.temperature += (target - world.temperature) * 0.03 + (Math.random() - 0.5) * 0.15;
  world.humidity = clamp(world.humidity + (75 - (world.temperature - 20) * 1.2 - world.humidity) * 0.03 + (Math.random() - 0.5) * 0.4, 20, 95);
  world.soil = clamp(world.soil - 0.004 * (esp.light ? 1.3 : 0.8), 5, 95);
  const soilRaw = Math.round(3300 - world.soil * 22);
  return {
    temperature: world.dhtFail ? null : r1(world.temperature),
    humidity: world.dhtFail ? null : r1(world.humidity),
    soilMoisture: world.soilFail ? null : Math.round(world.soil),
    soilRaw: world.soilFail ? 4095 : soilRaw,
    waterLevel: world.waterLow ? 'LOW' : 'OK',
  };
}

// ------------------------------------------------------------------ control loop (SPEC §4)
/** @returns {boolean} whether the set of active faults changed */
function control(/** @type {ReturnType<typeof readSensors>} */ s, /** @type {number} */ t) {
  const before = Object.keys(esp.faults).sort().join();
  const f = esp.faults;
  const setF = (/** @type {string} */ code, /** @type {boolean} */ on) => { if (on) f[code] = true; else delete f[code]; };
  setF('DHT_FAIL', s.temperature === null);
  setF('SOIL_FAIL', s.soilMoisture === null);
  setF('WATER_SENSOR_FAIL', s.waterLevel === null);
  setF('LOW_WATER', s.waterLevel === 'LOW');
  if (s.temperature !== null) {
    if (s.temperature > 35) f.HIGH_TEMP = true;
    else if (s.temperature < 33) delete f.HIGH_TEMP;
  }
  for (const d of Object.keys(esp.overrides)) if (esp.overrides[d].until <= t) delete esp.overrides[d];

  const st = esp.settings;
  const heat = f.DHT_FAIL || f.HIGH_TEMP;
  let light = esp.overrides.light ? esp.overrides.light.state : lightScheduled(t);
  if (heat) light = false;
  let fan = esp.fan;
  if (s.temperature !== null) {
    if (s.temperature >= st.fanOnTemp) fan = true;
    else if (s.temperature <= st.fanOffTemp) fan = false;
  }
  if (esp.overrides.fan) fan = esp.overrides.fan.state;
  if (heat) fan = true;

  const pumpBlocked = f.SOIL_FAIL || f.WATER_SENSOR_FAIL || f.LOW_WATER || f.PUMP_TIMEOUT;
  if (pumpBlocked && esp.pump) stopPump();
  const intervalOk = t - esp.lastWateringAt >= st.minWateringIntervalMin * 60_000;
  if (!esp.pump && !pumpBlocked && intervalOk && s.soilMoisture !== null && s.soilMoisture < st.soilThreshold) startPump(t);

  esp.light = light;
  esp.fan = fan;
  // FIRMWARE: digitalWrite(relay pins) here
  return Object.keys(f).sort().join() !== before;
}

/** @type {NodeJS.Timeout | undefined} */
let pumpTimer;
function startPump(/** @type {number} */ t) {
  esp.pump = true;
  esp.pumpStartedAt = t;
  esp.lastWateringAt = t;
  log('💧 pump ON');
  // FIRMWARE: time this independently of the 5 s loop (millis() check or a hardware timer)
  pumpTimer = setTimeout(stopPump, esp.settings.pumpMaxRuntimeSec * 1000);
}
function stopPump() {
  if (!esp.pump) return;
  clearTimeout(pumpTimer);
  world.soil += ((now() - esp.pumpStartedAt) / 1000) * 1.6;
  esp.pump = false;
  log('💧 pump OFF');
  writeStatus().catch(report);
}

// ------------------------------------------------------------------ Firebase writes
function snapshot(/** @type {number} */ t) {
  return {
    ts: t, timeValid: true, ...readSensorsCached,
    fan: esp.fan, pump: esp.pump, light: esp.light,
    mode: Object.keys(esp.faults).length ? 'SAFE' : 'NORMAL',
  };
}
/** @type {ReturnType<typeof readSensors>} */
let readSensorsCached = readSensors();

async function writeStatus() {
  if (!esp.online) return;
  // FIRMWARE: set greenhouse/status, lastSeen = {".sv": "timestamp"}
  await set(R('status'), clean({
    ...snapshot(now()),
    lastSeen: serverTimestamp(),
    faults: esp.faults,
    overrides: Object.keys(esp.overrides).length ? esp.overrides : undefined,
  }));
}

async function writeSettings() {
  await set(R('settings'), { ...esp.settings, updatedAt: serverTimestamp() });
}

async function syncFaultLog(/** @type {number} */ t, /** @type {string | null} */ ackBy = null) {
  if (!esp.online) return; // simple version: faults that start and end while offline aren't logged
  for (const code of FAULT_CODES) {
    const active = !!esp.faults[code];
    const id = esp.openFaultLog[code];
    if (active && !id) {
      const node = push(R('faultLog'));
      esp.openFaultLog[code] = /** @type {string} */ (node.key);
      await set(node, { fault: code, startedAt: t, clearedAt: null, ackBy: null });
      log(`⚠ fault started: ${code}`);
    } else if (!active && id) {
      await update(R(`faultLog/${id}`), clean({ clearedAt: t, ackBy: code === 'PUMP_TIMEOUT' ? ackBy : undefined }));
      delete esp.openFaultLog[code];
      log(`✓ fault cleared: ${code}`);
    }
  }
}

async function uploadReading() {
  const reading = { ...snapshot(now()), faultCount: Object.keys(esp.faults).length };
  if (!esp.online) {
    esp.buffer.push(reading);
    if (esp.buffer.length > BUFFER_MAX) esp.buffer.shift(); // oldest dropped first
    log(`offline – buffered reading (${esp.buffer.length}/${BUFFER_MAX})`);
    return;
  }
  // FIRMWARE: push greenhouse/readings
  await push(R('readings'), clean(reading));
  await writeStatus();
  log(`↑ uploaded  ${reading.temperature ?? '–'} °C  ${reading.humidity ?? '–'} %  soil ${reading.soilMoisture ?? '–'} %  water ${reading.waterLevel}  ` +
    `light ${on(reading.light)} fan ${on(reading.fan)} pump ${on(reading.pump)}  ${reading.mode}`);
}
const on = (/** @type {boolean} */ b) => (b ? 'ON' : 'off');

async function flushBuffer() {
  while (esp.online && esp.buffer.length) {
    const batch = esp.buffer.splice(0, BATCH);
    // FIRMWARE: one multi-path update per batch keeps it to a single request
    /** @type {Record<string, object>} */
    const updates = {};
    for (const r of batch) updates[/** @type {string} */ (push(R('readings')).key)] = clean(r);
    await update(R('readings'), updates);
    log(`↑ uploaded ${batch.length} buffered readings (${esp.buffer.length} left)`);
  }
}

async function closeStaleFaultLog() {
  const snap = await get(query(R('faultLog'), limitToLast(50)));
  /** @type {Record<string, null | number>} */
  const updates = {};
  snap.forEach((child) => {
    if (child.val().clearedAt == null) updates[`${child.key}/clearedAt`] = now();
  });
  if (Object.keys(updates).length) {
    await update(R('faultLog'), updates);
    log(`closed ${Object.keys(updates).length} fault-log entr${Object.keys(updates).length === 1 ? 'y' : 'ies'} left open by a previous run`);
  }
}

// ------------------------------------------------------------------ commands (SPEC §5)
async function checkCommands() {
  if (!esp.online) return;
  // FIRMWARE: GET greenhouse/commands?orderBy="status"&equalTo="PENDING"
  const snap = await get(query(R('commands'), orderByChild('status'), equalTo('PENDING')));
  if (!snap.exists()) return;
  const t = now();
  /** @type {[string, any][]} */
  const cmds = Object.entries(snap.val()).sort((a, b) => (a[1].createdAt ?? 0) - (b[1].createdAt ?? 0));
  let changed = false;
  for (const [id, cmd] of cmds) {
    if (esp.handled.has(id)) continue; // never execute twice
    esp.handled.add(id);
    const res = handleCommand(cmd, t);
    await update(R(`commands/${id}`), clean({
      status: res.ok ? 'APPLIED' : 'REJECTED', reason: res.ok ? undefined : res.reason, handledAt: t,
    }));
    log(`${res.ok ? '✓ APPLIED ' : '✗ REJECTED'} ${cmd.type} ${JSON.stringify(cmd.payload)}${res.ok ? '' : `  (${res.reason})`}`);
    if (res.ok && cmd.type === 'ACK_FAULT') await syncFaultLog(t, cmd.createdBy);
    changed = true;
  }
  if (changed) {
    control(readSensorsCached, t);
    await syncFaultLog(t);
    await writeStatus();
  }
}

/** @returns {{ok: true} | {ok: false, reason: string}} */
function handleCommand(/** @type {any} */ cmd, /** @type {number} */ t) {
  const p = cmd.payload ?? {};
  if (cmd.type === 'SET_SETTINGS') {
    for (const [k, v] of Object.entries(p)) {
      const lim = LIMITS[k];
      if (!lim) return { ok: false, reason: 'UNKNOWN_FIELD' };
      if (lim.time ? !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))
        : typeof v !== 'number' || v < /** @type {number} */ (lim.min) || v > /** @type {number} */ (lim.max)
          || Math.abs(v / /** @type {number} */ (lim.step) - Math.round(v / /** @type {number} */ (lim.step))) > 1e-9) {
        return { ok: false, reason: 'OUT_OF_RANGE' };
      }
    }
    const merged = { ...esp.settings, ...p };
    if (merged.fanOffTemp >= merged.fanOnTemp) return { ok: false, reason: 'FAN_OFF_NOT_BELOW_ON' };
    if (merged.lightOn === merged.lightOff) return { ok: false, reason: 'LIGHT_TIMES_EQUAL' };
    esp.settings = merged;
    saveSettings();
    writeSettings().catch(report);
    return { ok: true };
  }
  if (cmd.type === 'MANUAL') {
    if (t - (cmd.createdAt ?? 0) > MANUAL_EXPIRY_MS) return { ok: false, reason: 'EXPIRED' };
    const f = esp.faults;
    if (p.device === 'pump') {
      if (p.action !== 'RUN') return { ok: false, reason: 'UNKNOWN_FIELD' };
      if (f.LOW_WATER) return { ok: false, reason: 'LOW_WATER_LEVEL' };
      if (f.SOIL_FAIL || f.WATER_SENSOR_FAIL) return { ok: false, reason: 'SENSOR_FAULT' };
      if (f.PUMP_TIMEOUT) return { ok: false, reason: 'SAFETY_LOCK' };
      if (esp.pump || t - esp.lastWateringAt < esp.settings.minWateringIntervalMin * 60_000) return { ok: false, reason: 'WATERING_TOO_SOON' };
      startPump(t);
      return { ok: true };
    }
    if (p.device !== 'fan' && p.device !== 'light') return { ok: false, reason: 'UNKNOWN_FIELD' };
    if (p.action === 'AUTO') {
      delete esp.overrides[p.device];
      return { ok: true };
    }
    if (p.action !== 'ON' && p.action !== 'OFF') return { ok: false, reason: 'UNKNOWN_FIELD' };
    if (!Number.isInteger(p.durationMin) || p.durationMin < 1 || p.durationMin > 60) return { ok: false, reason: 'OUT_OF_RANGE' };
    const heat = f.DHT_FAIL || f.HIGH_TEMP;
    if (heat && ((p.device === 'fan' && p.action === 'OFF') || (p.device === 'light' && p.action === 'ON'))) return { ok: false, reason: 'SAFETY_LOCK' };
    esp.overrides[p.device] = { state: p.action === 'ON', until: t + p.durationMin * 60_000 };
    return { ok: true };
  }
  if (cmd.type === 'ACK_FAULT') {
    if (p.fault !== 'PUMP_TIMEOUT') return { ok: false, reason: 'UNKNOWN_FIELD' };
    if (!esp.faults.PUMP_TIMEOUT) return { ok: false, reason: 'NOT_ACTIVE' };
    delete esp.faults.PUMP_TIMEOUT;
    return { ok: true };
  }
  return { ok: false, reason: 'UNKNOWN_COMMAND' };
}

// ------------------------------------------------------------------ main loop
let busy = false;
async function tick() {
  if (busy) return; // don't overlap if Firebase is slow
  busy = true;
  try {
    const t = now();
    readSensorsCached = readSensors();
    if (control(readSensorsCached, t)) {
      await syncFaultLog(t);
      await writeStatus(); // immediately on fault change (SPEC §3.1)
    }
    await checkCommands();
  } catch (e) {
    report(e);
  } finally {
    busy = false;
  }
}

function report(/** @type {any} */ e) {
  log('ERROR', e?.code ?? '', e?.message ?? e);
  if (String(e?.message).includes('PERMISSION_DENIED')) {
    log('→ Check that this account has users/<uid>/role = "device" and that database.rules.json is published.');
  }
}

async function main() {
  log(`signing in as ${env.ESP32_EMAIL} …`);
  const cred = await signInWithEmailAndPassword(auth, /** @type {string} */ (env.ESP32_EMAIL), /** @type {string} */ (env.ESP32_PASSWORD));
  log(`signed in (uid ${cred.user.uid})`);

  await closeStaleFaultLog(); // FIRMWARE: after a reboot, close fault entries left open by the previous run
  await writeSettings(); // FIRMWARE: on boot, publish the settings restored from NVS
  log('settings published:', JSON.stringify(esp.settings));
  readSensorsCached = readSensors();
  control(readSensorsCached, now());
  await uploadReading();

  setInterval(tick, TICK_MS);
  setInterval(() => uploadReading().catch(report), UPLOAD_MS);
  log('running – keys: w water-low  h heatwave  d DHT-fail  s soil-fail  p pump-stuck  o offline  q quit');
}

// ------------------------------------------------------------------ keyboard (test controls)
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (/** @type {string} */ key) => {
    switch (key.toLowerCase()) {
      case 'w': world.waterLow = !world.waterLow; log(`water tank ${world.waterLow ? 'LOW' : 'refilled'}`); break;
      case 'h': world.heatwave = !world.heatwave; if (world.heatwave) world.temperature = 36; log(`heatwave ${world.heatwave ? 'ON' : 'off'}`); break;
      case 'd': world.dhtFail = !world.dhtFail; log(`DHT22 ${world.dhtFail ? 'unplugged' : 'reconnected'}`); break;
      case 's': world.soilFail = !world.soilFail; log(`soil sensor ${world.soilFail ? 'unplugged' : 'reconnected'}`); break;
      case 'p':
        esp.faults.PUMP_TIMEOUT = true; stopPump(); log('pump stuck → PUMP_TIMEOUT');
        syncFaultLog(now()).then(writeStatus).catch(report);
        return;
      case 'o':
        esp.online = !esp.online;
        if (esp.online) {
          goOnline(db);
          log('back ONLINE');
          syncFaultLog(now()).then(writeStatus).then(flushBuffer).catch(report);
        } else {
          goOffline(db);
          log('OFFLINE – controlling locally, buffering readings');
        }
        return;
      case 'q': case '\u0003':
        log('bye');
        process.exit(0);
    }
    tick();
  });
}

main().catch((e) => {
  report(e);
  if (e?.code === 'auth/invalid-credential') log('→ ESP32_EMAIL / ESP32_PASSWORD in .env don\'t match the ESP32 account in Firebase.');
  process.exit(1);
});
