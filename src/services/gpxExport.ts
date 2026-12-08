import { Workout } from '../types/workout';
import { workoutToGpx } from '../utils/geo';

/** Builds a safe `.gpx` filename from a workout's title and date (no path separators or `..`). */
export function gpxFileName(workout: Pick<Workout, 'title' | 'startedAt'>): string {
  const safe =
    workout.title
      .replace(/[^\p{L}\p{N} _-]/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60) || 'run4fun';
  const date = /^\d{4}-\d{2}-\d{2}/.test(workout.startedAt)
    ? workout.startedAt.slice(0, 10)
    : 'pass';
  return `${safe}-${date}.gpx`;
}

/**
 * Exports a workout as a real `.gpx` file via the system share sheet on native
 * (avoiding Android's ~1 MB Binder Intent text limit) or downloads it on web.
 */
export async function shareGpx(workout: Workout): Promise<void> {
  const gpx = workoutToGpx(workout);
  const name = gpxFileName(workout);

  if (typeof document !== 'undefined') {
    const url = URL.createObjectURL(new Blob([gpx], { type: 'application/gpx+xml' }));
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
  await file.write(gpx);
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/gpx+xml',
    dialogTitle: 'Dela GPX',
    UTI: 'com.topografix.gpx',
  });
}
