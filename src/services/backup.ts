import { ACTIVITY_META, ActivityType, GeoPoint, KilometerSplit, Workout } from '../types/workout';
import {
  calculateElevationGain,
  calculatePaceSecondsPerKm,
  calculateSpeedKmh,
  calculateSplits,
} from '../utils/geo';

/**
 * Backup format for all workouts. Integration secrets are never included.
 */
export interface WorkoutBackup {
  app: 'run4fun';
  version: 1;
  exportedAt: string;
  workouts: Workout[];
}

const ACTIVITY_TYPES = new Set<string>(Object.keys(ACTIVITY_META));
const MAX_BACKUP_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_WORKOUT_COUNT = 10_000;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isIsoDate = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

function isGeoPoint(p: unknown): p is GeoPoint {
  if (!p || typeof p !== 'object') return false;
  const pt = p as Partial<GeoPoint>;
  return (
    isNum(pt.latitude) &&
    Math.abs(pt.latitude) <= 90 &&
    isNum(pt.longitude) &&
    Math.abs(pt.longitude) <= 180 &&
    isNum(pt.timestamp)
  );
}

function isSplit(s: unknown): s is KilometerSplit {
  if (!s || typeof s !== 'object') return false;
  const sp = s as Partial<KilometerSplit>;
  return isNum(sp.kilometer) && isNum(sp.durationSeconds) && isNum(sp.paceSecondsPerKm);
}

/**
 * Validates and normalizes a stored or imported workout object.
 * Returns null if required fields are missing or invalid.
 */
export function normalizeWorkout(value: unknown): Workout | null {
  if (!value || typeof value !== 'object') return null;
  const w = value as Partial<Workout>;
  if (
    typeof w.id !== 'string' ||
    w.id.length === 0 ||
    w.id.length > 100 ||
    typeof w.title !== 'string' ||
    !ACTIVITY_TYPES.has(w.activityType as string) ||
    !isIsoDate(w.startedAt) ||
    !isIsoDate(w.endedAt) ||
    !isNum(w.durationSeconds) ||
    w.durationSeconds < 0 ||
    !isNum(w.distanceMeters) ||
    w.distanceMeters < 0 ||
    !Array.isArray(w.route) ||
    !w.route.every(isGeoPoint)
  ) {
    return null;
  }

  const route = w.route;
  const splits =
    Array.isArray(w.splits) && w.splits.every(isSplit) ? w.splits : calculateSplits(route);

  return {
    ...w,
    id: w.id,
    title: w.title,
    activityType: w.activityType as ActivityType,
    startedAt: w.startedAt,
    endedAt: w.endedAt,
    durationSeconds: w.durationSeconds,
    distanceMeters: w.distanceMeters,
    avgPaceSecondsPerKm:
      w.avgPaceSecondsPerKm === null || isNum(w.avgPaceSecondsPerKm)
        ? w.avgPaceSecondsPerKm
        : calculatePaceSecondsPerKm(w.distanceMeters, w.durationSeconds),
    avgSpeedKmh: isNum(w.avgSpeedKmh)
      ? w.avgSpeedKmh
      : calculateSpeedKmh(w.distanceMeters, w.durationSeconds),
    caloriesEstimate: isNum(w.caloriesEstimate) ? w.caloriesEstimate : 0,
    elevationGainMeters: isNum(w.elevationGainMeters)
      ? w.elevationGainMeters
      : calculateElevationGain(route),
    route,
    splits,
  };
}

export function buildBackup(workouts: Workout[], now = new Date()): WorkoutBackup {
  return { app: 'run4fun', version: 1, exportedAt: now.toISOString(), workouts };
}

/** Parses and validates a backup file. Throws a user-readable error if invalid. */
export function parseBackup(text: string): Workout[] {
  if (text.length > MAX_BACKUP_BYTES) {
    throw new Error('Backupfilen är för stor (max 50 MB).');
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Filen är inte giltig JSON.');
  }
  const backup = data as Partial<WorkoutBackup>;
  if (backup?.app !== 'run4fun' || !Array.isArray(backup.workouts)) {
    throw new Error('Filen är ingen Run4fun-backup.');
  }
  if (backup.workouts.length > MAX_WORKOUT_COUNT) {
    throw new Error('Backupen innehåller för många pass.');
  }
  const normalized: Workout[] = [];
  for (const item of backup.workouts) {
    const valid = normalizeWorkout(item);
    if (!valid) {
      throw new Error('Backupen innehåller ogiltiga pass.');
    }
    normalized.push(valid);
  }
  return normalized;
}

export function backupFileName(now = new Date()): string {
  return `run4fun-backup-${now.toISOString().slice(0, 10)}.json`;
}

/** Writes the backup to a file and opens the system share sheet (download on web). */
export async function exportBackup(workouts: Workout[]): Promise<void> {
  const json = JSON.stringify(buildBackup(workouts), null, 2);
  const name = backupFileName();

  if (typeof document !== 'undefined') {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
    return;
  }

  const { File, Paths } = await import('expo-file-system');
  const Sharing = await import('expo-sharing');
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(json);
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    dialogTitle: 'Spara Run4fun-backup',
    UTI: 'public.json',
  });
}

/** Lets the user pick a backup file. Returns its workouts, or null if cancelled. */
export async function pickBackup(): Promise<Workout[] | null> {
  const DocumentPicker = await import('expo-document-picker');
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
  });
  if (result.canceled || !result.assets?.[0]) return null;

  const asset = result.assets[0];
  let text: string;
  if (asset.file) {
    text = await asset.file.text();
  } else {
    const { File } = await import('expo-file-system');
    text = await new File(asset.uri).text();
  }
  return parseBackup(text);
}
