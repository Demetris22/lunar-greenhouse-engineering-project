import type { FaultCode, SettingKey, Settings } from './types';

// Timing (SPEC.md §6)
export const STALE_AFTER_MS = 120_000;
export const OFFLINE_AFTER_MS = 10 * 60_000;
export const COMMAND_WAITING_HINT_MS = 30_000;
export const SITE_TIME_ZONE = 'Europe/Nicosia';

export const DEFAULT_SETTINGS: Settings = {
  lightOn: '07:00',
  lightOff: '21:00',
  soilThreshold: 35,
  fanOnTemp: 30,
  fanOffTemp: 28,
  pumpMaxRuntimeSec: 5,
  minWateringIntervalMin: 5,
};

interface NumberField {
  kind: 'number';
  min: number;
  max: number;
  step: number;
  unit: string;
}
interface TimeField {
  kind: 'time';
}

export const SETTING_FIELDS: Record<SettingKey, { label: string; help: string } & (NumberField | TimeField)> = {
  lightOn: { label: 'Light ON time', help: 'Cyprus local time', kind: 'time' },
  lightOff: { label: 'Light OFF time', help: 'Can be after midnight (e.g. 20:00 → 06:00)', kind: 'time' },
  soilThreshold: {
    label: 'Soil moisture threshold',
    help: 'Water when soil moisture drops below this',
    kind: 'number', min: 20, max: 60, step: 1, unit: '%',
  },
  fanOnTemp: { label: 'Fan ON temperature', help: 'Fan starts above this', kind: 'number', min: 25, max: 35, step: 0.5, unit: '°C' },
  fanOffTemp: { label: 'Fan OFF temperature', help: 'Must be lower than the ON temperature', kind: 'number', min: 23, max: 33, step: 0.5, unit: '°C' },
  pumpMaxRuntimeSec: { label: 'Pump maximum runtime', help: 'Length of one watering run', kind: 'number', min: 1, max: 10, step: 1, unit: 's' },
  minWateringIntervalMin: {
    label: 'Minimum watering interval',
    help: 'Wait at least this long between runs',
    kind: 'number', min: 5, max: 60, step: 1, unit: 'min',
  },
};

export const SETTING_ORDER: SettingKey[] = [
  'lightOn', 'lightOff', 'soilThreshold', 'fanOnTemp', 'fanOffTemp', 'pumpMaxRuntimeSec', 'minWateringIntervalMin',
];

export const FAULTS: Record<FaultCode, { label: string; action: string; clears: string; manualAck: boolean }> = {
  DHT_FAIL: { label: 'Temperature/humidity sensor not responding', action: 'Fan ON, light OFF', clears: 'When valid readings return', manualAck: false },
  SOIL_FAIL: { label: 'Soil moisture sensor failure', action: 'Pump OFF', clears: 'When valid readings return', manualAck: false },
  WATER_SENSOR_FAIL: { label: 'Water-level sensor failure', action: 'Pump OFF', clears: 'When valid readings return', manualAck: false },
  LOW_WATER: { label: 'Low water level', action: 'Pump OFF', clears: 'After refilling the tank', manualAck: false },
  HIGH_TEMP: { label: 'High temperature (above 35 °C)', action: 'Fan ON, light OFF', clears: 'Below 33 °C', manualAck: false },
  PUMP_TIMEOUT: { label: 'Pump exceeded maximum runtime', action: 'Pump OFF', clears: 'Needs acknowledgement', manualAck: true },
};

export const REJECT_REASONS: Record<string, string> = {
  OUT_OF_RANGE: 'A value is outside the allowed range',
  FAN_OFF_NOT_BELOW_ON: 'Fan OFF temperature must be lower than ON temperature',
  LIGHT_TIMES_EQUAL: 'Light ON and OFF times cannot be the same',
  UNKNOWN_FIELD: 'Unknown setting',
  UNKNOWN_COMMAND: 'Unknown command',
  LOW_WATER_LEVEL: 'Water level is low',
  SENSOR_FAULT: 'Blocked by an active sensor fault',
  SAFETY_LOCK: 'Blocked by a safety action',
  WATERING_TOO_SOON: 'Too soon after the last watering',
  NOT_ACTIVE: 'That fault is not active',
  EXPIRED: 'Command arrived too late (older than 5 minutes)',
};
