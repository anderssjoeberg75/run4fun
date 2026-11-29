import { ActivityType, ACTIVITY_META, GeoPoint, KilometerSplit, Workout } from '../types/workout';

const EARTH_RADIUS_METERS = 6371000;

function toRad(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Computes the great-circle distance in meters between two coordinates using Haversine.
 */
export function haversineMeters(a: Pick<GeoPoint, 'latitude' | 'longitude'>, b: Pick<GeoPoint, 'latitude' | 'longitude'>): number {
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);

  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);

  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function calculateTotalDistance(points: GeoPoint[]): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    if (points[i].segmentStart) continue;
    total += haversineMeters(points[i - 1], points[i]);
  }
  return total;
}

export function calculateElevationGain(points: GeoPoint[]): number {
  if (points.length < 2) return 0;
  let gain = 0;
  for (let i = 1; i < points.length; i++) {
    if (points[i].segmentStart) continue;
    const prevAlt = points[i - 1].altitude;
    const currAlt = points[i].altitude;
    if (typeof prevAlt === 'number' && typeof currAlt === 'number') {
      const diff = currAlt - prevAlt;
      if (diff > 0.5) {
        gain += diff;
      }
    }
  }
  return Math.round(gain);
}

/** Fastest speed we accept between two fixes (~108 km/h, covers fast downhill cycling). */
export const MAX_PLAUSIBLE_SPEED_MPS = 30;
/** Moves shorter than this are treated as GPS jitter. */
export const MIN_MOVE_METERS = 2;

/**
 * Decides whether a new GPS fix should be appended after `prev`.
 * Uses implied speed rather than raw distance so a GPS gap (tunnel, lost signal)
 * never makes every following fix look like a teleport.
 */
export function shouldAcceptPoint(prev: GeoPoint, next: GeoPoint): boolean {
  const delta = haversineMeters(prev, next);
  if (delta < MIN_MOVE_METERS) return false;
  const dtSeconds = Math.max(1, (next.timestamp - prev.timestamp) / 1000);
  return delta / dtSeconds <= MAX_PLAUSIBLE_SPEED_MPS;
}

/**
 * Rolling pace over the last `windowSize` points of the current segment
 * (never spans a pause). Returns null when there is not enough data.
 */
export function calculateRollingPace(route: GeoPoint[], windowSize = 8): number | null {
  let start = Math.max(0, route.length - windowSize);
  for (let i = route.length - 1; i > start; i--) {
    if (route[i].segmentStart) {
      start = i;
      break;
    }
  }
  const windowPts = route.slice(start);
  if (windowPts.length < 4) return null;
  const windowSecs = (windowPts[windowPts.length - 1].timestamp - windowPts[0].timestamp) / 1000;
  return calculatePaceSecondsPerKm(calculateTotalDistance(windowPts), windowSecs);
}

export function calculatePaceSecondsPerKm(distanceMeters: number, durationSeconds: number): number | null {
  if (distanceMeters < 10 || durationSeconds <= 0) return null;
  return durationSeconds / (distanceMeters / 1000);
}

export function calculateSpeedKmh(distanceMeters: number, durationSeconds: number): number {
  if (distanceMeters <= 0 || durationSeconds <= 0) return 0;
  return (distanceMeters / 1000) / (durationSeconds / 3600);
}

export function estimateCalories(activityType: ActivityType, durationSeconds: number, weightKg = 75): number {
  const met = ACTIVITY_META[activityType].met;
  const hours = durationSeconds / 3600;
  return Math.round(met * weightKg * hours);
}

/**
 * Calculates per-kilometer splits from a recorded route.
 */
