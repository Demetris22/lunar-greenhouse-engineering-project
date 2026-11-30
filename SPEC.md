# Chilli Greenhouse – Shared Interface Spec (v1.0)

This is the agreement between the **ESP32 firmware** (hardware developer) and the
**web dashboard** (Demetris). Both sides build against this document. If something
needs to change, update this file first and tell the other person.

Values marked *(proposed)* are starting points that will be tuned after testing
with the real plant and soil.

---

## 1. Overall architecture

```
Website / Dashboard  ⇄  Firebase Realtime Database  ⇄  ESP32  →  relays (pump, fan, light)
                                                          ↑
                                                       sensors (DHT22, soil, water level)
```

- The **ESP32 is responsible for safety and control**. The greenhouse must keep
  working with no internet.
- The **website** is for monitoring, changing settings and manual control. It never
  talks to the ESP32 directly; everything goes through Firebase.
- The website **does not change firmware**. It only changes settings and sends
  commands (UN0005, UR0013).

---

## 2. Time

| Item | Rule |
|---|---|
| Reading timestamps (`ts`) | UTC, **milliseconds since 1970** (JavaScript style). Obtained via NTP. |
| No valid time yet | `ts: null`, `timeValid: false`. Never invent a time. |
| `lastSeen` | Written with Firebase **server timestamp** (`{".sv": "timestamp"}`), so it does not depend on the ESP32 clock. |
| Light ON/OFF times | **Cyprus local time** (`Europe/Nicosia`), `"HH:MM"` 24 h. ESP32 handles summer time, e.g. `configTzTime("EET-2EEST,M3.5.0/3,M10.5.0/4", "pool.ntp.org")`. |
| Schedule across midnight | Allowed. If `lightOff < lightOn` (e.g. 20:00 → 06:00) the light is ON from `lightOn` until `lightOff` the next day. `lightOn == lightOff` is rejected. |

---

## 3. Database structure

All data lives under one root node: `greenhouse/`.

```
greenhouse/
  status/                 ← latest snapshot (ESP32 writes)
  readings/{pushId}/      ← history (ESP32 writes)
  settings/               ← settings currently in use (ESP32 writes ONLY)
  commands/{pushId}/      ← requests from the website (website creates, ESP32 answers)
  faultLog/{pushId}/      ← fault history (ESP32 writes)
users/{uid}/role          ← "operator" | "supervisor" | "device" (set by hand in Firebase console)
```

### 3.1 `greenhouse/status` – written every 60 s **and immediately** when a fault starts/clears or a command is applied

```json
{
  "ts": 1764500000000,
  "timeValid": true,
  "lastSeen": {".sv": "timestamp"},
  "temperature": 26.4,
  "humidity": 61.2,
  "soilMoisture": 42,
  "soilRaw": 2310,
  "waterLevel": "OK",
  "fan": false,
  "pump": false,
  "light": true,
  "mode": "NORMAL",
  "faults": { "LOW_WATER": true },
  "overrides": {
    "fan":   { "state": true, "until": 1764500600000 }
  }
}
```

| Field | Type | Notes |
|---|---|---|
| `temperature` | number °C or `null` | DHT22, range −40…80. `null` if sensor failed. |
| `humidity` | number %RH or `null` | 0…100. `null` if sensor failed. |
| `soilMoisture` | integer % or `null` | 0…100 after calibration. `null` until calibrated or on failure. |
| `soilRaw` | integer or `null` | Raw ADC 0…4095. Always sent – used for calibration. |
| `waterLevel` | `"OK"` / `"LOW"` / `null` | `null` on sensor failure. |
| `fan`, `pump`, `light` | boolean | **Commanded** relay state (no feedback sensors). |
| `mode` | `"NORMAL"` / `"SAFE"` | `SAFE` while any fault is active. |
| `faults` | object | Only **active** faults, each `true`. Empty / missing = no faults. |
| `overrides` | object, optional | Active manual overrides (see §5.2). Omit when none. |

