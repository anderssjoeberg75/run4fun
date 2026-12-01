import { GeoPoint } from '../types/workout';

/** Cumulative step count reported by the pedometer at a point in time. */
export interface StepSample {
  at: number; // Unix ms
  steps: number;
}

/** Steps per minute are averaged over this window. */
export const CADENCE_WINDOW_MS = 15_000;
/** Shortest span that gives a meaningful cadence. */
const MIN_SPAN_MS = 5_000;
/** No new steps for this long means the runner has stopped. */
export const CADENCE_STALE_MS = 5_000;

/** Drops samples that can no longer be part of the cadence window. */
export function pruneStepSamples(samples: StepSample[], now: number): StepSample[] {
  const cutoff = now - CADENCE_WINDOW_MS;
  const firstKept = samples.findIndex((s) => s.at >= cutoff);
  // Keep one sample before the window as the baseline for the step delta.
  if (firstKept === -1) return samples.slice(-1);
  return samples.slice(Math.max(0, firstKept - 1));
}

/**
 * Steps per minute over the last {@link CADENCE_WINDOW_MS}, or null while standing still,
 * before there is enough data, or for implausible values (sensor glitches).
 */
export function calculateCadence(samples: StepSample[], now: number): number | null {
  if (samples.length < 2) return null;
  const latest = samples[samples.length - 1];
  if (now - latest.at > CADENCE_STALE_MS) return null;
  const cutoff = now - CADENCE_WINDOW_MS;
  const baseline = [...samples].reverse().find((s) => s.at <= cutoff) ?? samples[0];
  const span = latest.at - baseline.at;
  if (span < MIN_SPAN_MS) return null;
  const spm = Math.round(((latest.steps - baseline.steps) / span) * 60_000);
  return spm > 0 && spm <= 260 ? spm : null;
}

// Latest cadence, shared with the GPS tracker so route points can be stamped with it.
let latest: { spm: number; at: number } | null = null;

export function recordCadence(spm: number | null, at: number = Date.now()): void {
  latest = spm === null ? null : { spm, at };
}

export function getLatestCadence(now: number = Date.now()): number | null {
  if (!latest || now - latest.at > CADENCE_STALE_MS) return null;
  return latest.spm;
}

/** Average steps per minute over the route points that carry a cadence. */
export function summarizeCadence(route: GeoPoint[]): { avgCadence: number } | null {
  let sum = 0;
  let count = 0;
  for (const pt of route) {
    if (typeof pt.cadence !== 'number') continue;
    sum += pt.cadence;
    count += 1;
  }
  return count === 0 ? null : { avgCadence: Math.round(sum / count) };
}


// Steps counted during the current workout, shared with the tracker (treadmill distance,
// total steps on the saved workout). Only steps taken while recording are added.
let stepCount = 0;

export function resetStepCount(): void {
  stepCount = 0;
}

export function addSteps(steps: number): void {
  if (Number.isFinite(steps) && steps > 0) stepCount += steps;
}

export function getStepCount(): number {
  return stepCount;
}
