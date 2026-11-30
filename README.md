# Chilli Greenhouse – Web Dashboard

Monitoring and control dashboard for the ECE400 chilli greenhouse prototype.
React + TypeScript + Vite, with Firebase Realtime Database as the link to the ESP32.

**`SPEC.md` is the agreement with the ESP32 firmware** – read that first.

## Run it

Needs Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open the address Vite prints (usually http://localhost:5173).

By default it runs in **simulator mode**: a fake ESP32 runs inside the browser,
so everything works without hardware or Firebase. Sign in with any email/password
(an email starting with `supervisor` gives the view-only role).

The **Simulator** panel (bottom right) lets you test the requirements:

| Test | How |
|---|---|
| Stale data warning after 120 s (SS0005) | Untick *ESP32 online*, wait 2 min |
| Offline buffering + upload in batches (UR0012, SS0006) | Go offline for a few minutes, then back online – see *History → Periods without data* |
| Faults and safe actions (UR0009) | Tick a sensor failure, low water or heatwave |
| Manual-acknowledge fault | *Pump stuck on → Trigger*, then *Acknowledge* on the Overview |
| Rejected commands (UR0013) | Low water + *Water now*; or fan OFF ≥ fan ON in Settings |
| Slow link | *Command delay* 30–60 s |

## Pages

- **Overview** – live readings with their age, active faults, devices with manual override, recent commands
- **History** – temperature, humidity and soil moisture charts, device on/off timeline, offline gaps, CSV export
- **Settings** – the 7 settings from the spec, validated before sending; shows *pending → applied/rejected*
- **Activity** – full command log and fault log

## Connecting to Firebase

1. Create a project at https://console.firebase.google.com
2. **Build → Realtime Database → Create database** (region: europe-west1).
3. **Build → Authentication → Sign-in method → Email/Password → Enable.**
4. **Authentication → Users → Add user** for each person, plus one for the ESP32.
5. In **Realtime Database → Data**, add each account's role (copy the UID from the Users list):
   ```
   users/<uid>/role = "operator"     (you and your partner)
   users/<uid>/role = "supervisor"   (view only, e.g. your supervisor)
   users/<uid>/role = "device"       (the ESP32 account)
   ```
6. **Realtime Database → Rules**: paste the contents of `database.rules.json` → Publish.
7. **Project settings → Your apps → Add web app**, then copy `.env.example` to `.env` and fill it in:
   ```
   VITE_DATA_SOURCE=firebase
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=...
   VITE_FIREBASE_DATABASE_URL=https://<project>-default-rtdb.europe-west1.firebasedatabase.app
   VITE_FIREBASE_PROJECT_ID=...
   VITE_FIREBASE_APP_ID=...
   ```
8. Restart `npm run dev`.

Until the ESP32 writes `greenhouse/status` and `greenhouse/settings`, the dashboard will say
there's no data yet. You can paste the example JSON from `SPEC.md` into the console to test.

## Fake ESP32 (test the real Firebase without hardware)

`tools/fake-esp32.mjs` behaves like the firmware in `SPEC.md` – it signs in with the ESP32 account,
uploads readings, handles commands from the dashboard and logs faults – but runs on your PC.

1. Add the ESP32 account to `.env` (this file is not committed):
   ```
   ESP32_EMAIL=esp32@...
   ESP32_PASSWORD=...
   ```
2. Run it in a second terminal while the dashboard is open:
   ```bash
   npm run fake-esp32
   ```
3. Keys while it runs: `w` water low · `h` heatwave · `d` DHT22 fail · `s` soil sensor fail ·
   `p` pump stuck · `o` offline/online · `q` quit.

The `FIRMWARE:` comments in the script mark what the real ESP32 code has to do at each step.
Only run one fake ESP32 (or the real board) at a time.

## Deploy

```bash
npm run build          # output in dist/
```

Either Firebase Hosting (`npm i -g firebase-tools`, `firebase login`, `firebase init hosting` → keep the
existing `firebase.json`, `firebase deploy`) or Vercel (framework: Vite, add the `VITE_` variables in the
Vercel project settings).

## Code layout

```
src/
  types.ts           data contract – mirrors SPEC.md
  config.ts          limits, defaults, fault descriptions, timings
  validation.ts      settings validation (same rules the ESP32 applies)
  data/
    source.ts        DataSource interface
    mock.ts          simulated ESP32 (control loop, faults, commands, offline buffer)
    firebase.ts      real backend
    index.ts         picks mock/firebase, React hooks
  pages/             Overview, History, Settings, Activity, Login
  components/        chart, simulator panel, shared bits
```

`npm run typecheck` runs the TypeScript checker.
