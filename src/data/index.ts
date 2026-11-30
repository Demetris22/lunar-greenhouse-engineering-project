import { createContext, useContext, useEffect, useState } from 'react';
import type { AppUser, CommandRecord, FaultLogEntry, Reading, Settings, Status } from '../types';
import type { DataSource } from './source';

/**
 * Picks the backend from VITE_DATA_SOURCE ("mock" by default).
 * Firebase is loaded only when used, so the mock works without any Firebase config.
 */
let loading: Promise<DataSource> | null = null;
export function loadDataSource(): Promise<DataSource> {
  // Cached: React StrictMode runs effects twice in dev, and Firebase must only be initialised once.
  loading ??= (async () => {
    if (import.meta.env.VITE_DATA_SOURCE === 'firebase') {
      const { createFirebaseSource } = await import('./firebase');
      return createFirebaseSource();
    }
    const { createMockSource } = await import('./mock');
    return createMockSource();
  })();
  return loading;
}

export const DataContext = createContext<DataSource | null>(null);

export function useData(): DataSource {
  const ds = useContext(DataContext);
  if (!ds) throw new Error('DataContext missing');
  return ds;
}

// ---------------------------------------------------------------- hooks

export function useStatus(): Status | null | undefined {
  const ds = useData();
  const [v, setV] = useState<Status | null | undefined>(undefined);
  useEffect(() => ds.subscribeStatus(setV), [ds]);
  return v;
}

export function useSettings(): Settings | null | undefined {
  const ds = useData();
  const [v, setV] = useState<Settings | null | undefined>(undefined);
  useEffect(() => ds.subscribeSettings(setV), [ds]);
  return v;
}

export function useReadings(sinceMs: number): Reading[] | undefined {
  const ds = useData();
  const [v, setV] = useState<Reading[] | undefined>(undefined);
  useEffect(() => {
    setV(undefined);
    return ds.subscribeReadings(sinceMs, setV);
  }, [ds, sinceMs]);
  return v;
}

export function useCommands(limit = 50): CommandRecord[] | undefined {
  const ds = useData();
  const [v, setV] = useState<CommandRecord[] | undefined>(undefined);
  useEffect(() => ds.subscribeCommands(limit, setV), [ds, limit]);
  return v;
}

export function useFaultLog(limit = 50): FaultLogEntry[] | undefined {
  const ds = useData();
  const [v, setV] = useState<FaultLogEntry[] | undefined>(undefined);
  useEffect(() => ds.subscribeFaultLog(limit, setV), [ds, limit]);
  return v;
}

/** Server-corrected "now", re-rendering every `intervalMs`. */
export function useNow(intervalMs = 1000): number {
  const ds = useData();
  const [t, setT] = useState(() => ds.serverNow());
  useEffect(() => {
    const id = setInterval(() => setT(ds.serverNow()), intervalMs);
    return () => clearInterval(id);
  }, [ds, intervalMs]);
  return t;
}

export const UserContext = createContext<AppUser | null>(null);
export const useUser = () => useContext(UserContext);
