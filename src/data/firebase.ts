/** Real backend: Firebase Auth + Realtime Database, structured as in SPEC.md §3. */
import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut as fbSignOut } from 'firebase/auth';
import {
  get, getDatabase, limitToLast, onValue, orderByChild, push, query, ref, serverTimestamp, set, startAt,
} from 'firebase/database';
import type { AppUser, CommandRecord, FaultLogEntry, NewCommand, Reading, Role, Settings, Status } from '../types';
import type { DataSource } from './source';

const ROOT = 'greenhouse';

export function createFirebaseSource(): DataSource {
  const env = import.meta.env;
  const missing = ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_DATABASE_URL', 'VITE_FIREBASE_PROJECT_ID'].filter((k) => !env[k]);
  if (missing.length) {
    throw new Error(`Missing Firebase settings in .env: ${missing.join(', ')}`);
  }

  const app = initializeApp({
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    databaseURL: env.VITE_FIREBASE_DATABASE_URL,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    appId: env.VITE_FIREBASE_APP_ID,
  });
  const auth = getAuth(app);
  const db = getDatabase(app);

  // Browser clock correction, so "data age" doesn't depend on the PC's clock being right.
  let serverOffset = 0;
  onValue(ref(db, '.info/serverTimeOffset'), (snap) => {
    serverOffset = Number(snap.val()) || 0;
  });

  return {
    kind: 'firebase',

    onAuthChange(cb) {
      return onAuthStateChanged(auth, async (u) => {
        if (!u) return cb(null);
        let role: Role | null = null;
        try {
          const snap = await get(ref(db, `users/${u.uid}/role`));
          role = (snap.val() as Role | null) ?? null;
        } catch {
          role = null;
        }
        cb({ uid: u.uid, email: u.email ?? '', role } satisfies AppUser);
      });
    },
    async signIn(email, password) {
      await signInWithEmailAndPassword(auth, email, password);
    },
    async signOut() {
      await fbSignOut(auth);
    },

    subscribeStatus(cb) {
      return onValue(ref(db, `${ROOT}/status`), (snap) => cb((snap.val() as Status | null) ?? null));
    },
    subscribeSettings(cb) {
      return onValue(ref(db, `${ROOT}/settings`), (snap) => cb((snap.val() as Settings | null) ?? null));
    },
    subscribeReadings(sinceMs, cb) {
      const q = query(ref(db, `${ROOT}/readings`), orderByChild('ts'), startAt(sinceMs));
      return onValue(q, (snap) => {
        const out: Reading[] = [];
        snap.forEach((child) => {
          out.push(child.val() as Reading);
        });
        cb(out.filter((r) => typeof r.ts === 'number'));
      });
    },
    subscribeCommands(limit, cb) {
      // push IDs sort by creation time, so key order = time order
      const q = query(ref(db, `${ROOT}/commands`), limitToLast(limit));
      return onValue(q, (snap) => {
        const out: CommandRecord[] = [];
        snap.forEach((child) => {
          out.push({ ...(child.val() as Omit<CommandRecord, 'id'>), id: child.key! } as CommandRecord);
        });
        cb(out.reverse());
      });
    },
    subscribeFaultLog(limit, cb) {
      const q = query(ref(db, `${ROOT}/faultLog`), limitToLast(limit));
      return onValue(q, (snap) => {
        const out: FaultLogEntry[] = [];
        snap.forEach((child) => {
          out.push({ ...(child.val() as Omit<FaultLogEntry, 'id'>), id: child.key! });
        });
        cb(out.reverse());
      });
    },

    async sendCommand(cmd: NewCommand) {
      const u = auth.currentUser;
      if (!u) throw new Error('Not signed in');
      const node = push(ref(db, `${ROOT}/commands`));
      await set(node, {
        type: cmd.type,
        payload: cmd.payload,
        status: 'PENDING',
        createdBy: u.uid,
        createdAt: serverTimestamp(),
      });
      return node.key!;
    },

    serverNow: () => Date.now() + serverOffset,
  };
}
