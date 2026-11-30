import { useEffect, useRef, useState } from 'react';
import { REJECT_REASONS } from '../config';
import { useCommands, useUser } from '../data';
import type { CommandRecord } from '../types';
import { describeCommand } from './common';
import { IconAlert, IconCheck } from './Icons';

interface Toast {
  id: string;
  ok: boolean;
  title: string;
  detail: string;
}

/**
 * Pops up a notice when the greenhouse answers one of *your* commands,
 * so you see the result even if you've moved to another page.
 */
export function CommandToasts() {
  const user = useUser();
  const commands = useCommands(20);
  const seenPending = useRef(new Set<string>());
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    if (!commands || !user) return;
    const fresh: Toast[] = [];
    for (const c of commands) {
      if (c.createdBy !== user.uid) continue;
      if (c.status === 'PENDING') seenPending.current.add(c.id);
      else if (seenPending.current.has(c.id)) {
        seenPending.current.delete(c.id);
        fresh.push(toToast(c));
      }
    }
    if (fresh.length) setToasts((t) => [...t, ...fresh].slice(-4));
  }, [commands, user]);

  useEffect(() => {
    if (!toasts.length) return;
    const timer = setTimeout(() => setToasts((t) => t.slice(1)), 6000);
    return () => clearTimeout(timer);
  }, [toasts]);

  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.ok ? 'ok' : 'bad'}`} role="status">
          {t.ok ? <IconCheck /> : <IconAlert />}
          <div>
            <b>{t.title}</b>
            <div className="small">{t.detail}</div>
          </div>
          <button className="toast-x" aria-label="Dismiss" onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}>×</button>
        </div>
      ))}
    </div>
  );
}

function toToast(c: CommandRecord): Toast {
  const ok = c.status === 'APPLIED';
  return {
    id: c.id,
    ok,
    title: ok ? 'Applied by the greenhouse' : 'Rejected by the greenhouse',
    detail: ok ? describeCommand(c) : `${describeCommand(c)} — ${REJECT_REASONS[c.reason ?? ''] ?? c.reason ?? 'no reason given'}`,
  };
}
