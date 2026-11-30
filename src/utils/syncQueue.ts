import { Workout } from '../types/workout';

/** Work waiting to be sent to the Run4fun API. */
export type SyncJob =
  | { kind: 'workout'; id: string }
  | { kind: 'deleteWorkout'; id: string }
  | { kind: 'settings' };

export type SendResult = 'ok' | 'unauthorized' | 'retry';

const sameTarget = (a: SyncJob, b: SyncJob) =>
  a.kind === 'settings' || b.kind === 'settings'
    ? a.kind === b.kind
    : a.id === b.id;

/** Adds a job; an older job for the same workout (or the settings) is replaced by the new one. */
export function enqueue(queue: SyncJob[], job: SyncJob): SyncJob[] {
  return [...queue.filter((j) => !sameTarget(j, job)), job];
}

/**
 * Sends jobs in order and returns the ones still waiting. Stops at the first job that should be
 * retried later (no network, server down) or when the RoburformaAI key is rejected.
 */
export async function flushQueue(
  queue: SyncJob[],
  send: (job: SyncJob) => Promise<SendResult>
): Promise<SyncJob[]> {
  for (let i = 0; i < queue.length; i++) {
    let result: SendResult;
    try {
      result = await send(queue[i]);
    } catch {
      result = 'retry';
    }
    if (result !== 'ok') return queue.slice(i);
  }
  return [];
}

/** Changes whenever the workout is saved again or edited in the app. */
export function workoutSignature(w: Workout): string {
  return JSON.stringify([
    w.endedAt,
    w.title,
    w.activityType,
    w.notes ?? null,
    w.caloriesEstimate,
    w.roburformaSyncedAt ?? null,
    w.route.length,
  ]);
}

/** Demo workouts from "Exempelpass" stay on the phone. */
const isDemo = (id: string) => id.startsWith('demo-');

/** A queued delete is stale if the workout is back on the phone (e.g. it had not loaded yet). */
export function isStaleDelete(job: SyncJob, workouts: Workout[]): boolean {
  return job.kind === 'deleteWorkout' && workouts.some((w) => w.id === job.id);
}

/** A different RoburformaAI account: upload everything to it and never delete there. */
export function queueForNewAccount(workouts: Workout[]): SyncJob[] {
  return [...diffWorkouts({}, workouts), { kind: 'settings' }];
}

/**
 * Jobs that bring the server up to date with the phone, given what was last synced. Until the
 * local list has loaded nothing is queued, so an empty list on startup never deletes anything.
 */
export function diffWorkouts(
  synced: Record<string, string>,
  workouts: Workout[],
  { loaded }: { loaded: boolean } = { loaded: true }
): SyncJob[] {
  if (!loaded) return [];
  const jobs: SyncJob[] = [];
  const present = new Set<string>();
  for (const w of workouts) {
    if (isDemo(w.id)) continue;
    present.add(w.id);
    if (synced[w.id] !== workoutSignature(w)) jobs.push({ kind: 'workout', id: w.id });
  }
  for (const id of Object.keys(synced)) {
    if (!present.has(id)) jobs.push({ kind: 'deleteWorkout', id });
  }
  return jobs;
}
