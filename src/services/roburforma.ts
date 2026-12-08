import { HeartRateProfile, parseRoburformaZones } from '../utils/heartRateZones';
import { parseRoburformaBody, RoburformaBody } from '../utils/roburformaProfile';
import { ActivityType, Workout } from '../types/workout';

/**
 * RoburformaAI integration (https://app.roburformaai.app).
 *
 * The user signs in with e-mail and password once. Run4fun then mints a personal
 * External API key (`hck_...`) and forgets the password:
 *   POST /api/auth/login                 – password login (temporary session)
 *   POST /api/v1/external/keys           – create a read/write key for Run4fun
 *   POST /api/auth/logout                – end the temporary session
 * Afterwards only the key is used:
 *   GET  /api/v1/external/training-plan  – upcoming planned sessions
 *   POST /api/v1/external/activities     – log a finished workout
 */

/** What the API calls need from the stored account. */
export interface RoburformaCredentials {
  baseUrl: string;
  apiKey: string;
}

export const DEFAULT_ROBURFORMA_URL = 'https://app.roburformaai.app';
const REQUEST_TIMEOUT_MS = 10_000;

export type PlannedStepKind = 'warmup' | 'main' | 'work' | 'rest' | 'cooldown';

export interface PlannedStep {
  kind: PlannedStepKind;
  title: string;
  durationSeconds: number;
  cue?: string;
}

export interface PlannedSession {
  id: string;
  date: string; // YYYY-MM-DD
  startTime: string | null; // HH:MM
  activityType: ActivityType;
  sessionType: string;
  title: string;
  purpose: string;
  durationMinutes: number;
  intensity: string | null;
  steps: PlannedStep[];
}

const SPORT_TO_ACTIVITY: Record<string, ActivityType> = {
  running: 'run',
  run: 'run',
  trail: 'trail',
  trail_running: 'trail',
  walking: 'walk',
  walk: 'walk',
  hiking: 'walk',
  cycling: 'cycle',
  cycle: 'cycle',
  bike: 'cycle',
};

const ACTIVITY_TO_SPORT: Record<ActivityType, string> = {
  run: 'running',
  trail: 'trail_running',
  walk: 'walking',
  cycle: 'cycling',
};

const FINISHED_STATUSES = new Set(['done', 'replaced', 'missed', 'skipped_illness']);

/** Parses a dotted IPv4 address (as normalised by `URL`); null for anything else. */
function parseIpv4(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const octets = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return octets.every((o) => o >= 0 && o <= 255) ? octets : null;
}

/** Strips the brackets `URL` keeps around IPv6 hosts; null when the host is not IPv6. */
function ipv6Host(host: string): string | null {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1).toLowerCase() : null;
}

/** The IPv4 address embedded in an IPv4-mapped IPv6 host (`::ffff:a.b.c.d` / `::ffff:xxxx:xxxx`). */
function mappedIpv4(v6: string): number[] | null {
  const m = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v6);
  if (m) {
    const hi = parseInt(m[1], 16);
    const lo = parseInt(m[2], 16);
    return [hi >> 8, hi & 255, lo >> 8, lo & 255];
  }
  const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
  return dotted ? parseIpv4(dotted[1]) : null;
}

function ipv4Octets(host: string): number[] | null {
  const v6 = ipv6Host(host);
  return v6 ? mappedIpv4(v6) : parseIpv4(host);
}

/** Loopback or private network address: the only hosts allowed over plain http. */
function isLocalHost(host: string): boolean {
  if (host === 'localhost') return true;
  const v4 = ipv4Octets(host);
  if (v4) {
    const [a, b] = v4;
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
  }
  const v6 = ipv6Host(host);
  // Loopback and unique local addresses (fc00::/7).
  return v6 !== null && (v6 === '::1' || /^f[cd][0-9a-f]{0,2}:/.test(v6));
}

/**
 * Hosts that can never be a RoburformaAI server: cloud metadata endpoints, link-local,
 * unspecified, multicast and broadcast addresses. Blocked for every scheme.
 */
