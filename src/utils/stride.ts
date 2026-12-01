import { Workout } from '../types/workout';

/** Used on the treadmill before any run has calibrated the stride and none was entered. */
export const DEFAULT_STRIDE_LENGTH_M = 1.0;
/** Plausible running stride lengths; anything outside is a sensor or GPS error. */
export const MIN_STRIDE_LENGTH_M = 0.4;
export const MAX_STRIDE_LENGTH_M = 2.5;
/** A calibration run needs at least this much data to be trusted. */
export const MIN_CALIBRATION_STEPS = 300;
export const MIN_CALIBRATION_DISTANCE_M = 800;
/** Number of recent runs the calibrated stride is based on. */
export const CALIBRATION_RUNS = 5;

/** Stride length in metres (distance / steps), or null when the data is unusable. */
export function strideLength(distanceMeters: number, steps: number | null | undefined): number | null {
  if (!steps || steps <= 0 || !(distanceMeters > 0)) return null;
  const stride = distanceMeters / steps;
  if (stride < MIN_STRIDE_LENGTH_M || stride > MAX_STRIDE_LENGTH_M) return null;
  return Math.round(stride * 1000) / 1000;
}

/**
 * Stride length a workout can calibrate with: outdoor runs measured by GPS, and treadmill
 * runs whose distance the runner corrected against the treadmill's display.
 */
export function calibrationStride(workout: Workout): number | null {
  if (workout.activityType !== 'run' && workout.activityType !== 'trail') return null;
  if (workout.treadmill && !workout.distanceCorrected) return null;
  if ((workout.totalSteps ?? 0) < MIN_CALIBRATION_STEPS) return null;
  if (workout.distanceMeters < MIN_CALIBRATION_DISTANCE_M) return null;
  return strideLength(workout.distanceMeters, workout.totalSteps);
}

export interface StrideCalibration {
  strideLengthM: number;
  /** Number of runs the value is based on. */
  runs: number;
}

/**
 * Calibrated stride length from the latest {@link CALIBRATION_RUNS} qualifying runs. The
 * median is used so one run with a poor GPS track or a pedometer glitch does not skew it.
 */
export function calibrateStrideLength(workouts: Workout[]): StrideCalibration | null {
  const strides = [...workouts]
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
    .map(calibrationStride)
    .filter((s): s is number => s !== null)
    .slice(0, CALIBRATION_RUNS)
    .sort((a, b) => a - b);
  if (strides.length === 0) return null;
  const mid = Math.floor(strides.length / 2);
  const median = strides.length % 2 ? strides[mid] : (strides[mid - 1] + strides[mid]) / 2;
  return { strideLengthM: Math.round(median * 1000) / 1000, runs: strides.length };
}

export type StrideSource = 'manual' | 'calibrated' | 'default';

/** Stride used on the treadmill: the runner's own value, else calibrated, else a default. */
export function effectiveStrideLength(
  manualStrideLengthM: number | null | undefined,
  workouts: Workout[]
): { strideLengthM: number; source: StrideSource; runs: number } {
  if (typeof manualStrideLengthM === 'number' && manualStrideLengthM > 0) {
    return { strideLengthM: manualStrideLengthM, source: 'manual', runs: 0 };
  }
  const calibrated = calibrateStrideLength(workouts);
  if (calibrated) return { ...calibrated, source: 'calibrated' };
  return { strideLengthM: DEFAULT_STRIDE_LENGTH_M, source: 'default', runs: 0 };
}

/** Distance in metres covered by `steps` steps of `strideLengthM`. */
export function distanceFromSteps(steps: number, strideLengthM: number): number {
  return steps > 0 && strideLengthM > 0 ? steps * strideLengthM : 0;
}

/** Pace (seconds per km) when running at `spm` steps per minute, or null when standing still. */
export function paceFromCadence(spm: number | null, strideLengthM: number): number | null {
  if (spm === null || spm <= 0 || strideLengthM <= 0) return null;
  const metersPerSecond = (spm * strideLengthM) / 60;
  return Math.round(1000 / metersPerSecond);
}
