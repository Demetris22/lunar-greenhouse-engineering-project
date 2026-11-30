import { useEffect, useState } from 'react';
import type { SimulatorControls } from '../data/source';

/** Test panel shown only in simulator mode – reproduces the fault and poor-link tests from the requirements. */
export function SimulatorPanel({ sim }: { sim: SimulatorControls }) {
  const [state, setState] = useState(sim.getState());
  const [open, setOpen] = useState(false);
  useEffect(() => sim.subscribe(() => setState(sim.getState())), [sim]);

  return (
    <div className={`sim ${open ? 'open' : ''}`}>
      <button className="sim-toggle" onClick={() => setOpen((o) => !o)}>
        Simulator {state.online ? '' : '· OFFLINE'} {open ? '▾' : '▸'}
      </button>
      {open && (
        <div className="sim-body">
          <p className="muted small">Pretend to be the greenhouse. This panel doesn't exist with the real ESP32.</p>
          <Toggle label="ESP32 online" on={state.online} set={(v) => sim.setOnline(v)}
            hint={!state.online ? `${state.bufferedReadings} readings buffered` : undefined} />
          <Toggle label="DHT22 failure" on={!!state.sensorFaults.DHT_FAIL} set={(v) => sim.setFault('DHT_FAIL', v)} />
          <Toggle label="Soil sensor failure" on={!!state.sensorFaults.SOIL_FAIL} set={(v) => sim.setFault('SOIL_FAIL', v)} />
          <Toggle label="Water sensor failure" on={!!state.sensorFaults.WATER_SENSOR_FAIL} set={(v) => sim.setFault('WATER_SENSOR_FAIL', v)} />
          <Toggle label="Water tank low" on={state.waterLow} set={(v) => sim.setWaterLow(v)} />
          <Toggle label="Heatwave (> 35 °C)" on={state.heatwave} set={(v) => sim.setHeatwave(v)} />
          <div className="sim-row">
            <span>Pump stuck on</span>
            <button className="btn small" onClick={() => sim.triggerPumpTimeout()}>Trigger</button>
          </div>
          <label className="sim-row">
            <span>Command delay</span>
            <select value={state.commandDelaySec} onChange={(e) => sim.setCommandDelaySec(Number(e.target.value))}>
              {[0, 10, 30, 60].map((s) => <option key={s} value={s}>{s} s</option>)}
            </select>
          </label>
        </div>
      )}
    </div>
  );
}

function Toggle({ label, on, set, hint }: { label: string; on: boolean; set: (v: boolean) => void; hint?: string }) {
  return (
    <label className="sim-row">
      <span>
        {label}
        {hint && <span className="muted small"> · {hint}</span>}
      </span>
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
    </label>
  );
}
