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

/** Climbs smaller than this are treated as GPS altitude noise. */
export const ELEVATION_THRESHOLD_METERS = 3;
const ELEVATION_SMOOTHING_WINDOW = 5;

/**
 * Elevation gain from GPS altitudes. GPS altitude is noisy by several metres, so altitudes
 * are smoothed with a moving average per segment and a climb only counts once it exceeds
 * ELEVATION_THRESHOLD_METERS above the lowest point since the last counted climb.
 */
export function calculateElevationGain(points: GeoPoint[]): number {
  let gain = 0;
  let segment: number[] = [];

  const flush = () => {
    if (segment.length >= 2) {
      const half = Math.floor(ELEVATION_SMOOTHING_WINDOW / 2);
      const smoothed = segment.map((_, i) => {
        const win = segment.slice(Math.max(0, i - half), i + half + 1);
        return win.reduce((sum, v) => sum + v, 0) / win.length;
      });
      let ref = smoothed[0];
      for (const alt of smoothed) {
        if (alt < ref) {
          ref = alt;
        } else if (alt - ref >= ELEVATION_THRESHOLD_METERS) {
          gain += alt - ref;
          ref = alt;
        }
      }
    }
    segment = [];
  };

  for (const pt of points) {
    if (pt.segmentStart) flush();
    if (typeof pt.altitude === 'number') segment.push(pt.altitude);
  }
  flush();
  return Math.round(gain);
}

/** Fastest speed we accept between two fixes (~108 km/h, covers fast downhill cycling). */
export const MAX_PLAUSIBLE_SPEED_MPS = 30;
/** Moves shorter than this are treated as GPS jitter. */
export const MIN_MOVE_METERS = 2;
/** Fixes with a worse horizontal accuracy than this (metres) are discarded. */
export const MAX_ACCURACY_METERS = 25;

/** False for fixes whose reported accuracy is too poor to use (cold start, urban canyons). */
export function isAccurateEnough(pt: GeoPoint): boolean {
  return typeof pt.accuracy !== 'number' || pt.accuracy <= MAX_ACCURACY_METERS;
}

/**
 * Decides whether a new GPS fix should be appended after `prev`.
 * Uses implied speed rather than raw distance so a GPS gap (tunnel, lost signal)
 * never makes every following fix look like a teleport.
 */
export function shouldAcceptPoint(prev: GeoPoint, next: GeoPoint): boolean {
  if (!isAccurateEnough(next)) return false;
  const delta = haversineMeters(prev, next);
  if (delta < MIN_MOVE_METERS) return false;
  const dtSeconds = Math.max(1, (next.timestamp - prev.timestamp) / 1000);
  return delta / dtSeconds <= MAX_PLAUSIBLE_SPEED_MPS;
}

/** Below this speed (m/s) the athlete is considered standing still (auto-pause). */
export const AUTO_PAUSE_SPEED_MPS = 0.7;
/** How long the athlete must stand still before auto-pause kicks in. */
export const AUTO_PAUSE_AFTER_MS = 8000;

/** True if moving from `prev` to `next` indicates the athlete is in motion. */
export function isMoving(prev: GeoPoint, next: GeoPoint): boolean {
  if (typeof next.speed === 'number' && next.speed >= 0) {
    return next.speed >= AUTO_PAUSE_SPEED_MPS;
  }
  const dtSeconds = (next.timestamp - prev.timestamp) / 1000;
  if (dtSeconds <= 0) return false;
  return haversineMeters(prev, next) / dtSeconds >= AUTO_PAUSE_SPEED_MPS;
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

/**
 * MET value for an activity at a given average speed (Compendium of Physical Activities,
 * simplified). Falls back to the activity's default MET when the speed is unknown.
 */
export function metForActivity(activityType: ActivityType, speedKmh?: number): number {
  if (!speedKmh || speedKmh <= 0) return ACTIVITY_META[activityType].met;
  switch (activityType) {
    case 'run':
    case 'trail': {
      // Running MET is roughly proportional to speed (8 km/h ≈ 8.3, 12 km/h ≈ 11.8)
      const met = Math.max(6, Math.min(19, speedKmh * 0.98 + 0.4));
      return activityType === 'trail' ? met * 1.1 : met;
    }
    case 'walk':
      if (speedKmh < 3.2) return 2.8;
      if (speedKmh < 4.8) return 3.5;
      if (speedKmh < 5.6) return 4.3;
      if (speedKmh < 6.4) return 5.0;
      return 7.0;
    case 'cycle':
    default:
      if (speedKmh < 16) return 4.0;
      if (speedKmh < 19) return 6.8;
      if (speedKmh < 22) return 8.0;
      if (speedKmh < 25) return 10.0;
      return 12.0;
  }
}

export function estimateCalories(
  activityType: ActivityType,
  durationSeconds: number,
  weightKg = 75,
  distanceMeters?: number
): number {
  const speedKmh =
    distanceMeters !== undefined ? calculateSpeedKmh(distanceMeters, durationSeconds) : undefined;
  const met = metForActivity(activityType, speedKmh);
  const hours = durationSeconds / 3600;
  return Math.round(met * weightKg * hours);
}

/**
 * Calculates per-kilometer splits from a recorded route.
 */
export function calculateSplits(points: GeoPoint[], splitMeters = 1000): KilometerSplit[] {
  if (points.length < 2) return [];
  const splits: KilometerSplit[] = [];
  let accumulatedMeters = 0;
  let nextKmTarget = splitMeters;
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
      nextKmTarget += splitMeters;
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
    // Garmin's cad is strides (one foot) per minute, i.e. half the steps per minute.
    const tpx =
      (typeof pt.heartRate === 'number' ? `<gpxtpx:hr>${Math.round(pt.heartRate)}</gpxtpx:hr>` : '') +
      (typeof pt.cadence === 'number' ? `<gpxtpx:cad>${Math.round(pt.cadence / 2)}</gpxtpx:cad>` : '');
    const hr = tpx
      ? `<extensions><gpxtpx:TrackPointExtension>${tpx}</gpxtpx:TrackPointExtension></extensions>`
      : '';
    segments[segments.length - 1].push(
      `      <trkpt lat="${pt.latitude.toFixed(6)}" lon="${pt.longitude.toFixed(6)}">${ele}${time}${hr}</trkpt>`
    );
  }
  const trksegs = segments
    .map((pts) => `    <trkseg>\n${pts.join('\n')}\n    </trkseg>`)
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Run4fun" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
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
