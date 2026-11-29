import { Workout } from '../types/workout';

/**
 * Backup format for all workouts. Integration secrets are never included.
 */
export interface WorkoutBackup {
  app: 'run4fun';
  version: 1;
  exportedAt: string;
  workouts: Workout[];
}

export function buildBackup(workouts: Workout[], now = new Date()): WorkoutBackup {
  return { app: 'run4fun', version: 1, exportedAt: now.toISOString(), workouts };
}

function isWorkout(value: unknown): value is Workout {
  const w = value as Partial<Workout> | null;
  return (
    !!w &&
    typeof w.id === 'string' &&
    typeof w.title === 'string' &&
    typeof w.startedAt === 'string' &&
    typeof w.durationSeconds === 'number' &&
    typeof w.distanceMeters === 'number' &&
    Array.isArray(w.route)
  );
}

/** Parses and validates a backup file. Throws a user-readable error if invalid. */
export function parseBackup(text: string): Workout[] {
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
  const valid = backup.workouts.filter(isWorkout);
  if (valid.length !== backup.workouts.length) {
    throw new Error('Backupen innehåller ogiltiga pass.');
  }
  return valid;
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
