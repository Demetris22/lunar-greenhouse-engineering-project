import { SETTING_FIELDS } from './config';
import type { SettingKey, Settings } from './types';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export type SettingErrors = Partial<Record<SettingKey, string>>;

/** Checks one value against its type and allowed range. Returns an error message or null. */
export function checkField(key: SettingKey, value: unknown): string | null {
  const field = SETTING_FIELDS[key];
  if (!field) return 'Unknown setting';
  if (field.kind === 'time') {
    return typeof value === 'string' && TIME_RE.test(value) ? null : 'Use HH:MM (00:00–23:59)';
  }
  if (typeof value !== 'number' || Number.isNaN(value)) return 'Enter a number';
  if (value < field.min || value > field.max) return `Allowed ${field.min}–${field.max} ${field.unit}`;
  if (!isOnStep(value, field.step)) return field.step === 1 ? 'Whole numbers only' : `Steps of ${field.step}`;
  return null;
}

/** Validates a full settings object (current values merged with edits). Mirrors SPEC.md §3.3. */
export function validateSettings(s: Settings): SettingErrors {
  const errors: SettingErrors = {};

  for (const key of Object.keys(SETTING_FIELDS) as SettingKey[]) {
    const err = checkField(key, s[key]);
    if (err) errors[key] = err;
  }

  if (!errors.fanOnTemp && !errors.fanOffTemp && s.fanOffTemp >= s.fanOnTemp) {
    errors.fanOffTemp = 'Must be lower than the fan ON temperature';
  }
  if (!errors.lightOn && !errors.lightOff && s.lightOn === s.lightOff) {
    errors.lightOff = 'ON and OFF times cannot be the same';
  }
  return errors;
}

function isOnStep(value: number, step: number): boolean {
  const n = value / step;
  return Math.abs(n - Math.round(n)) < 1e-9;
}

/** Returns only the keys whose value differs from the current settings. */
export function diffSettings(current: Settings, draft: Settings): Partial<Record<SettingKey, string | number>> {
  const out: Partial<Record<SettingKey, string | number>> = {};
  for (const key of Object.keys(SETTING_FIELDS) as SettingKey[]) {
    if (draft[key] !== current[key]) out[key] = draft[key];
  }
  return out;
}

/** "HH:MM" → minutes since midnight */
export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Whether the light schedule says ON at a given local minute-of-day (handles crossing midnight). */
export function lightScheduledOn(s: Pick<Settings, 'lightOn' | 'lightOff'>, minuteOfDay: number): boolean {
  const on = toMinutes(s.lightOn);
  const off = toMinutes(s.lightOff);
  if (on < off) return minuteOfDay >= on && minuteOfDay < off;
  return minuteOfDay >= on || minuteOfDay < off;
}

/** Hours of light per day for a schedule. */
export function lightHours(s: Pick<Settings, 'lightOn' | 'lightOff'>): number {
  const diff = (toMinutes(s.lightOff) - toMinutes(s.lightOn) + 1440) % 1440;
  return diff / 60;
}
