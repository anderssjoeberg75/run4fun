import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppSettings, Workout } from '../types/workout';
import { loadRoburformaAccount } from '../storage/workoutRepository';
import { deleteWorkout, putSettings, putWorkout, run4funApiAvailable } from '../services/run4funApi';
import {
  diffWorkouts,
  enqueue,
  flushQueue,
  isStaleDelete,
  queueForNewAccount,
  SyncJob,
  workoutSignature,
} from '../utils/syncQueue';

const KEYS = {
  account: 'run4fun.sync.account',
  queue: 'run4fun.sync.queue',
  synced: 'run4fun.sync.workouts',
  settings: 'run4fun.sync.settings',
  lastAt: 'run4fun.sync.lastAt',
};
const DEBOUNCE_MS = 2_000;
const INTERVAL_MS = 5 * 60_000;

export interface Run4funSyncState {
  /** Changes waiting to reach the server. */
  pending: number;
  /** When the queue was last emptied (ISO), or null. */
  lastSyncedAt: string | null;
}

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Mirrors the phone's workouts and settings to the Run4fun API. Everything stays local first:
 * changes are queued, sent when there is a RoburformaAI key and network, and retried later.
 */
export function useRun4funSync(
  workouts: Workout[],
  settings: AppSettings,
  workoutsLoaded: boolean
): Run4funSyncState {
  const [state, setState] = useState<Run4funSyncState>({ pending: 0, lastSyncedAt: null });
  // True once the stored queue has been read, so nothing is queued twice on startup.
  const [ready, setReady] = useState(false);
  const loaded = useRef(false);
  const queue = useRef<SyncJob[]>([]);
  const synced = useRef<Record<string, string>>({});
  const settingsSig = useRef<string | null>(null);
  const workoutsRef = useRef(workouts);
  const settingsRef = useRef(settings);
  const flushing = useRef(false);
  // Set when a flush is asked for while one is running, so new changes go out right after it.
  const flushAgain = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    workoutsRef.current = workouts;
    settingsRef.current = settings;
  }, [workouts, settings]);

  const persist = useCallback(async () => {
    await AsyncStorage.multiSet([
      [KEYS.queue, JSON.stringify(queue.current)],
      [KEYS.synced, JSON.stringify(synced.current)],
      [KEYS.settings, JSON.stringify(settingsSig.current)],
    ]).catch(() => undefined);
  }, []);

  const flush = useCallback(async (): Promise<void> => {
    if (!loaded.current || queue.current.length === 0) return;
    if (flushing.current) {
      flushAgain.current = true;
      return;
    }
    flushing.current = true;
    flushAgain.current = false;
    try {
      const account = await loadRoburformaAccount();
      if (!account) return; // signed out: keep everything queued
      const key = account.apiKey;
      // The queue and the synced map belong to one RoburformaAI account. Signed in as someone
      // else: start over for that account and never send the old account's deletes there.
      const syncedFor = await AsyncStorage.getItem(KEYS.account).catch(() => null);
      if (syncedFor !== account.email) {
        synced.current = {};
        settingsSig.current = null;
        queue.current = queueForNewAccount(workoutsRef.current);
        await AsyncStorage.setItem(KEYS.account, account.email).catch(() => undefined);
        await persist();
      }
      queue.current = await flushQueue(queue.current, async (job) => {
        if (isStaleDelete(job, workoutsRef.current)) return 'ok';
        if (job.kind === 'settings') {
          const current = settingsRef.current;
          const result = await putSettings(key, current);
          if (result === 'ok') settingsSig.current = JSON.stringify(current);
          return result;
        }
        if (job.kind === 'deleteWorkout') {
          const result = await deleteWorkout(key, job.id);
          if (result === 'ok') delete synced.current[job.id];
          return result;
        }
        const workout = workoutsRef.current.find((w) => w.id === job.id);
        if (!workout) return 'ok'; // removed meanwhile; its delete job follows
        const result = await putWorkout(key, workout);
        if (result === 'ok') synced.current[job.id] = workoutSignature(workout);
        return result;
      });
      await persist();
      if (queue.current.length === 0) {
        const now = new Date().toISOString();
        await AsyncStorage.setItem(KEYS.lastAt, now).catch(() => undefined);
        setState({ pending: 0, lastSyncedAt: now });
      } else {
        setState((s) => ({ ...s, pending: queue.current.length }));
      }
    } finally {
      flushing.current = false;
      if (flushAgain.current) {
        flushAgain.current = false;
        setTimeout(() => {
          flushRef.current().catch(() => undefined);
        }, 0);
      }
    }
  }, [persist]);
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  const scheduleFlush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      flush().catch(() => undefined);
    }, DEBOUNCE_MS);
  }, [flush]);

  // Load what was queued and synced before.
  useEffect(() => {
    if (!run4funApiAvailable) return;
    let cancelled = false;
    (async () => {
      const [q, s, sig, lastAt] = await Promise.all([
        readJson<SyncJob[]>(KEYS.queue, []),
        readJson<Record<string, string>>(KEYS.synced, {}),
        readJson<string | null>(KEYS.settings, null),
        AsyncStorage.getItem(KEYS.lastAt).catch(() => null),
      ]);
      if (cancelled) return;
      queue.current = q;
      synced.current = s;
      settingsSig.current = sig;
      loaded.current = true;
      setState({ pending: q.length, lastSyncedAt: lastAt });
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Queue whatever differs from the server, then send soon.
  useEffect(() => {
    if (!run4funApiAvailable || !ready || !workoutsLoaded) return;
    let next = queue.current;
    for (const job of diffWorkouts(synced.current, workouts, { loaded: workoutsLoaded })) {
      next = enqueue(next, job);
    }
    if (JSON.stringify(settings) !== settingsSig.current) next = enqueue(next, { kind: 'settings' });
    if (next !== queue.current) {
      queue.current = next;
      persist();
      setState((s) => ({ ...s, pending: next.length }));
    }
    scheduleFlush();
  }, [ready, workoutsLoaded, workouts, settings, persist, scheduleFlush]);

  // Retry every few minutes and whenever the app comes back to the foreground.
  useEffect(() => {
    if (!run4funApiAvailable) return;
    const interval = setInterval(() => {
      flush().catch(() => undefined);
    }, INTERVAL_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') flush().catch(() => undefined);
    });
    return () => {
      clearInterval(interval);
      sub.remove();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [flush]);

  return state;
}
