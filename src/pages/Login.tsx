import { useState, type FormEvent } from 'react';
import { useData } from '../data';

export function Login() {
  const ds = useData();
  const [email, setEmail] = useState(ds.kind === 'mock' ? 'operator@demo' : '');
  const [password, setPassword] = useState(ds.kind === 'mock' ? 'demo' : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await ds.signIn(email.trim(), password);
    } catch (err) {
      setError(signInMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={submit}>
        <div className="brand big"><img src="/chilli.svg" alt="" /> Chilli Greenhouse</div>
        <p className="muted">Monitoring and control dashboard</p>
        <label className="field">
          <span className="field-label">Email</span>
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="field">
          <span className="field-label">Password</span>
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <div className="error">{error}</div>}
        <button className="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {ds.kind === 'mock' && (
          <p className="muted small">
            Simulator mode – any password works. Use an email starting with <code>supervisor</code> to see the view-only role.
          </p>
        )}
      </form>
    </div>
  );
}

function signInMessage(err: unknown): string {
  const code = (err as { code?: string }).code ?? '';
  const messages: Record<string, string> = {
    'auth/invalid-credential': 'Wrong email or password.',
    'auth/wrong-password': 'Wrong email or password.',
    'auth/user-not-found': 'Wrong email or password.',
    'auth/invalid-email': 'That email address is not valid.',
    'auth/user-disabled': 'This account has been disabled in Firebase.',
    'auth/too-many-requests': 'Too many attempts – wait a few minutes or reset the password in Firebase.',
    'auth/operation-not-allowed': 'Email/password sign-in is not enabled (Firebase → Authentication → Sign-in method).',
    'auth/invalid-api-key': 'The Firebase API key in .env is wrong.',
    'auth/api-key-not-valid.-please-pass-a-valid-api-key.': 'The Firebase API key in .env is wrong.',
    'auth/network-request-failed': 'Could not reach Firebase – check your internet connection.',
  };
  const text = messages[code] ?? (err as Error).message ?? 'Sign-in failed.';
  return code ? `${text} (${code})` : text;
}