function isForbiddenHost(host: string): boolean {
  if (host === 'metadata.google.internal' || host === 'metadata') return true;
  const v4 = ipv4Octets(host);
  if (v4) {
    const [a, b] = v4;
    return a === 0 || (a === 169 && b === 254) || a >= 224;
  }
  const v6 = ipv6Host(host);
  if (v6 === null) return false;
  return v6 === '::' || /^fe[89ab][0-9a-f]?:/.test(v6) || /^ff[0-9a-f]{0,2}:/.test(v6);
}

/**
 * Returns a clean base URL, or null if it is unsafe/invalid. Plain http is only
 * allowed for local network addresses so the API key is never sent unencrypted, and
 * metadata/link-local addresses, embedded credentials and non-http schemes are refused.
 */
export function normalizeRoburformaUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return DEFAULT_ROBURFORMA_URL;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!host || isForbiddenHost(host)) return null;
  if (url.protocol === 'http:' && !isLocalHost(host)) return null;
  return `${url.protocol}//${url.host}${url.pathname}`.replace(/\/+$/, '');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function describeIntensity(raw: unknown): string | null {
  const intensity = asRecord(raw);
  if (!intensity) return null;
  const parts: string[] = [];
  if (intensity.zone != null) parts.push(`Zon ${intensity.zone}`);
  if (intensity.pace) parts.push(`${intensity.pace} /km`);
  if (intensity.hr) parts.push(`${intensity.hr} bpm`);
  if (intensity.rpe != null) parts.push(`RPE ${intensity.rpe}`);
  if (intensity.description) parts.push(String(intensity.description));
  return parts.length > 0 ? parts.join(' · ') : null;
}

function parseSteps(rawSteps: unknown, totalMinutes: number, title: string): PlannedStep[] {
  const steps: PlannedStep[] = [];
  for (const raw of Array.isArray(rawSteps) ? rawSteps : []) {
    const step = asRecord(raw);
    if (!step) continue;
    const kind = str(step.kind, 'main');
    const stepTitle = str(step.title, 'Del av passet');
    const cue = str(step.cue) || undefined;
    const repeats = Math.floor(num(step.repeats));
    const workMin = num(step.work_min);

    if (kind === 'interval' && repeats > 0 && workMin > 0) {
      const restMin = num(step.rest_min);
      for (let i = 1; i <= repeats; i++) {
        steps.push({
          kind: 'work',
          title: `Intervall ${i}/${repeats}`,
          durationSeconds: Math.round(workMin * 60),
          cue: cue ?? stepTitle,
        });
        if (restMin > 0 && i < repeats) {
          steps.push({ kind: 'rest', title: `Vila ${i}/${repeats - 1}`, durationSeconds: Math.round(restMin * 60) });
        }
      }
      continue;
    }

    const seconds = Math.round(num(step.duration_min) * 60) || Math.round(num(step.duration_sec));
    if (seconds <= 0) continue;
    const mapped: PlannedStepKind =
      kind === 'warmup' || kind === 'cooldown' || kind === 'rest' ? kind : 'main';
    steps.push({ kind: mapped, title: stepTitle, durationSeconds: seconds, cue });
  }

  if (steps.length === 0 && totalMinutes > 0) {
    steps.push({ kind: 'main', title, durationSeconds: Math.round(totalMinutes * 60) });
  }
  return steps;
}

/**
 * Turns the /training-plan response into sessions Run4fun can track (run, trail,
 * walk, cycle). Rest days, strength and already finished sessions are dropped.
 */
