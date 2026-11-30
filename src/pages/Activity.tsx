import { CommandStatusPill, describeCommand, Loading } from '../components/common';
import { FAULTS } from '../config';
import { useCommands, useFaultLog, useNow } from '../data';
import { fmtDateTime, fmtDuration } from '../lib/time';

export function Activity() {
  const commands = useCommands(50);
  const faults = useFaultLog(50);
  const now = useNow(5000);

  return (
    <div className="stack">
      <section>
        <div className="section-head"><h2>Commands</h2><span className="muted small">Last 50</span></div>
        {!commands ? <Loading /> : commands.length === 0 ? <div className="card empty muted">No commands yet.</div> : (
          <div className="card table-wrap">
            <table>
              <thead>
                <tr><th>Sent</th><th>Command</th><th>By</th><th>Result</th><th>Took</th></tr>
              </thead>
              <tbody>
                {commands.map((c) => (
                  <tr key={c.id}>
                    <td className="nowrap">{fmtDateTime(c.createdAt)}</td>
                    <td>{describeCommand(c)}</td>
                    <td className="muted small">{c.createdBy}</td>
                    <td><CommandStatusPill cmd={c} /></td>
                    <td className="nowrap muted">{c.handledAt ? fmtDuration(c.handledAt - c.createdAt) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <div className="section-head"><h2>Fault log</h2><span className="muted small">Last 50</span></div>
        {!faults ? <Loading /> : faults.length === 0 ? <div className="card empty muted">No faults recorded.</div> : (
          <div className="card table-wrap">
            <table>
              <thead>
                <tr><th>Started</th><th>Fault</th><th>Safe action</th><th>Cleared</th><th>Duration</th></tr>
              </thead>
              <tbody>
                {faults.map((f) => (
                  <tr key={f.id} className={f.clearedAt ? '' : 'row-active'}>
                    <td className="nowrap">{fmtDateTime(f.startedAt)}</td>
                    <td>{FAULTS[f.fault]?.label ?? f.fault}</td>
                    <td className="muted">{FAULTS[f.fault]?.action ?? '–'}</td>
                    <td className="nowrap">
                      {f.clearedAt ? fmtDateTime(f.clearedAt) : <span className="pill bad">Active</span>}
                      {f.ackBy && <span className="muted small"> · ack by {f.ackBy}</span>}
                    </td>
                    <td className="nowrap muted">{fmtDuration((f.clearedAt ?? now) - f.startedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
