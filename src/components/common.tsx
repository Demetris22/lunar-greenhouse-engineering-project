import { COMMAND_WAITING_HINT_MS, FAULTS, OFFLINE_AFTER_MS, REJECT_REASONS, SETTING_FIELDS, STALE_AFTER_MS } from '../config';
import { useNow } from '../data';
import { fmtAge, fmtDuration } from '../lib/time';
import type { CommandRecord, SettingKey, Status } from '../types';

export type Link = 'live' | 'stale' | 'offline' | 'unknown';

export function linkState(status: Status | null | undefined, now: number): Link {
  if (!status?.lastSeen) return 'unknown';
  const age = now - status.lastSeen;
  if (age > OFFLINE_AFTER_MS) return 'offline';
  if (age > STALE_AFTER_MS) return 'stale';
  return 'live';
}

export function LinkBadge({ status }: { status: Status | null | undefined }) {
  const now = useNow();
  const state = linkState(status, now);
  const text = {
    live: 'Live',
    stale: 'Data delayed',
    offline: 'Greenhouse offline',
    unknown: 'No data yet',
  }[state];
  return (
    <span className={`badge link-${state}`} title={status?.lastSeen ? `Last contact ${fmtAge(now - status.lastSeen)}` : undefined}>
      <i /> {text}
      {status?.lastSeen && state !== 'live' ? ` · ${fmtAge(now - status.lastSeen)}` : ''}
    </span>
  );
}

export function CommandStatusPill({ cmd }: { cmd: CommandRecord }) {
  const now = useNow();
  if (cmd.status === 'PENDING') {
    const waiting = now - cmd.createdAt > COMMAND_WAITING_HINT_MS;
    return (
      <span className="pill pending" title="Waiting for the greenhouse to pick this up">
        {waiting ? `Waiting · ${fmtDuration(now - cmd.createdAt)}` : 'Sending…'}
      </span>
    );
  }
  if (cmd.status === 'APPLIED') return <span className="pill ok">Applied</span>;
  return (
    <span className="pill bad" title={cmd.reason}>
      Rejected{cmd.reason ? ` · ${REJECT_REASONS[cmd.reason] ?? cmd.reason}` : ''}
    </span>
  );
}

export function describeCommand(cmd: CommandRecord): string {
  switch (cmd.type) {
    case 'SET_SETTINGS':
      return `Settings: ${Object.entries(cmd.payload ?? {}).map(([k, v]) => {
        const f = SETTING_FIELDS[k as SettingKey];
        if (!f) return `${k} → ${v}`;
        return `${f.label.toLowerCase()} → ${v}${f.kind === 'number' ? ` ${f.unit}` : ''}`;
      }).join(', ')}`;
    case 'MANUAL': {
      const p = cmd.payload;
      if (p.device === 'pump') return 'Water now (one pump run)';
      if (p.action === 'AUTO') return `${cap(p.device)}: back to automatic`;
      return `${cap(p.device)} ${p.action} for ${p.durationMin} min`;
    }
    case 'ACK_FAULT':
      return `Acknowledge: ${FAULTS[cmd.payload.fault]?.label.toLowerCase() ?? cmd.payload.fault}`;
    default:
      return 'Unknown command';
  }
}

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function Loading({ what = 'Loading' }: { what?: string }) {
  return <div className="muted loading">{what}…</div>;
}
