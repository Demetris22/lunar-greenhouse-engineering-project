# ESP32 Firmware – Handover

## For my partner (read this first)

The website and the cloud side are finished and online. The only thing missing is the real ESP32
firmware, and that's your part. Here's how to use this file:

1. You should have received **three files** from me:
   - this file (`FIRMWARE_HANDOVER.md`)
   - `SPEC.md` – the exact data format the website expects
   - `fake-esp32.mjs` – a working "fake ESP32" in JavaScript that already does everything the firmware has to do
2. Start a new ChatGPT chat and upload all three.
3. Paste the **"Instructions for ChatGPT"** section below as your first message.
4. Work through the milestones one at a time and test each one on the dashboard before moving on.

You don't need the website code – the website is already online and only talks to the ESP32 through Firebase.

What you need from me (I'll send these privately, **not** through GitHub):
- the Firebase **API key**
- the ESP32 account **password** (email: `esp32@lunar-greenhouse.app`)
- your own login for the dashboard

Dashboard: **https://lunar-greenhouse.web.app**

Important: while you test the real board, I must **not** run the fake ESP32 at the same time – tell me
when you start, otherwise both will write data and answer the same commands.

---

## Instructions for ChatGPT

You are helping me write the ESP32 firmware (Arduino framework, C++) for a university engineering
project: an automated chilli greenhouse prototype. My partner has already built the web dashboard
and the cloud backend. **Your job is to help me write firmware that talks to that existing backend
exactly as specified.** Do not redesign the data format, the database structure or the command
system – the website already depends on them.

### What already exists (don't rebuild any of this)

- **Firebase project** `lunar-greenhouse` with:
  - **Realtime Database** (not Firestore) at
    `https://lunar-greenhouse-default-rtdb.europe-west1.firebasedatabase.app`
  - **Authentication** with email/password. The ESP32 has its own account with role `device`.
  - **Security rules**: only the `device` account may write `greenhouse/status`, `readings`,
    `settings`, `faultLog`, and change a command from `PENDING` to `APPLIED`/`REJECTED`.
- **Web dashboard** (React, hosted on Firebase): shows live readings and data age, history charts,
  faults, lets operators change settings and send manual commands.
- **`SPEC.md`** (uploaded): the agreed interface. **It is the source of truth.** Every field name,
  unit, range, fault code, command type and rejection reason in the firmware must match it.
- **`fake-esp32.mjs`** (uploaded): a working simulation of the firmware in JavaScript, tested
  against the real Firebase project. Lines marked `FIRMWARE:` show what the real ESP32 must do at
  that point. **Use it as the reference implementation** – port its logic to C++, replacing the
  simulated sensors with real ones.

### Hardware

- ESP32-DevKitC
- DHT22 (temperature + humidity)
- Capacitive soil moisture sensor (analog, raw 0–4095 → % after calibration)
- Water level sensor (we treat it as OK / LOW using a threshold)
- 4-channel 5 V relay module → grow light, fan, water pump (one spare channel)

Ask me which GPIO pins I'm using before writing pin-specific code. Practical points to respect:
- Analog sensors must be on **ADC1 pins (GPIO 32–39)** – ADC2 doesn't work while Wi-Fi is on.
- Most 4-channel relay modules are **active-LOW**. Check with me. At boot, set the pin to the OFF
  level **before** `pinMode(OUTPUT)`, so nothing switches on during startup (SPEC: all actuators OFF
  until startup checks finish).
- DHT22 needs ≥ 2 s between reads; a failed read returns NaN → that is the `DHT_FAIL` fault.
- Never use long `delay()` in the main loop. Use `millis()` timers so control keeps running while
  Wi-Fi / Firebase are slow or down.
- The pump's maximum runtime must be enforced independently of the 5 s loop (its own `millis()`
  check every loop pass).

### How the firmware must behave (summary – details in SPEC.md)

- **The ESP32 is responsible for safety and must work without internet.** Control logic never waits
  for Firebase.
- **Every 5 s:** read sensors → detect faults → apply control (light schedule, fan hysteresis,
  pump on soil threshold, manual overrides, safe actions) → check commands.
- **Every 60 s:** write `greenhouse/status` (with `lastSeen` = server timestamp
  `{".sv":"timestamp"}`) and push one entry to `greenhouse/readings`.
- **Immediately** when a fault starts/clears or a command is applied: write `status`, and
  push/update `greenhouse/faultLog`.
- **Commands:** query `greenhouse/commands` where `status == "PENDING"`, validate, apply, then update
  that command with `status` (`APPLIED`/`REJECTED`), `reason` (if rejected) and `handledAt`. Never
  execute a command twice. Reject `MANUAL` commands older than 5 minutes with `EXPIRED`.
