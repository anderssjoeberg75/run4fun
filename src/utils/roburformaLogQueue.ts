import { Workout } from '../types/workout';

/**
 * Returns true if a failed RoburformaAI log attempt should be retried later
 * (network failure, timeout, 408, 429, or 5xx). Permanent 4xx errors return false.
 */
export function shouldRetryRoburformaLog(status: number | null): boolean {
  if (status === null) return true;
  return status === 408 || status === 429 || status >= 500;
}

export function enqueuePendingLog(queue: string[], workoutId: string): string[] {
  return queue.includes(workoutId) ? queue : [...queue, workoutId];
}

export function removePendingLog(queue: string[], workoutId: string): string[] {
  return queue.filter((id) => id !== workoutId);
}

export interface LogAttemptResult {
  success: boolean;
  message: string;
  status: number | null;
  updated?: Workout | null;
  /** True when another call is already logging this workout. */
  inFlight?: boolean;
}

export interface LogGuardDeps {
  getLatestWorkout: (id: string) => Promise<Workout | null>;
  send: (workout: Workout) => Promise<{ success: boolean; status: number | null; message: string }>;
  markSynced: (id: string, syncedAt: string) => Promise<Workout | null>;
}

/**
 * Guards against concurrent or duplicate logging of the same workout to RoburformaAI.
 * Both auto-log and the manual button in WorkoutDetailModal go through the same coordinator.
 */
export function createRoburformaLogGuard() {
  const inFlight = new Set<string>();

  async function logOnce(workoutId: string, deps: LogGuardDeps): Promise<LogAttemptResult> {
    if (inFlight.has(workoutId)) {
      return {
        success: false,
        status: null,
        message: 'Passet skickas redan till RoburformaAI…',
        inFlight: true,
      };
    }

    inFlight.add(workoutId);
    try {
      const latest = await deps.getLatestWorkout(workoutId);
      if (!latest) {
        return { success: false, status: 404, message: 'Passet finns inte längre.' };
      }
      if (latest.roburformaSyncedAt) {
        return {
          success: true,
          status: 200,
          message: 'Passet är redan loggat i RoburformaAI.',
          updated: latest,
        };
      }
      const res = await deps.send(latest);
      if (!res.success) {
        return { success: false, status: res.status, message: res.message };
      }
      const updated = await deps.markSynced(workoutId, new Date().toISOString());
      return { success: true, status: res.status, message: res.message, updated };
    } finally {
      inFlight.delete(workoutId);
    }
  }

  return { logOnce, isInFlight: (id: string) => inFlight.has(id) };
}

export const roburformaLogGuard = createRoburformaLogGuard();
