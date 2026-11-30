/** Body data from the RoburformaAI profile; a value is null when RoburformaAI does not have it. */
export interface RoburformaBody {
  weightKg: number | null;
  age: number | null;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

const inRange = (v: number | null, min: number, max: number) =>
  v !== null && v >= min && v <= max ? v : null;

function ageFromBirthDate(value: unknown, now: Date): number | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  let age = now.getUTCFullYear() - y;
  const beforeBirthday =
    now.getUTCMonth() + 1 < mo || (now.getUTCMonth() + 1 === mo && now.getUTCDate() < d);
  if (beforeBirthday) age -= 1;
  return age;
}

/**
 * Parses GET /api/v1/external/profile ({ profile: { weight_kg, age, birth_date, ... } }).
 * Age falls back to the birth date. Null when the response has no profile at all.
 */
export function parseRoburformaBody(data: unknown, now: Date = new Date()): RoburformaBody | null {
  const profile = (data as { profile?: unknown } | null)?.profile;
  if (!profile || typeof profile !== 'object') return null;
  const p = profile as Record<string, unknown>;
  const age = num(p.age) ?? ageFromBirthDate(p.birth_date, now);
  return {
    weightKg: inRange(num(p.weight_kg), 30, 250),
    age: inRange(age === null ? null : Math.round(age), 10, 100),
  };
}
