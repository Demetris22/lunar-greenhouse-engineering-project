import type { AppUser, CommandRecord, FaultCode, FaultLogEntry, NewCommand, Reading, Settings, Status } from '../types';

export type Unsubscribe = () => void;

/**
 * Everything the dashboard needs from the backend.
 * Two implementations: `mock.ts` (in-browser simulator) and `firebase.ts` (real database).
 */
export interface DataSource {
  readonly kind: 'mock' | 'firebase';

  onAuthChange(cb: (user: AppUser | null) => void): Unsubscribe;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;

  subscribeStatus(cb: (status: Status | null) => void): Unsubscribe;
  subscribeSettings(cb: (settings: Settings | null) => void): Unsubscribe;
  /** Readings with ts >= sinceMs, oldest first. */
  subscribeReadings(sinceMs: number, cb: (readings: Reading[]) => void): Unsubscribe;
  /** Newest first. */
  subscribeCommands(limit: number, cb: (commands: CommandRecord[]) => void): Unsubscribe;
  /** Newest first. */
  subscribeFaultLog(limit: number, cb: (entries: FaultLogEntry[]) => void): Unsubscribe;

  sendCommand(cmd: NewCommand): Promise<string>;

  /** Current time corrected to the server clock (UTC ms). */
  serverNow(): number;

  /** Only the mock implements this – lets you trigger faults / outages for testing. */
  simulator?: SimulatorControls;
}

export interface SimulatorControls {
  getState(): SimulatorState;
  subscribe(cb: () => void): Unsubscribe;
  setOnline(online: boolean): void;
  setFault(fault: Exclude<FaultCode, 'PUMP_TIMEOUT' | 'HIGH_TEMP' | 'LOW_WATER'>, active: boolean): void;
  setWaterLow(low: boolean): void;
  setHeatwave(on: boolean): void;
  triggerPumpTimeout(): void;
  setCommandDelaySec(sec: number): void;
}

export interface SimulatorState {
  online: boolean;
  bufferedReadings: number;
  sensorFaults: Partial<Record<FaultCode, boolean>>;
  waterLow: boolean;
  heatwave: boolean;
  commandDelaySec: number;
}