### 3.2 `greenhouse/readings/{pushId}` – one per 60 s

Same fields as `status` **except** `lastSeen`, `faults` (use `faultCount`, an integer) and `overrides`.
Offline readings are buffered (max 60 = 1 hour, oldest dropped first) and uploaded
in **batches of 10** after reconnecting. The `ts` is the time of measurement, not of upload.

Readings with `timeValid: false` are stored with `ts: null`; the dashboard does not chart them.

### 3.3 `greenhouse/settings` – written by the ESP32 on boot and after every applied change

```json
{
  "lightOn": "07:00",
  "lightOff": "21:00",
  "soilThreshold": 35,
  "fanOnTemp": 30,
  "fanOffTemp": 28,
  "pumpMaxRuntimeSec": 5,
  "minWateringIntervalMin": 5,
  "updatedAt": {".sv": "timestamp"}
}
```

| Setting | Key | Default | Allowed |
|---|---|---|---|
| Light ON time | `lightOn` | 07:00 | 00:00–23:59 |
| Light OFF time | `lightOff` | 21:00 | 00:00–23:59, ≠ `lightOn` |
| Soil moisture threshold | `soilThreshold` | 35 % | 20–60 (integer) |
| Fan ON temperature | `fanOnTemp` | 30 °C | 25–35 (step 0.5) |
| Fan OFF temperature | `fanOffTemp` | 28 °C | 23–33 (step 0.5), **must be < `fanOnTemp`** |
| Pump max runtime | `pumpMaxRuntimeSec` | 5 s | 1–10 (integer) |
| Min. watering interval | `minWateringIntervalMin` | 5 min | 5–60 (integer) |

Settings are stored in ESP32 flash (Preferences / NVS) and restored after power loss.
The ESP32 validates every value even though the website validates too.

### 3.4 `greenhouse/commands/{pushId}`

The **push ID is the command ID** (unique, created by Firebase).

Created by the website:

```json
{
  "type": "SET_SETTINGS",
  "payload": { "fanOnTemp": 31, "fanOffTemp": 29 },
  "status": "PENDING",
  "createdBy": "<uid>",
  "createdAt": {".sv": "timestamp"}
}
```

Answered by the ESP32 (updates the same node):

```json
{ "status": "REJECTED", "reason": "LOW_WATER_LEVEL", "handledAt": 1764500012000 }
```

Rules:
- The ESP32 checks for `status == "PENDING"` commands **every 5 s**
  (query `orderByChild("status").equalTo("PENDING")`).
- A command is executed **at most once**: anything not `PENDING` is ignored.
- `MANUAL` commands older than **5 minutes** (by `createdAt`) are rejected with `EXPIRED`
  – a pump command queued during an outage must not run an hour later.
  `SET_SETTINGS` and `ACK_FAULT` do not expire.

### 3.5 `greenhouse/faultLog/{pushId}`

```json
{ "fault": "PUMP_TIMEOUT", "startedAt": 1764500000000, "clearedAt": null, "ackBy": null }
```

`clearedAt` is filled in when the fault clears. `ackBy` = uid that acknowledged (PUMP_TIMEOUT only).

---

## 4. Faults

| Code | Meaning | Safe action | Clears |
|---|---|---|---|
| `DHT_FAIL` | DHT22 not responding / invalid | Fan ON, light OFF | Automatically when valid readings return |
| `SOIL_FAIL` | Soil sensor invalid | Pump OFF | Automatically when valid readings return |
| `WATER_SENSOR_FAIL` | Water-level sensor invalid | Pump OFF | Automatically when valid readings return |
| `LOW_WATER` | Tank low | Pump OFF | Automatically after refilling |
| `HIGH_TEMP` | Temperature > 35 °C | Fan ON, light OFF | Automatically below 33 °C |
| `PUMP_TIMEOUT` | Pump exceeded max runtime | Pump OFF | **Manual** – `ACK_FAULT` command |
| *(offline)* | Wi-Fi / cloud lost | Continue local control | Detected by the **website** (see §6) |

