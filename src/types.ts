// Data contract shared with the ESP32 firmware. Mirrors SPEC.md §3 – keep them in sync.

export type FaultCode =
  | 'DHT_FAIL'
  | 'SOIL_FAIL'
  | 'WATER_SENSOR_FAIL'
  | 'LOW_WATER'
  | 'HIGH_TEMP'
  | 'PUMP_TIMEOUT';

export type WaterLevel = 'OK' | 'LOW';
export type Mode = 'NORMAL' | 'SAFE';
export type Device = 'fan' | 'light' | 'pump';

export interface Reading {
  ts: number | null; // UTC ms, null when the ESP32 had no valid time
  timeValid: boolean;
  temperature: number | null;
  humidity: number | null;
  soilMoisture: number | null;
  soilRaw: number | null;
  waterLevel: WaterLevel | null;
  fan: boolean;
  pump: boolean;
  light: boolean;
  mode: Mode;
  faultCount?: number;
}

export interface Override {
  state: boolean;
  until: number; // UTC ms
}

export interface Status extends Omit<Reading, 'faultCount'> {
  lastSeen: number; // server timestamp, UTC ms
  faults?: Partial<Record<FaultCode, boolean>>;
  overrides?: Partial<Record<'fan' | 'light', Override>>;
}

export interface Settings {
  lightOn: string; // "HH:MM", Cyprus local time
  lightOff: string;
  soilThreshold: number;
  fanOnTemp: number;
  fanOffTemp: number;
  pumpMaxRuntimeSec: number;
  minWateringIntervalMin: number;
  updatedAt?: number;
}

export type SettingKey = Exclude<keyof Settings, 'updatedAt'>;

export type ManualPayload =
  | { device: 'fan' | 'light'; action: 'ON' | 'OFF'; durationMin: number }
  | { device: 'fan' | 'light'; action: 'AUTO' }
  | { device: 'pump'; action: 'RUN' };

export type NewCommand =
  | { type: 'SET_SETTINGS'; payload: Partial<Record<SettingKey, string | number>> }
  | { type: 'MANUAL'; payload: ManualPayload }
  | { type: 'ACK_FAULT'; payload: { fault: FaultCode } };

export type CommandStatus = 'PENDING' | 'APPLIED' | 'REJECTED';

export type CommandRecord = NewCommand & {
  id: string;
  status: CommandStatus;
  createdBy: string;
  createdAt: number;
  reason?: string;
  handledAt?: number;
};

export interface FaultLogEntry {
  id: string;
  fault: FaultCode;
  startedAt: number;
  clearedAt: number | null;
  ackBy?: string | null;
}

export type Role = 'operator' | 'supervisor' | 'device';

export interface AppUser {
  uid: string;
  email: string;
  role: Role | null;
}