export function calculateSplits(points: GeoPoint[]): KilometerSplit[] {
  if (points.length < 2) return [];
  const splits: KilometerSplit[] = [];
  let accumulatedMeters = 0;
  let nextKmTarget = 1000;
  // Active (moving) time in ms; time across pauses is not counted.
  let activeMs = 0;
  let lastSplitActiveMs = 0;

  for (let i = 1; i < points.length; i++) {
    if (points[i].segmentStart) continue;
    const segDist = haversineMeters(points[i - 1], points[i]);
    const segTime = Math.max(0, points[i].timestamp - points[i - 1].timestamp);
    accumulatedMeters += segDist;

    while (accumulatedMeters >= nextKmTarget && segDist > 0) {
      const overshoot = accumulatedMeters - nextKmTarget;
      const ratio = Math.max(0, Math.min(1, (segDist - overshoot) / segDist));
      const crossingActiveMs = activeMs + segTime * ratio;
      const splitDurationSeconds = Math.max(1, Math.round((crossingActiveMs - lastSplitActiveMs) / 1000));

      splits.push({
        kilometer: splits.length + 1,
        durationSeconds: splitDurationSeconds,
        paceSecondsPerKm: splitDurationSeconds,
      });

      lastSplitActiveMs = crossingActiveMs;
      nextKmTarget += 1000;
    }
    activeMs += segTime;
  }

  return splits;
}

export function formatDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function formatDistanceKm(meters: number): string {
  return (meters / 1000).toFixed(2);
}

export function formatPace(paceSecondsPerKm: number | null): string {
  if (paceSecondsPerKm === null || !Number.isFinite(paceSecondsPerKm) || paceSecondsPerKm <= 0) {
    return '--:--';
  }
  const capped = Math.min(paceSecondsPerKm, 59 * 60 + 59);
  const mins = Math.floor(capped / 60);
  const secs = Math.round(capped % 60);
  if (secs === 60) {
    return `${mins + 1}:00`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Generates a realistic GPX XML string for exporting a workout to external tools.
 */
export function workoutToGpx(workout: Workout): string {
  // Each pause starts a new <trkseg> so importers (e.g. Strava) exclude paused time.
  const segments: string[][] = [];
  for (const pt of workout.route) {
    if (segments.length === 0 || pt.segmentStart) segments.push([]);
    const ele = typeof pt.altitude === 'number' ? `<ele>${pt.altitude.toFixed(1)}</ele>` : '';
    const time = `<time>${new Date(pt.timestamp).toISOString()}</time>`;
    segments[segments.length - 1].push(
      `      <trkpt lat="${pt.latitude.toFixed(6)}" lon="${pt.longitude.toFixed(6)}">${ele}${time}</trkpt>`
    );
  }
  const trksegs = segments
    .map((pts) => `    <trkseg>\n${pts.join('\n')}\n    </trkseg>`)
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Run4fun" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${escapeXml(workout.title)}</name>
    <time>${workout.startedAt}</time>
  </metadata>
  <trk>
    <name>${escapeXml(workout.title)}</name>
    <type>${workout.activityType}</type>
${trksegs}
  </trk>
</gpx>`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates a simulated running loop around Djurgården, Stockholm for testing
 * when running in an emulator, web browser, or indoors.
 */
export function generateSimulatedPoint(stepIndex: number, startTime: number): GeoPoint {
  const centerLat = 59.3275;
  const centerLon = 18.1155;
  const radiusLat = 0.0042;
  const radiusLon = 0.0085;
  const angle = (stepIndex * 0.045) % (Math.PI * 2);

  // Subtle organic wobble so the route feels like a real park trail
  const wobble = Math.sin(stepIndex * 0.35) * 0.00025;

  return {
    latitude: centerLat + Math.sin(angle) * radiusLat + wobble,
    longitude: centerLon + Math.cos(angle) * radiusLon + wobble * 0.7,
    altitude: 14 + Math.sin(angle * 2) * 8 + Math.cos(stepIndex * 0.2) * 1.5,
    accuracy: 4.5,
    speed: 3.15, // ~5:17 /km
    timestamp: startTime + stepIndex * 1000,
  };
}