export function parsePlannedSessions(response: unknown): PlannedSession[] {
  const list = asRecord(response)?.planned_sessions;
  if (!Array.isArray(list)) return [];

  const sessions: PlannedSession[] = [];
  for (const raw of list) {
    const s = asRecord(raw);
    if (!s) continue;
    const activityType = SPORT_TO_ACTIVITY[str(s.sport).toLowerCase()];
    if (!activityType) continue;
    if (FINISHED_STATUSES.has(str(s.status))) continue;
    const date = str(s.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

    const title = str(s.title, 'Planerat pass');
    const durationMinutes = num(s.target_duration_minutes);
    sessions.push({
      id: str(s.uuid) || `${date}-${title}`,
      date,
      startTime: str(s.start_time) || null,
      activityType,
      sessionType: str(s.session_type),
      title,
      purpose: str(s.purpose),
      durationMinutes,
      intensity: describeIntensity(s.target_intensity),
      steps: parseSteps(s.steps, durationMinutes, title),
    });
  }

  return sessions.sort((a, b) =>
    `${a.date} ${a.startTime ?? ''}`.localeCompare(`${b.date} ${b.startTime ?? ''}`)
  );
}

export interface StepProgress {
  index: number;
  remainingSeconds: number;
  done: boolean;
}

/** Which step of the session is active after `elapsedSeconds` of moving time. */
export function getStepProgress(steps: PlannedStep[], elapsedSeconds: number): StepProgress {
  let start = 0;
  for (let i = 0; i < steps.length; i++) {
    const end = start + steps[i].durationSeconds;
    if (elapsedSeconds < end) {
      return { index: i, remainingSeconds: Math.ceil(end - elapsedSeconds), done: false };
    }
    start = end;
  }
  return { index: Math.max(0, steps.length - 1), remainingSeconds: 0, done: true };
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export interface RoburformaActivityPayload {
  date: string;
  start_time: string;
  duration_minutes: number;
  activity_type: string;
  activity_name: string;
  distance_km?: number;
  calories?: number;
  notes?: string;
  /** Shown as the activity's source in RoburformaAI instead of the generic "external_api". */
  source?: string;
}

/** Source name RoburformaAI shows for workouts logged from this app. */
export const ROBURFORMA_SOURCE = 'Run4fun';

/** Maps a workout to RoburformaAI's ManualActivityRequest schema (local date/time). */
export function buildActivityPayload(workout: Workout): RoburformaActivityPayload {
  const start = new Date(workout.startedAt);
  const payload: RoburformaActivityPayload = {
    date: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    start_time: `${pad(start.getHours())}:${pad(start.getMinutes())}`,
    duration_minutes: Math.max(1, Math.round(workout.durationSeconds / 60)),
    activity_type: ACTIVITY_TO_SPORT[workout.activityType] ?? 'other',
    activity_name: (workout.title || 'Run4fun-pass').slice(0, 160),
    notes: [
      workout.plannedSessionId
        ? `Loggat från Run4fun (planerat pass ${workout.plannedSessionId})`
        : 'Loggat från Run4fun',
      workout.treadmill ? 'Löpband – distans beräknad från steg × steglängd' : null,
      workout.totalSteps ? `${workout.totalSteps} steg` : null,
    ]
      .filter(Boolean)
      .join('. '),
    source: ROBURFORMA_SOURCE,
  };
  if (workout.distanceMeters > 0) {
    payload.distance_km = Math.round(workout.distanceMeters / 10) / 100;
  }
  if (workout.caloriesEstimate > 0) {
    payload.calories = Math.round(workout.caloriesEstimate);
  }
  return payload;
}

export interface RoburformaResult<T = undefined> {
  success: boolean;
  message: string;
  status: number | null;
  data?: T;
}

async function request<T>(
  config: RoburformaCredentials,
  path: string,
  init: { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; headers?: Record<string, string> } = {}
): Promise<RoburformaResult<T>> {
  const base = normalizeRoburformaUrl(config.baseUrl);
  if (!base) {
    return { success: false, status: null, message: 'Ogiltig adress. Använd https:// (http bara för lokalt nätverk).' };
  }
  const apiKey = config.apiKey.trim();
  if (!apiKey) {
    return { success: false, status: null, message: 'Ange din RoburformaAI API-nyckel (hck_...).' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as T | null;
    if (res.ok) {
      return { success: true, status: res.status, message: 'OK', data: data ?? undefined };
    }
    const detail = asRecord(data)?.detail;
    const reason =
      res.status === 401 || res.status === 403
        ? 'Inloggningen har gått ut. Logga in på RoburformaAI igen under Inställningar.'
        : res.status === 429
          ? 'För många anrop – försök igen om en minut.'
          : typeof detail === 'string'
            ? detail
            : `Servern svarade ${res.status}.`;
    return { success: false, status: res.status, message: reason };
  } catch (err: unknown) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    return {
      success: false,
      status: null,
      message: aborted ? 'Timeout mot RoburformaAI.' : 'Kunde inte nå RoburformaAI. Kontrollera adress och nätverk.',
    };
  } finally {
    clearTimeout(timer);
  }
}

const SESSION_COOKIE = 'healthchat_session';

/** Pulls the session id out of a Set-Cookie header (null if absent). */
export function extractSessionId(setCookie: string | null): string | null {
  if (!setCookie) return null;
  const match = new RegExp(`(?:^|[;,]\\s*)${SESSION_COOKIE}=([^;,\\s]+)`).exec(setCookie);
  return match ? match[1] : null;
}

export interface SignInInput {
  baseUrl: string;
  email: string;
  password: string;
  /** Two-factor code, only needed when the account has MFA turned on. */
  mfaCode?: string;
}

export interface SignInResult {
  success: boolean;
  message: string;
  /** True when the account requires a two-factor code. */
  needsMfa?: boolean;
  baseUrl?: string;
  apiKey?: string;
  keyId?: string;
  keyName?: string;
  expiresAt?: string;
}

function errorMessage(data: unknown, status: number): string {
  const detail = asRecord(data)?.detail;
  if (typeof detail === 'string') return detail;
  if (status === 429) return 'För många inloggningsförsök. Vänta en minut och försök igen.';
  return `Inloggningen misslyckades (${status}).`;
}

/**
 * Signs in with e-mail and password, creates a personal read/write API key for this
 * device and ends the session again. The password is only held in memory during
 * the call. The server checks Origin on cookie/session requests (CSRF), so we send
 * the server's own origin, as its own web app does.
 */
export async function signInToRoburforma(input: SignInInput): Promise<SignInResult> {
  const base = normalizeRoburformaUrl(input.baseUrl);
  if (!base) {
    return { success: false, message: 'Ogiltig adress. Använd https:// (http bara för lokalt nätverk).' };
  }
  const email = input.email.trim();
  if (!email || !input.password) {
    return { success: false, message: 'Ange e-post och lösenord.' };
  }
  const origin = new URL(base).origin;

  const post = async (path: string, body: unknown, sessionId?: string | null) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Origin: origin,
          ...(sessionId ? { Authorization: `Bearer ${sessionId}` } : {}),
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => null)) as unknown;
      return { res, data };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    // 1. Password login
    const login = await post('/api/auth/login', { email, password: input.password });
    if (!login.res.ok) return { success: false, message: errorMessage(login.data, login.res.status) };
    let sessionId = extractSessionId(login.res.headers.get('set-cookie'));

    const loginBody = asRecord(login.data);
    if (loginBody?.status === 'mfa_required') {
      const code = input.mfaCode?.trim();
      if (!code) {
        return { success: false, needsMfa: true, message: 'Ange koden från din autentiseringsapp.' };
      }
      const mfa = await post('/api/auth/mfa/verify', {
        mfa_challenge_id: loginBody.mfa_challenge_id,
        code,
      });
      if (!mfa.res.ok) {
        return { success: false, needsMfa: true, message: errorMessage(mfa.data, mfa.res.status) };
      }
      sessionId = extractSessionId(mfa.res.headers.get('set-cookie')) ?? sessionId;
    }

    // 2. Create a personal key for this device with a unique name and 90-day lifetime.
    //    The cookie jar also carries the session on native platforms; Bearer covers the rest.
    const keyName = `Run4fun – ${new Date().toISOString().slice(0, 10)}`;
    const key = await post(
      '/api/v1/external/keys',
      {
        name: keyName,
        scopes: ['read', 'write'],
        expires_in_days: 90,
        current_password: input.password,
        mfa_code: input.mfaCode?.trim() || undefined,
      },
      sessionId
    );
    const keyBody = asRecord(key.data);
    const apiKey = typeof keyBody?.api_key === 'string' ? keyBody.api_key : null;
    const rawKeyId = keyBody?.id ?? keyBody?.key_id ?? keyBody?.uuid;
    const keyId =
      typeof rawKeyId === 'string' || typeof rawKeyId === 'number' ? String(rawKeyId) : undefined;

    // 3. End the temporary session; the key is all Run4fun keeps.
    await post('/api/auth/logout', {}, sessionId).catch(() => undefined);

    if (!key.res.ok || !apiKey) {
      return {
        success: false,
        needsMfa: Boolean(input.mfaCode),
        message: input.mfaCode
          ? 'Tvåfaktorskoden hann gå ut. Vänta på nästa kod och försök igen.'
          : errorMessage(key.data, key.res.status),
      };
    }
    return {
      success: true,
      message: 'Inloggad!',
      baseUrl: base,
      apiKey,
      keyId,
      keyName,
      expiresAt: typeof keyBody?.expires_at === 'string' ? keyBody.expires_at : undefined,
    };
  } catch (err: unknown) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    return {
      success: false,
      message: aborted ? 'Timeout mot RoburformaAI.' : 'Kunde inte nå RoburformaAI. Kontrollera nätverket.',
    };
  }
}

