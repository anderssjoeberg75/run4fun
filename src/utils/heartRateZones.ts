export interface HeartRateZone {
  zone: number; // 1-5
  bpmLow: number;
  bpmHigh: number;
}

export interface HeartRateProfile {
  maxHr: number;
  restingHr: number;
  zones: HeartRateZone[];
  /** Where the zones come from: RoburformaAI (same as the training plan) or this app's profile. */
  source: 'roburforma' | 'local';
  /** How max HR was determined (RoburformaAI: user / measured / formula; local: user / formula). */
  maxSource: string | null;
  /** Zone model: 'karvonen' or RoburformaAI's threshold model 'lthr'. */
  model: string;
}

const DEFAULT_RESTING_HR = 60;

/** Karvonen zone limits as % of heart rate reserve — the same as RoburformaAI uses. */
const KARVONEN_LIMITS: [number, number][] = [
  [0.5, 0.6],
  [0.6, 0.7],
  [0.7, 0.8],
  [0.8, 0.9],
  [0.9, 1.0],
];

/** Tanaka et al. (2001): 208 - 0.7 x age. */
export function estimateMaxHr(age: number): number {
  return Math.round(208 - 0.7 * age);
}

export function karvonenZones(maxHr: number, restingHr: number): HeartRateZone[] {
  const reserve = Math.max(10, maxHr - restingHr);
  return KARVONEN_LIMITS.map(([low, high], i) => ({
    zone: i + 1,
    bpmLow: Math.round(restingHr + low * reserve),
    bpmHigh: Math.round(restingHr + high * reserve),
  }));
}

/**
 * Zones from the app's own profile. Needs a max HR, or an age to estimate it from;
 * resting HR falls back to 60. Null when neither max HR nor age is set.
 */
export function localHeartRateProfile(profile: {
  age: number | null;
  maxHeartRate: number | null;
  restingHeartRate: number | null;
}): HeartRateProfile | null {
  const maxHr = profile.maxHeartRate ?? (profile.age ? estimateMaxHr(profile.age) : null);
  if (!maxHr) return null;
  const restingHr = profile.restingHeartRate ?? DEFAULT_RESTING_HR;
  return {
    maxHr,
    restingHr,
    zones: karvonenZones(maxHr, restingHr),
    source: 'local',
    maxSource: profile.maxHeartRate ? 'user' : 'formula',
    model: 'karvonen',
  };
}

function positive(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

/**
 * Parses GET /api/v1/external/heart-rate-zones. Null when RoburformaAI has no zones
 * (profile without age or max HR) or the response is malformed.
 */
export function parseRoburformaZones(response: unknown): HeartRateProfile | null {
  if (!response || typeof response !== 'object') return null;
  const data = response as Record<string, unknown>;
  const maxHr = positive(data.max_hr);
  const restingHr = positive(data.resting_hr);
  if (!maxHr || !restingHr || !Array.isArray(data.zones)) return null;
  const zones: HeartRateZone[] = [];
  for (const raw of data.zones) {
    const z = (raw ?? {}) as Record<string, unknown>;
    const zone = positive(z.zone);
    const bpmLow = positive(z.bpm_low);
    const bpmHigh = positive(z.bpm_high);
    if (!zone || !bpmLow || !bpmHigh) return null;
    zones.push({ zone, bpmLow, bpmHigh });
  }
  if (zones.length !== 5) return null;
  return {
    maxHr,
    restingHr,
    zones,
    source: 'roburforma',
    maxSource: typeof data.max_source === 'string' ? data.max_source : null,
    model: typeof data.model === 'string' ? data.model : 'karvonen',
  };
}

/**
 * The zones the app uses: RoburformaAI's when signed in and it has zones, otherwise the
 * app's own profile (max/resting HR or age). Null when there is nothing to go on.
 */
export function effectiveHeartRateProfile(
  profile: {
    age: number | null;
    maxHeartRate: number | null;
    restingHeartRate: number | null;
    roburformaHeartRate: HeartRateProfile | null;
  },
  signedInToRoburforma: boolean
): HeartRateProfile | null {
  if (signedInToRoburforma && profile.roburformaHeartRate) return profile.roburformaHeartRate;
  return localHeartRateProfile(profile);
}
