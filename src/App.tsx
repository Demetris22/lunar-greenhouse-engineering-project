import { useEffect, useState } from 'react';
import { LinkBadge, linkState } from './components/common';
import { IconMoon, IconSun } from './components/Icons';
import { SimulatorPanel } from './components/SimulatorPanel';
import { CommandToasts } from './components/Toasts';
import { DataContext, loadDataSource, UserContext, useData, useNow, useStatus } from './data';
import { useTheme } from './lib/theme';
import type { DataSource } from './data/source';
import { Activity } from './pages/Activity';
import { History } from './pages/History';
import { Login } from './pages/Login';
import { Overview } from './pages/Overview';
import { SettingsPage } from './pages/SettingsPage';
import type { AppUser, Status } from './types';

const PAGES = {
  overview: { label: 'Overview', el: <Overview /> },
  history: { label: 'History', el: <History /> },
  settings: { label: 'Settings', el: <SettingsPage /> },
  activity: { label: 'Activity', el: <Activity /> },
} as const;
type PageKey = keyof typeof PAGES;

function useHashPage(): PageKey {
  const read = () => {
    const key = window.location.hash.replace(/^#\/?/, '') as PageKey;
    return key in PAGES ? key : 'overview';
  };
  const [page, setPage] = useState<PageKey>(read);
  useEffect(() => {
    const fn = () => setPage(read());
    window.addEventListener('hashchange', fn);
    return () => window.removeEventListener('hashchange', fn);
  }, []);
  return page;
}

export function App() {
  useTheme(); // apply saved / system theme on every screen, including login
  const [ds, setDs] = useState<DataSource | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadDataSource().then(setDs).catch((e: Error) => setError(e.message));
  }, []);

  if (error) {
    return (
      <div className="login-wrap">
        <div className="card login">
          <h2>Can't start the dashboard</h2>
          <p className="error">{error}</p>
          <p className="muted small">Check your <code>.env</code> file (see README).</p>
        </div>
      </div>
    );
  }
  if (!ds) return <div className="loading muted">Starting…</div>;

  return (
    <DataContext.Provider value={ds}>
      <AuthGate />
    </DataContext.Provider>
  );
}

function AuthGate() {
  const ds = useData();
  const [user, setUser] = useState<AppUser | null | undefined>(undefined);
  useEffect(() => ds.onAuthChange(setUser), [ds]);

  if (user === undefined) return <div className="loading muted">Checking sign-in…</div>;
  if (!user) return <Login />;
  if (!user.role || user.role === 'device') {
    return (
      <div className="login-wrap">
        <div className="card login">
          <h2>No access yet</h2>
          <p>
            Signed in as <b>{user.email}</b>, but this account has no dashboard role. Ask the project owner to set{' '}
            <code>users/{user.uid}/role</code> to <code>operator</code> or <code>supervisor</code>.
          </p>
          <button className="btn" onClick={() => ds.signOut()}>Sign out</button>
        </div>
      </div>
    );
  }
  return (
    <UserContext.Provider value={user}>
      <Shell user={user} />
    </UserContext.Provider>
  );
}

function Shell({ user }: { user: AppUser }) {
  const ds = useData();
  const status = useStatus();
  const page = useHashPage();
  const [theme, toggleTheme] = useTheme();
  useDocumentTitle(status, PAGES[page].label);

  return (
    <div className="app">
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="topbar">
        <div className="brand"><img src="/chilli.svg" alt="" /> <span>Chilli Greenhouse</span></div>
        <nav aria-label="Pages">
          {(Object.keys(PAGES) as PageKey[]).map((k) => (
            <a key={k} href={`#/${k}`} className={k === page ? 'active' : ''} aria-current={k === page ? 'page' : undefined}>
              {PAGES[k].label}
            </a>
          ))}
        </nav>
        <div className="topbar-right">
          <LinkBadge status={status} />
          <button className="icon-btn" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
            {theme === 'dark' ? <IconSun /> : <IconMoon />}
          </button>
          <details className="user-menu">
            <summary aria-label="Account">
              <span className="avatar">{user.email.charAt(0).toUpperCase()}</span>
            </summary>
            <div className="user-pop card">
              <div className="small muted">Signed in as</div>
              <div className="user-email">{user.email}</div>
              <div className="small">Role: <span className="pill">{user.role}</span></div>
              <button className="btn small" onClick={() => ds.signOut()}>Sign out</button>
            </div>
          </details>
        </div>
      </header>
      <main id="main">{PAGES[page].el}</main>
      <footer className="muted small">
        {ds.kind === 'mock' ? 'Simulator mode – no real greenhouse connected' : 'Connected to Firebase'} · Times in Cyprus time (Europe/Nicosia)
      </footer>
      <CommandToasts />
      {ds.simulator && <SimulatorPanel sim={ds.simulator} />}
    </div>
  );
}

/** Shows faults / offline in the browser tab, so it's visible from other tabs. */
function useDocumentTitle(status: Status | null | undefined, pageLabel: string) {
  const now = useNow(5000);
  const faults = Object.values(status?.faults ?? {}).filter(Boolean).length;
  const link = linkState(status, now);
  let prefix = '';
  if (faults) prefix = `⚠ ${faults} fault${faults > 1 ? 's' : ''} · `;
  else if (link === 'offline' || link === 'stale') prefix = `${link === 'offline' ? 'Offline' : 'Delayed'} · `;
  const title = `${prefix}${pageLabel} · Chilli Greenhouse`;
  useEffect(() => {
    document.title = title;
  }, [title]);
}
