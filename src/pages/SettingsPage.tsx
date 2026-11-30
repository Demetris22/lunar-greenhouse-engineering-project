import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CommandStatusPill, Loading } from '../components/common';
import { DEFAULT_SETTINGS, SETTING_FIELDS, SETTING_ORDER } from '../config';
import { useCommands, useData, useSettings, useUser } from '../data';
import { fmtDateTime } from '../lib/time';
import type { SettingKey, Settings } from '../types';
import { diffSettings, lightHours, validateSettings } from '../validation';

export function SettingsPage() {
  const ds = useData();
  const user = useUser();
  const current = useSettings();
  const commands = useCommands(20);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [raw, setRaw] = useState<Partial<Record<SettingKey, string>>>({});
  const [lastId, setLastId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  const readOnly = user?.role !== 'operator';
  const pending = commands?.filter((c) => c.type === 'SET_SETTINGS' && c.status === 'PENDING') ?? [];
  const last = lastId ? commands?.find((c) => c.id === lastId) : undefined;

  // Start editing from the applied settings; keep the user's edits while they type.
  useEffect(() => {
    if (current && !draft) setDraft({ ...current });
  }, [current, draft]);

  const errors = useMemo(() => (draft ? validateSettings(draft) : {}), [draft]);
  const changes = useMemo(() => (current && draft ? diffSettings(current, draft) : {}), [current, draft]);
  const changedKeys = Object.keys(changes) as SettingKey[];
  const hasErrors = Object.keys(errors).length > 0;

  if (current === undefined) return <Loading />;
  if (current === null || !draft) {
    return <div className="card empty muted">The ESP32 hasn't reported its settings yet.</div>;
  }

  function update(key: SettingKey, value: string) {
    const field = SETTING_FIELDS[key];
    setRaw((r) => ({ ...r, [key]: value }));
    setDraft((d) => d && { ...d, [key]: field.kind === 'number' ? (value === '' ? NaN : Number(value)) : value });
  }

  function reset() {
    setDraft({ ...current! });
    setRaw({});
    setError(null);
    setReviewing(false);
  }

  function restoreDefaults() {
    setDraft((d) => ({ ...DEFAULT_SETTINGS, updatedAt: d?.updatedAt }));
    setRaw({});
    setReviewing(false);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (hasErrors || !changedKeys.length) return;
    if (!reviewing) {
      setReviewing(true);
      return;
    }
    setSending(true);
    setError(null);
    try {
      const id = await ds.sendCommand({ type: 'SET_SETTINGS', payload: changes });
      setLastId(id);
      setRaw({});
      setReviewing(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  // When the ESP32 applies or rejects our command, resync the form to what's really in use.
  const settled = last && last.status !== 'PENDING';
  const waiting = last?.status === 'PENDING';
  const draftMatchesApplied = changedKeys.length === 0;

  return (
    <form className="stack" onSubmit={submit}>
      <div className="section-head">
        <h2>Settings</h2>
        <span className="muted small">
          In use on the ESP32 since {current.updatedAt ? fmtDateTime(current.updatedAt) : '–'}
        </span>
      </div>

      {readOnly && <div className="banner info">You are signed in as a <b>{user?.role ?? 'viewer'}</b> – settings are view-only.</div>}
      {pending.length > 0 && !last && (
        <div className="banner warn">
          {pending.length} settings change{pending.length > 1 ? 's are' : ' is'} waiting for the greenhouse to pick {pending.length > 1 ? 'them' : 'it'} up.
        </div>
      )}

      <div className="card">
        <div className="settings-grid">
          {SETTING_ORDER.map((key) => {
            const f = SETTING_FIELDS[key];
            const changed = changedKeys.includes(key);
            return (
              <label key={key} className={`field ${errors[key] ? 'has-error' : ''} ${changed ? 'changed' : ''}`}>
                <span className="field-label">{f.label}</span>
                <span className="field-input">
                  <input
                    type={f.kind === 'time' ? 'time' : 'number'}
                    value={raw[key] ?? String(draft[key])}
                    min={f.kind === 'number' ? f.min : undefined}
                    max={f.kind === 'number' ? f.max : undefined}
                    step={f.kind === 'number' ? f.step : undefined}
                    disabled={readOnly || reviewing || waiting}
                    onChange={(e) => update(key, e.target.value)}
                  />
                  {f.kind === 'number' && <span className="unit">{f.unit}</span>}
                </span>
                <span className="field-help">
                  {errors[key] ? <span className="error">{errors[key]}</span> : (
                    <>
                      {f.help}
                      {f.kind === 'number' && ` · ${f.min}–${f.max}`}
                      {changed && <span className="was"> · now {String(current[key])}</span>}
                    </>
                  )}
                </span>
              </label>
            );
          })}
        </div>
        {!errors.lightOn && !errors.lightOff && (
          <p className="muted small">Light schedule gives {lightHours(draft)} h of light per day.</p>
        )}
      </div>

      {!readOnly && reviewing && (
        <div className="card review" role="region" aria-label="Review changes">
          <h3>Send these changes to the greenhouse?</h3>
          <table className="review-table">
            <tbody>
              {changedKeys.map((k) => {
                const f = SETTING_FIELDS[k];
                const unit = f.kind === 'number' ? ` ${f.unit}` : '';
                return (
                  <tr key={k}>
                    <td>{f.label}</td>
                    <td className="muted">{String(current[k])}{unit}</td>
                    <td aria-hidden="true">→</td>
                    <td><b>{String(draft[k])}{unit}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted small">The ESP32 checks the values again before applying them. If it's offline, the change waits until it reconnects.</p>
        </div>
      )}

      {!readOnly && (
        <div className="actions">
          {last && <span aria-live="polite"><CommandStatusPill cmd={last} /></span>}
          {error && <span className="error">{error}</span>}
          <span className="grow" />
          {!reviewing && (
            <button type="button" className="btn ghost" onClick={restoreDefaults} title="Fill the form with the default values from the spec">
              Restore defaults
            </button>
          )}
          {reviewing ? (
            <button type="button" className="btn ghost" onClick={() => setReviewing(false)}>Back to editing</button>
          ) : (
            (!draftMatchesApplied || settled) && (
              <button type="button" className="btn ghost" onClick={() => { reset(); setLastId(null); }}>
                {settled && draftMatchesApplied ? 'Done' : 'Discard changes'}
              </button>
            )
          )}
          <button type="submit" className="btn primary" disabled={sending || waiting || hasErrors || !changedKeys.length}>
            {sending ? 'Sending…' : waiting ? 'Waiting for the greenhouse…' : reviewing ? 'Send to greenhouse'
              : changedKeys.length ? `Review ${changedKeys.length} change${changedKeys.length > 1 ? 's' : ''}` : 'No changes'}
          </button>
        </div>
      )}
    </form>
  );
}
