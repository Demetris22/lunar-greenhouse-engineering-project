import { useEffect, useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';
const KEY = 'greenhouse-theme';

// One shared store, so every component using the hook sees the same theme.
let choice: Theme | null = readStored();
const listeners = new Set<() => void>();
const mq = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined;
mq?.addEventListener('change', () => listeners.forEach((l) => l()));

function readStored(): Theme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

function current(): Theme {
  return choice ?? (mq?.matches ? 'dark' : 'light');
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Follows the system theme until the user picks one; the choice is remembered in this browser. */
export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribe, current);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  function toggle() {
    choice = current() === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(KEY, choice);
    } catch {
      /* not saved – fine */
    }
    listeners.forEach((l) => l());
  }
  return [theme, toggle];
}
