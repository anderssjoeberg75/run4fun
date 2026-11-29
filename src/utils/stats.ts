import { ActivityType, GeoPoint, Workout } from '../types/workout';
import { haversineMeters } from './geo';

export interface WeeklyBucket {
  label: string; // e.g. 'Mån'
  dateKey: string; // YYYY-MM-DD
  distanceKm: number;
  durationMinutes: number;
  workoutsCount: number;
}

export interface SummaryStats {
  totalWorkouts: number;
  totalDistanceKm: number;
  totalDurationSeconds: number;
  totalCalories: number;
  /** Running (run + trail) only. */
  avgPaceSecondsPerKm: number | null;
  /** Running (run + trail) only. */
  longestRunKm: number;
  /** Running (run + trail) only. */
  fastestPaceSecondsPerKm: number | null;
  byActivity: Record<ActivityType, { count: number; distanceKm: number }>;
  last7Days: WeeklyBucket[];
  /** Distance this calendar week (Monday–Sunday), all activities. */
  thisWeekDistanceKm: number;
  /** Fastest running efforts over standard distances. */
  personalRecords: PersonalRecord[];
}

export interface PersonalRecord {
  label: string;
  meters: number;
  seconds: number | null;
  workoutId: string | null;
  date: string | null;
}

export const RECORD_DISTANCES: { label: string; meters: number }[] = [
  { label: '1 km', meters: 1000 },
  { label: '5 km', meters: 5000 },
  { label: '10 km', meters: 10000 },
  { label: 'Halvmara', meters: 21097.5 },
];

/**
 * Fastest moving time (seconds) to cover `distanceMeters` anywhere within the route,
 * ignoring paused time. Returns null if the route is shorter than the distance.
 */
export function bestEffortSeconds(route: GeoPoint[], distanceMeters: number): number | null {
  if (route.length < 2) return null;
  // Cumulative moving distance and moving time per point (pauses contribute nothing)
  const dist: number[] = [0];
  const time: number[] = [0];
  for (let i = 1; i < route.length; i++) {
    const paused = route[i].segmentStart;
    dist.push(dist[i - 1] + (paused ? 0 : haversineMeters(route[i - 1], route[i])));
    time.push(time[i - 1] + (paused ? 0 : Math.max(0, route[i].timestamp - route[i - 1].timestamp) / 1000));
  }
  if (dist[dist.length - 1] < distanceMeters) return null;

  let best: number | null = null;
  let start = 0;
  for (let end = 1; end < route.length; end++) {
    // Move start to the last point from which the window still covers the distance
    while (start + 1 < end && dist[end] - dist[start + 1] >= distanceMeters) start++;
    if (dist[end] - dist[start] < distanceMeters) continue;

    // Interpolate where exactly (inside segment start→start+1) the effort begins
    const target = dist[end] - distanceMeters;
    const segLen = dist[start + 1] - dist[start];
    const frac = segLen > 0 ? (target - dist[start]) / segLen : 0;
    const effortStart = time[start] + (time[start + 1] - time[start]) * frac;
    const seconds = time[end] - effortStart;
    if (best === null || seconds < best) best = seconds;
  }
  return best === null ? null : Math.round(best);
}

/** Monday 00:00 local time of the week containing `date`. */
export function startOfWeek(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const daysSinceMonday = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - daysSinceMonday);
  return d;
}

const RUNNING_TYPES: ReadonlySet<ActivityType> = new Set<ActivityType>(['run', 'trail']);

const DAY_LABELS_SV = ['Sön', 'Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör'];

function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeSummaryStats(workouts: Workout[], now = new Date()): SummaryStats {
  let totalDistanceMeters = 0;
  let totalDurationSeconds = 0;
  // Pace/longest metrics only make sense for running; cycling would dominate them.
  let runDistanceMeters = 0;
  let runDurationSeconds = 0;
  let totalCalories = 0;
  let longestMeters = 0;
  let fastestPace: number | null = null;

  const byActivity: Record<ActivityType, { count: number; distanceKm: number }> = {
    run: { count: 0, distanceKm: 0 },
    trail: { count: 0, distanceKm: 0 },
    walk: { count: 0, distanceKm: 0 },
    cycle: { count: 0, distanceKm: 0 },
  };

  // Prepare last 7 days buckets (oldest -> today)
  const bucketsMap = new Map<string, WeeklyBucket>();
  const last7Days: WeeklyBucket[] = [];

  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - offset);
    const key = toDateKey(d);
    const bucket: WeeklyBucket = {
      label: DAY_LABELS_SV[d.getDay()],
      dateKey: key,
      distanceKm: 0,
      durationMinutes: 0,
      workoutsCount: 0,
    };
    bucketsMap.set(key, bucket);
    last7Days.push(bucket);
  }

  const weekStart = startOfWeek(now).getTime();
  let thisWeekMeters = 0;
  const personalRecords: PersonalRecord[] = RECORD_DISTANCES.map((r) => ({
    ...r,
    seconds: null,
    workoutId: null,
    date: null,
  }));

  for (const w of workouts) {
    totalDistanceMeters += w.distanceMeters;
    if (new Date(w.startedAt).getTime() >= weekStart) thisWeekMeters += w.distanceMeters;
    if (RUNNING_TYPES.has(w.activityType)) {
      for (const pr of personalRecords) {
        if (w.distanceMeters < pr.meters) continue;
        const seconds = bestEffortSeconds(w.route, pr.meters);
        if (seconds !== null && (pr.seconds === null || seconds < pr.seconds)) {
          pr.seconds = seconds;
          pr.workoutId = w.id;
          pr.date = w.startedAt;
        }
      }
    }
    totalDurationSeconds += w.durationSeconds;
    totalCalories += w.caloriesEstimate;

    const isRun = RUNNING_TYPES.has(w.activityType);
    if (isRun) {
      runDistanceMeters += w.distanceMeters;
      runDurationSeconds += w.durationSeconds;
    }
    if (isRun && w.distanceMeters > longestMeters) {
      longestMeters = w.distanceMeters;
    }
    if (
      isRun &&
      w.avgPaceSecondsPerKm !== null &&
      w.distanceMeters >= 500 &&
      (fastestPace === null || w.avgPaceSecondsPerKm < fastestPace)
    ) {
      fastestPace = w.avgPaceSecondsPerKm;
    }

    byActivity[w.activityType].count += 1;
    byActivity[w.activityType].distanceKm += w.distanceMeters / 1000;

    const wDateKey = toDateKey(new Date(w.startedAt));
    const bucket = bucketsMap.get(wDateKey);
    if (bucket) {
      bucket.distanceKm += w.distanceMeters / 1000;
      bucket.durationMinutes += w.durationSeconds / 60;
      bucket.workoutsCount += 1;
    }
  }

  const avgPaceSecondsPerKm =
    runDistanceMeters >= 100 && runDurationSeconds > 0
      ? runDurationSeconds / (runDistanceMeters / 1000)
      : null;

  return {
    totalWorkouts: workouts.length,
    totalDistanceKm: totalDistanceMeters / 1000,
    totalDurationSeconds,
    totalCalories,
    avgPaceSecondsPerKm,
    longestRunKm: longestMeters / 1000,
    fastestPaceSecondsPerKm: fastestPace,
    byActivity,
    last7Days,
    thisWeekDistanceKm: thisWeekMeters / 1000,
    personalRecords,
  };
}