export async function fetchPlannedSessions(
  config: RoburformaCredentials,
  days = 7
): Promise<RoburformaResult<PlannedSession[]>> {
  const safeDays = Math.min(28, Math.max(1, Math.round(days)));
  const res = await request<unknown>(config, `/api/v1/external/training-plan?days=${safeDays}`);
  if (!res.success) return { success: false, status: res.status, message: res.message };
  const sessions = parsePlannedSessions(res.data);
  return { success: true, status: res.status, message: `${sessions.length} planerade pass`, data: sessions };
}

/** The user's heart rate zones; data is null when RoburformaAI has none (no age/max HR). */
export async function fetchHeartRateZones(
  config: RoburformaCredentials
): Promise<RoburformaResult<HeartRateProfile | null>> {
  const res = await request<unknown>(config, '/api/v1/external/heart-rate-zones');
  if (!res.success) return { success: false, status: res.status, message: res.message };
  return { success: true, status: res.status, message: 'OK', data: parseRoburformaZones(res.data) };
}

/** Weight and age from the user's RoburformaAI profile; data is null when there is no profile. */
export async function fetchRoburformaBody(
  config: RoburformaCredentials
): Promise<RoburformaResult<RoburformaBody | null>> {
  const res = await request<unknown>(config, '/api/v1/external/profile');
  if (!res.success) return { success: false, status: res.status, message: res.message };
  return { success: true, status: res.status, message: 'OK', data: parseRoburformaBody(res.data) };
}

