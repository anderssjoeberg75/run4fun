import { DistanceUnit } from '../types/workout';
import { paceForUnit, spokenUnit } from './units';

/** "1 timme 5 minuter 3 sekunder" — Swedish spoken duration. */
export function spokenDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const parts: string[] = [];
  if (h > 0) parts.push(`${h} ${h === 1 ? 'timme' : 'timmar'}`);
  if (m > 0) parts.push(`${m} ${m === 1 ? 'minut' : 'minuter'}`);
  if (sec > 0 || parts.length === 0) parts.push(`${sec} ${sec === 1 ? 'sekund' : 'sekunder'}`);
  return parts.join(' ');
}

/**
 * Text read aloud by the voice coach each time another distance unit is completed.
 */
export function buildSplitAnnouncement(
  completedUnits: number,
  unit: DistanceUnit,
  elapsedSeconds: number,
  avgPaceSecondsPerKm: number | null
): string {
  const parts = [
    `${completedUnits} ${spokenUnit(unit, completedUnits)}.`,
    `Tid ${spokenDuration(elapsedSeconds)}.`,
  ];
  const pace = paceForUnit(avgPaceSecondsPerKm, unit);
  if (pace !== null && Number.isFinite(pace)) {
    parts.push(`Snittempo ${spokenDuration(pace)} per ${unit === 'km' ? 'kilometer' : 'mile'}.`);
  }
  return parts.join(' ');
}

/** Number of whole distance units completed. */
export function completedUnits(distanceMeters: number, unitMeters: number): number {
  return Math.floor(distanceMeters / unitMeters);
}
