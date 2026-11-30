import { SITE_TIME_ZONE } from '../config';

const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: SITE_TIME_ZONE, hour: '2-digit', minute: '2-digit' });
const timeSecFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: SITE_TIME_ZONE, hour: '2-digit', minute: '2-digit', second: '2-digit',
});
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: SITE_TIME_ZONE, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
});

const dayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: SITE_TIME_ZONE, weekday: 'short', day: 'numeric', month: 'short' });

export const fmtTime = (ms: number) => timeFmt.format(ms);
export const fmtDay = (ms: number) => dayFmt.format(ms);
export const fmtTimeSec = (ms: number) => timeSecFmt.format(ms);
export const fmtDateTime = (ms: number) => dateTimeFmt.format(ms);

/** "12 s ago", "4 min ago", "2 h ago" */
export function fmtAge(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.floor(h / 24)} days ago`;
}

export function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** Minute of day in Cyprus local time. */
export function localMinuteOfDay(ms: number): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: SITE_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(ms);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return h * 60 + m;
}