/**
 * Attempts to revoke the device's RoburformaAI API key on logout.
 * Returns true if the server revoked it (or reports 404 already gone).
 */
export async function revokeRoburformaKey(
  config: RoburformaCredentials & { keyId?: string }
): Promise<boolean> {
  const path = config.keyId
    ? `/api/v1/external/keys/${encodeURIComponent(config.keyId)}`
    : '/api/v1/external/keys/self';
  const res = await request<unknown>(config, path, { method: 'DELETE' });
  return res.success || res.status === 404;
}

export async function logWorkoutToRoburforma(
  config: RoburformaCredentials,
  workout: Workout
): Promise<RoburformaResult> {
  const payload = buildActivityPayload(workout);
  const headers = { 'Idempotency-Key': workout.id };
  let res = await request<unknown>(config, '/api/v1/external/activities', {
    method: 'POST',
    body: payload,
    headers,
  });
  // A server that does not know the `source` field yet may reject it as invalid; the
  // workout matters more than its label, so log it again without the field.
  if (!res.success && (res.status === 400 || res.status === 422)) {
    const { source: _source, ...withoutSource } = payload;
    res = await request<unknown>(config, '/api/v1/external/activities', {
      method: 'POST',
      body: withoutSource,
      headers,
    });
  }
  return {
    success: res.success,
    status: res.status,
    message: res.success ? 'Passet loggades i RoburformaAI.' : res.message,
  };
}
