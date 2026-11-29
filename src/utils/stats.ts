import { ActivityType, Workout } from '../types/workout';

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
}

const RUNNING_TYPES: ReadonlySet<ActivityType> = new Set<ActivityType>(['run', 'trail']);

const DAY_LABELS_SV = ['Sön', 'Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör'];

function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeSummaryStats(workouts: Workout[]): SummaryStats {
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
  const now = new Date();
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

  for (const w of workouts) {
    totalDistanceMeters += w.distanceMeters;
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
  };
}
