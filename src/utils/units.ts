import { DistanceUnit } from '../types/workout';
import { formatPace } from './geo';

export const METERS_PER_UNIT: Record<DistanceUnit, number> = {
  km: 1000,
  mi: 1609.344,
};

/** Distance in the given unit with two decimals, e.g. "5.00". */
export function formatDistance(meters: number, unit: DistanceUnit): string {
  return (meters / METERS_PER_UNIT[unit]).toFixed(2);
}

/** Converts a pace in seconds per km to seconds per `unit`. */
export function paceForUnit(secondsPerKm: number | null, unit: DistanceUnit): number | null {
  return secondsPerKm === null ? null : (secondsPerKm * METERS_PER_UNIT[unit]) / 1000;
}

/** Pace in the given unit as "m:ss" (unit label not included). */
export function formatPaceForUnit(secondsPerKm: number | null, unit: DistanceUnit): string {
  return formatPace(paceForUnit(secondsPerKm, unit));
}

export function speedForUnit(kmh: number, unit: DistanceUnit): number {
  return (kmh * 1000) / METERS_PER_UNIT[unit];
}

export function speedLabel(unit: DistanceUnit): string {
  return unit === 'km' ? 'km/h' : 'mph';
}

/** Spoken unit name in Swedish, singular/plural. */
export function spokenUnit(unit: DistanceUnit, count: number): string {
  if (unit === 'mi') return count === 1 ? 'mile' : 'miles';
  return 'kilometer';
}