The ESP32 cannot report "Wi-Fi lost" while it is offline, so the website detects it from `lastSeen`.

---

## 5. Commands

### 5.1 `SET_SETTINGS`
`payload` = any subset of the settings in §3.3. Validated as a whole (e.g. new `fanOffTemp`
is compared to the new **or** current `fanOnTemp`). All-or-nothing: if one value is bad, nothing changes.

### 5.2 `MANUAL` *(proposed)*

| payload | Effect |
|---|---|
| `{ "device": "fan" \| "light", "action": "ON" \| "OFF", "durationMin": 10 }` | Forces the device for `durationMin` (1–60, default 10), then automatic control resumes. Shown in `status.overrides`. |
| `{ "device": "fan" \| "light", "action": "AUTO" }` | Cancels the override immediately. |
| `{ "device": "pump", "action": "RUN" }` | One watering run of `pumpMaxRuntimeSec`. Ignores the soil threshold but **not** safety (low water, sensor faults) or `minWateringIntervalMin`. |

Safety always wins: e.g. fan OFF override is ignored while `HIGH_TEMP` or `DHT_FAIL` is active.

### 5.3 `ACK_FAULT`
`payload = { "fault": "PUMP_TIMEOUT" }`. Clears a manual-acknowledge fault.

### 5.4 Rejection reasons

| `reason` | When |
|---|---|
| `OUT_OF_RANGE` | A value is outside the allowed range |
| `FAN_OFF_NOT_BELOW_ON` | `fanOffTemp >= fanOnTemp` |
| `LIGHT_TIMES_EQUAL` | `lightOn == lightOff` |
| `UNKNOWN_FIELD` / `UNKNOWN_COMMAND` | Not in this spec |
| `LOW_WATER_LEVEL` | Pump requested while water is LOW |
| `SENSOR_FAULT` | Action blocked by an active sensor fault |
| `SAFETY_LOCK` | Override would break a safe action (e.g. fan OFF during HIGH_TEMP) |
| `WATERING_TOO_SOON` | Inside `minWateringIntervalMin` |
| `NOT_ACTIVE` | `ACK_FAULT` for a fault that isn't active |
| `EXPIRED` | `MANUAL` command older than 5 minutes |

---

## 6. Timing

| Operation | Frequency |
|---|---|
| Sensor read + control loop | every 5 s (pump max runtime timed independently) |
| Command check | every 5 s |
| `status` + `readings` upload | every 60 s, `status` also immediately on fault / command |
| Offline buffer | 60 readings (1 h), batches of 10 on reconnect |
| Website: "stale" warning | `lastSeen` older than **120 s** (SS0005) |
| Website: "offline" | `lastSeen` older than **10 min** |
| Website: command "waiting" hint | `PENDING` for more than 30 s |

---

## 7. Accounts & security

- Users are created by hand in **Firebase Authentication** (email + password).
- Role in `users/{uid}/role`, set by hand in the console:
  - `operator` – view everything, send commands.
  - `supervisor` – view only (matches the UML use-case "Remote supervisor").
  - `device` – the ESP32's own account; the only one allowed to write status, readings,
    settings, faultLog and command results.
- ESP32 credentials (Wi-Fi, Firebase API key, device email/password) live in a
  `secrets.h` file that is **not** committed to Git.
- All traffic uses HTTPS. Rules are in `database.rules.json`.

---

## 8. Checklist for the ESP32 side

- [ ] Sign in with the `device` account
- [ ] NTP + `Europe/Nicosia` time zone for the light schedule
- [ ] Write `settings` on boot (from NVS, or defaults)
- [ ] Every 5 s: read sensors → faults → control → check `PENDING` commands
- [ ] Every 60 s: write `status` (with server-timestamp `lastSeen`) and push a `readings` entry
- [ ] On fault start/clear: write `status` immediately and update `faultLog`
- [ ] Offline buffer of 60, upload in batches of 10
- [ ] Answer every command with `APPLIED` / `REJECTED` + `reason` + `handledAt`