- **Settings:** stored in flash with the `Preferences` library (NVS), restored on boot, and written to
  `greenhouse/settings` on boot and after every change. Validate every value against SPEC §3.3 –
  including `fanOffTemp < fanOnTemp` and `lightOn != lightOff`.
- **Time:** NTP with the Cyprus time zone:
  `configTzTime("EET-2EEST,M3.5.0/3,M10.5.0/4", "pool.ntp.org");`
  Timestamps are UTC **milliseconds** (`time(nullptr) * 1000LL`). Without valid time:
  `ts: null`, `timeValid: false`. Light ON/OFF times are local Cyprus time and may cross midnight.
- **Offline:** keep up to 60 readings in RAM (oldest dropped first), upload them in batches of 10
  after reconnecting. Keep controlling the greenhouse the whole time.

### Firebase access from the ESP32

Use **one** of these – tell me which you choose and why, and check the code against the library's
**current** examples (APIs change between versions; don't rely on memory of older versions):

- **Option A – Mobizt `FirebaseClient` library** (Arduino Library Manager). It handles sign-in,
  token refresh and TLS. Note: the older "Firebase ESP Client" / "Firebase ESP32 Client" libraries are
  deprecated – don't use them.
- **Option B – plain REST with `HTTPClient` + `WiFiClientSecure` + ArduinoJson:**
  - sign in: `POST https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=API_KEY`
    with `{"email":..., "password":..., "returnSecureToken":true}` → `idToken` (valid 1 h) + `refreshToken`
  - refresh before expiry: `POST https://securetoken.googleapis.com/v1/token?key=API_KEY`
    (`grant_type=refresh_token&refresh_token=...`)
  - database: `<DB_URL>/greenhouse/status.json?auth=<idToken>` with `PUT` (replace), `POST` (push,
    returns the new key), `PATCH` (update) and `GET` with `orderBy="status"&equalTo="PENDING"`
    (URL-encode the quotes)
  - don't use `setInsecure()` in the final version – use the CA certificate bundle or a root CA.

Secrets go in a **`secrets.h`** file (Wi-Fi SSID/password, API key, database URL, ESP32 email and
password), kept separate from the rest of the code so it is never shared by accident (and listed in
`.gitignore` if the code ever goes into Git).

### Work in milestones – one at a time

Give me complete, compilable code for each milestone, explain what to check, and wait for me to
confirm it works before continuing.

1. **Setup:** Arduino IDE / PlatformIO, ESP32 board package, libraries, `secrets.h` template.
2. **Wi-Fi + NTP:** connect, auto-reconnect, print Cyprus local time and UTC ms to Serial.
3. **Sign in + fake status:** sign in as the device account and write `greenhouse/status` with fixed
   fake values every 60 s. ✅ Success = dashboard shows **Live**.
4. **Real sensors:** DHT22, soil (print raw values so we can calibrate %), water level.
   Push `readings` every 60 s.
5. **Relays + automatic control + settings:** light schedule, fan hysteresis, pump with max runtime
   and minimum interval; settings from NVS, published on boot.
6. **Commands:** `SET_SETTINGS`, then `MANUAL` (overrides with duration, pump RUN), then `ACK_FAULT`,
   with every rejection reason from SPEC §5.4.
7. **Faults:** all six fault codes, safe actions, `SAFE` mode, `faultLog`, manual acknowledgement for
   `PUMP_TIMEOUT`.
8. **Offline:** buffer + batch upload; verify control continues with the router unplugged.
9. **Tests** (needed for our report): stale warning after 120 s, 1 hour offline, invalid and repeated
   commands, each fault. Help me write down the result of each test.

### Rules for you (ChatGPT)

- `SPEC.md` wins. If something in it seems wrong or impossible on the ESP32, **say so and ask** –
  don't silently change field names, units or behaviour. Any spec change has to be agreed with my
  partner because the website depends on it.
- Match `fake-esp32.mjs` behaviour; when unsure how something should work, check what it does.
- Keep the code readable for a student report: clear function names, comments explaining *why*,
  split into a few files (e.g. `sensors`, `control`, `cloud`, `commands`) once it grows.
- Point out safety issues (mains voltage on relays, pump running dry, power supply sizing for the
  12 V light and 5 V pump/fan) when they come up.
- After each milestone, tell me exactly what I should see on the Serial monitor and on the dashboard.

### Status of the project (so you know where we are)

- ✅ Requirements, spec and database design agreed
- ✅ Firebase project, accounts, roles and security rules set up
- ✅ Dashboard built, tested with a simulator and with the fake ESP32 against the real Firebase
- ✅ Dashboard online at https://lunar-greenhouse.web.app
- ⏳ **ESP32 firmware – starting now (this chat)**
- ⏳ Calibration of soil moisture and water level with the real plant and soil
- ⏳ Full system tests and growth trial
