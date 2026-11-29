import { ActivityType, RoburformaConfig, Workout } from '../types/workout';

/**
 * RoburformaAI integration (https://app.roburformaai.app).
 *
 * Uses the External REST API with a personal API key (`hck_...`) created in
 * RoburformaAI under Inställningar → API-nycklar:
 *   GET  /api/v1/external/status         – verify the key
 *   GET  /api/v1/external/training-plan  – upcoming planned sessions
 *   POST /api/v1/external/activities     – log a finished workout (scope 'write')
 */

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

function isLocalHost(host: string): boolean {
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  );
}

/**
 * Returns a clean base URL, or null if it is unsafe/invalid. Plain http is only
 * allowed for local network addresses so the API key is never sent unencrypted.
 */
export function normalizeRoburformaUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return DEFAULT_ROBURFORMA_URL;
  const withScheme = /^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol === 'http:' && !isLocalHost(url.hostname)) return null;
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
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
}

/** Maps a workout to RoburformaAI's ManualActivityRequest schema (local date/time). */
export function buildActivityPayload(workout: Workout): RoburformaActivityPayload {
  const start = new Date(workout.startedAt);
  const payload: RoburformaActivityPayload = {
    date: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    start_time: `${pad(start.getHours())}:${pad(start.getMinutes())}`,
    duration_minutes: Math.max(1, Math.round(workout.durationSeconds / 60)),
    activity_type: ACTIVITY_TO_SPORT[workout.activityType] ?? 'other',
    activity_name: (workout.title || 'Run4fun-pass').slice(0, 160),
    notes: workout.plannedSessionId
      ? `Loggat från Run4fun (planerat pass ${workout.plannedSessionId})`
      : 'Loggat från Run4fun',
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
  config: Pick<RoburformaConfig, 'baseUrl' | 'apiKey'>,
  path: string,
  init: { method?: 'GET' | 'POST'; body?: unknown } = {}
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
        ? 'API-nyckeln är ogiltig, har gått ut eller saknar behörighet.'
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

export async function testRoburformaConnection(
  config: Pick<RoburformaConfig, 'baseUrl' | 'apiKey'>
): Promise<RoburformaResult<{ scopes?: string[] }>> {
  const res = await request<{ scopes?: string[] }>(config, '/api/v1/external/status');
  if (!res.success) return res;
  const scopes = res.data?.scopes ?? [];
  return {
    ...res,
    message: scopes.includes('write')
      ? 'Ansluten med läs- och skrivbehörighet.'
      : 'Ansluten (endast läsbehörighet – pass kan inte loggas tillbaka).',
  };
}

export async function fetchPlannedSessions(
  config: Pick<RoburformaConfig, 'baseUrl' | 'apiKey'>,
  days = 7
): Promise<RoburformaResult<PlannedSession[]>> {
  const safeDays = Math.min(28, Math.max(1, Math.round(days)));
  const res = await request<unknown>(config, `/api/v1/external/training-plan?days=${safeDays}`);
  if (!res.success) return { success: false, status: res.status, message: res.message };
  const sessions = parsePlannedSessions(res.data);
  return { success: true, status: res.status, message: `${sessions.length} planerade pass`, data: sessions };
}

export async function logWorkoutToRoburforma(
  config: Pick<RoburformaConfig, 'baseUrl' | 'apiKey'>,
  workout: Workout
): Promise<RoburformaResult> {
  const res = await request<unknown>(config, '/api/v1/external/activities', {
    method: 'POST',
    body: buildActivityPayload(workout),
  });
  return {
    success: res.success,
    status: res.status,
    message: res.success ? 'Passet loggades i RoburformaAI.' : res.message,
  };
}
