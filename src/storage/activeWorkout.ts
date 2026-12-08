import AsyncStorage from '@react-native-async-storage/async-storage';
import { ACTIVITY_META, ActivityType, GeoPoint, Workout } from '../types/workout';
import {
  calculateElevationGain,
  calculatePaceSecondsPerKm,
  calculateSpeedKmh,
  calculateSplits,
  calculateTotalDistance,
  estimateCalories,
  isAccurateEnough,
  shouldAcceptPoint,
} from '../utils/geo';
import { summarizeHeartRate } from '../utils/heartRate';
import { summarizeCadence } from '../utils/cadence';
import { distanceFromSteps, strideLength } from '../utils/stride';

export const ACTIVE_WORKOUT_KEY = '@run4fun/active_workout_v1';

export interface ActiveWorkoutSnapshot {
  startedAt: number;
  activeMs: number;
  runningSince: number | null;
  status: 'tracking' | 'paused';
  activityType: ActivityType;
  treadmill: boolean;
  steps: number;
  route: GeoPoint[];
  plannedSessionId?: string | null;
}

const VALID_ACTIVITIES = new Set<string>(Object.keys(ACTIVITY_META));

export async function saveSnapshot(snapshot: ActiveWorkoutSnapshot): Promise<void> {
  await AsyncStorage.setItem(ACTIVE_WORKOUT_KEY, JSON.stringify(snapshot)).catch(() => undefined);
}

export async function loadSnapshot(): Promise<ActiveWorkoutSnapshot | null> {
  try {
    const raw = await AsyncStorage.getItem(ACTIVE_WORKOUT_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<ActiveWorkoutSnapshot> | null;
    if (
      !s ||
      typeof s.startedAt !== 'number' ||
      typeof s.activeMs !== 'number' ||
      (s.status !== 'tracking' && s.status !== 'paused') ||
      !VALID_ACTIVITIES.has(s.activityType as string) ||
      typeof s.treadmill !== 'boolean' ||
      typeof s.steps !== 'number' ||
      !Array.isArray(s.route)
    ) {
      return null;
    }
    return {
      startedAt: s.startedAt,
      activeMs: Math.max(0, s.activeMs),
      runningSince: typeof s.runningSince === 'number' ? s.runningSince : null,
      status: s.status,
      activityType: s.activityType as ActivityType,
      treadmill: s.treadmill,
      steps: Math.max(0, s.steps),
      route: s.route,
      plannedSessionId: s.plannedSessionId ?? null,
    };
  } catch {
    return null;
  }
}

export async function clearSnapshot(): Promise<void> {
  await AsyncStorage.removeItem(ACTIVE_WORKOUT_KEY).catch(() => undefined);
}

/**
 * Appends background GPS points directly to the persisted snapshot when the JS
 * UI/hook context is not mounted. Returns false if no active snapshot exists.
 */
export async function appendPointsToSnapshot(rawPoints: GeoPoint[]): Promise<boolean> {
  const snapshot = await loadSnapshot();
  if (!snapshot) return false;
  const incoming = rawPoints.filter(isAccurateEnough);
  if (incoming.length === 0) return true;

  const nextRoute = snapshot.route.slice();
  for (const pt of incoming) {
    const last = nextRoute[nextRoute.length - 1];
    if (!last || shouldAcceptPoint(last, pt)) {
      nextRoute.push(pt);
    }
  }
  if (nextRoute.length !== snapshot.route.length) {
    await saveSnapshot({ ...snapshot, route: nextRoute });
  }
  return true;
}

/** Builds a completed Workout from a recovered snapshot (used when the user chooses "Spara"). */
export function buildWorkoutFromSnapshot(
  snapshot: ActiveWorkoutSnapshot,
  { weightKg, strideLengthM }: { weightKg: number; strideLengthM: number }
): Workout | null {
  const durationSeconds = Math.floor(snapshot.activeMs / 1000);
  if (durationSeconds < 2 && snapshot.route.length < 2) return null;

  const endedAt =
    snapshot.route.length > 0
      ? snapshot.route[snapshot.route.length - 1].timestamp
      : snapshot.startedAt + snapshot.activeMs;
  const totalSteps = snapshot.steps;
  const totalDistance = snapshot.treadmill
    ? distanceFromSteps(totalSteps, strideLengthM)
    : calculateTotalDistance(snapshot.route);
  const label = (ACTIVITY_META[snapshot.activityType] ?? ACTIVITY_META.run).label;
  const hour = new Date(snapshot.startedAt).getHours();
  const timeOfDay =
    hour < 10 ? 'Morgon' : hour < 14 ? 'Lunch' : hour < 18 ? 'Eftermiddags' : 'Kvälls';

  return {
    id: `w_${snapshot.startedAt}_${Math.random().toString(36).slice(2, 7)}`,
    title: `${timeOfDay}${label.toLowerCase()}${snapshot.treadmill ? ' på löpband' : ''}`,
    activityType: snapshot.activityType,
    startedAt: new Date(snapshot.startedAt).toISOString(),
    endedAt: new Date(endedAt).toISOString(),
    durationSeconds,
    distanceMeters: totalDistance,
    avgPaceSecondsPerKm: calculatePaceSecondsPerKm(totalDistance, durationSeconds),
    avgSpeedKmh: calculateSpeedKmh(totalDistance, durationSeconds),
    caloriesEstimate: estimateCalories(snapshot.activityType, durationSeconds, weightKg, totalDistance),
    elevationGainMeters: calculateElevationGain(snapshot.route),
    ...summarizeHeartRate(snapshot.route),
    ...summarizeCadence(snapshot.route),
    ...(snapshot.treadmill && totalSteps > 0 && durationSeconds > 0
      ? { avgCadence: Math.round(totalSteps / (durationSeconds / 60)) }
      : null),
    ...(totalSteps > 0
      ? {
          totalSteps,
          strideLengthM: snapshot.treadmill
            ? strideLengthM
            : strideLength(totalDistance, totalSteps),
        }
      : null),
    ...(snapshot.treadmill ? { treadmill: true } : null),
    ...(snapshot.plannedSessionId ? { plannedSessionId: snapshot.plannedSessionId } : null),
    route: snapshot.route,
    splits: calculateSplits(snapshot.route),
  };
}
