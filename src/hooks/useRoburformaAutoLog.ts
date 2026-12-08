import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Workout } from '../types/workout';
import { loadRoburformaAccount, localWorkoutRepository } from '../storage/workoutRepository';
import { logWorkoutToRoburforma } from '../services/roburforma';
import {
  enqueuePendingLog,
  removePendingLog,
  roburformaLogGuard,
  shouldRetryRoburformaLog,
} from '../utils/roburformaLogQueue';

const PENDING_KEY = '@run4fun/roburforma_pending_v1';
const INTERVAL_MS = 5 * 60_000;

export interface RoburformaAutoLogState {
  pendingIds: string[];
  queueWorkout: (workoutId: string) => Promise<void>;
  logWorkoutNow: (
    workout: Workout
  ) => Promise<{ success: boolean; message: string; updated?: Workout | null }>;
}

async function readPending(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Manages a persistent, retryable queue for automatic RoburformaAI workout logging
 * and shares an in-flight guard with manual logging to prevent duplicates.
 */
export function useRoburformaAutoLog(onWorkoutsChanged: () => Promise<void>): RoburformaAutoLogState {
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const pendingRef = useRef<string[]>([]);
  const flushingRef = useRef(false);

  const persistPending = useCallback(async (next: string[]) => {
    pendingRef.current = next;
    setPendingIds(next);
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(next)).catch(() => undefined);
  }, []);

  const logSingle = useCallback(
    async (
      workoutId: string,
      { onlyIfAutoLog }: { onlyIfAutoLog: boolean }
    ): Promise<{ success: boolean; status: number | null; message: string; updated?: Workout | null }> => {
      const account = await loadRoburformaAccount();
      if (!account) {
        return {
          success: false,
          status: 401,
          message: 'Logga in på RoburformaAI under Inställningar först.',
        };
      }
      if (onlyIfAutoLog && !account.autoLog) {
        return { success: false, status: 400, message: 'Automatisk loggning är av.' };
      }
      const res = await roburformaLogGuard.logOnce(workoutId, {
        getLatestWorkout: async (id) => {
          const all = await localWorkoutRepository.getAll();
          return all.find((w) => w.id === id) ?? null;
        },
        send: (w) => logWorkoutToRoburforma(account, w),
        markSynced: (id, at) => localWorkoutRepository.patch(id, { roburformaSyncedAt: at }),
      });
      if (res.success) {
        await persistPending(removePendingLog(pendingRef.current, workoutId));
        await onWorkoutsChanged();
      }
      return res;
    },
    [onWorkoutsChanged, persistPending]
  );

  const flush = useCallback(async () => {
    if (flushingRef.current || pendingRef.current.length === 0) return;
    flushingRef.current = true;
    try {
      const account = await loadRoburformaAccount();
      if (!account || !account.autoLog) return;
      for (const id of [...pendingRef.current]) {
        const res = await logSingle(id, { onlyIfAutoLog: true });
        if (res.success) continue;
        if (!shouldRetryRoburformaLog(res.status)) {
          // Permanent 4xx (or workout deleted): remove from queue so it does not loop forever.
          await persistPending(removePendingLog(pendingRef.current, id));
        } else {
          // Network/server issue: stop flushing for now and retry later.
          break;
        }
      }
    } finally {
      flushingRef.current = false;
    }
  }, [logSingle, persistPending]);

  const queueWorkout = useCallback(
    async (workoutId: string) => {
      const account = await loadRoburformaAccount();
      if (!account || !account.autoLog) return;
      await persistPending(enqueuePendingLog(pendingRef.current, workoutId));
      await flush();
    },
    [flush, persistPending]
  );

  const logWorkoutNow = useCallback(
    async (workout: Workout) => {
      return logSingle(workout.id, { onlyIfAutoLog: false });
    },
    [logSingle]
  );

  useEffect(() => {
    let cancelled = false;
    readPending().then((ids) => {
      if (cancelled) return;
      pendingRef.current = ids;
      setPendingIds(ids);
      if (ids.length > 0) flush().catch(() => undefined);
    });
    const interval = setInterval(() => {
      flush().catch(() => undefined);
    }, INTERVAL_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') flush().catch(() => undefined);
    });
    return () => {
      cancelled = true;
      clearInterval(interval);
      sub.remove();
    };
  }, [flush]);

  return { pendingIds, queueWorkout, logWorkoutNow };
}
