import {
  ActivityType,
  StravaConfig,
  Workout,
} from '../types/workout';
import { appendIntegrationLogs, updateIntegrationConfig } from '../storage/workoutRepository';
import { workoutToGpx } from '../utils/geo';

const STRAVA_API_BASE = 'https://www.strava.com/api/v3';
const STRAVA_TOKEN_URL = 'https://www.strava.com/oauth/token';

const isReactNative =
  typeof navigator !== 'undefined' && (navigator as { product?: string }).product === 'ReactNative';

/**
 * React Native's FormData ignores the filename argument and its native networking layer
 * rejects Blob parts ("Unrecognized FormData part"). It does accept `{ string, name, type }`,
 * which is sent as a file part. Browsers need a real Blob.
 */
export function appendGpxFile(formData: FormData, gpx: string, filename: string): void {
  const type = 'application/gpx+xml';
  if (isReactNative || typeof Blob === 'undefined') {
    formData.append('file', { string: gpx, name: filename, type } as unknown as Blob);
  } else {
    formData.append('file', new Blob([gpx], { type }), filename);
  }
}

function canRefresh(config: StravaConfig): boolean {
  return Boolean(config.refreshToken?.trim() && config.clientId?.trim() && config.clientSecret?.trim());
}

/** True when the token is known to expire within the next minute. */
export function isStravaTokenExpired(config: StravaConfig, nowMs = Date.now()): boolean {
  return typeof config.expiresAt === 'number' && config.expiresAt * 1000 - 60_000 <= nowMs;
}

/**
 * Exchanges the refresh token for a new access token (Strava access tokens live 6 hours)
 * and persists it. Returns the updated config, or null if refreshing is not possible.
 */
export async function refreshStravaToken(config: StravaConfig): Promise<StravaConfig | null> {
  if (!canRefresh(config)) return null;
  try {
    const res = await fetch(STRAVA_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        client_id: config.clientId!.trim(),
        client_secret: config.clientSecret!.trim(),
        refresh_token: config.refreshToken!.trim(),
        grant_type: 'refresh_token',
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.access_token) return null;

    const tokens = {
      accessToken: data.access_token as string,
      refreshToken: (data.refresh_token as string | undefined) ?? config.refreshToken,
      expiresAt: data.expires_at as number | undefined,
    };
    await updateIntegrationConfig((current) => ({
      ...current,
      strava: { ...(current.strava ?? config), ...tokens },
    }));
    return { ...config, ...tokens };
  } catch {
    return null;
  }
}

/**
 * Polls Strava until the uploaded file has been processed into an activity.
 * Upload responses almost never contain the activity id immediately.
 */
async function waitForStravaActivityId(
  uploadId: number | string,
  accessToken: string,
  attempts = 5,
  delayMs = 2000
): Promise<number | undefined> {
  for (let i = 0; i < attempts; i++) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    try {
      const res = await fetch(`${STRAVA_API_BASE}/uploads/${uploadId}`, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      });
      const data = (await res.json().catch(() => null)) as StravaUploadResponse | null;
      if (!res.ok || data?.error) return undefined;
      if (data?.activity_id) return data.activity_id;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export interface StravaAthlete {
  id: number;
  firstname: string;
  lastname: string;
  profile?: string;
  city?: string;
  country?: string;
}

export interface StravaUploadResponse {
  id: number;
  id_str?: string;
  external_id?: string;
  error?: string | null;
  status: string;
  activity_id?: number | null;
}

/**
 * Maps Run4fun activity types to Strava's official activity and sport types.
 */
export function mapActivityTypeToStrava(activity: ActivityType): {
  type: 'Run' | 'Ride' | 'Walk';
  sport_type: 'Run' | 'TrailRun' | 'Ride' | 'Walk';
} {
  switch (activity) {
    case 'run':
      return { type: 'Run', sport_type: 'Run' };
    case 'trail':
      return { type: 'Run', sport_type: 'TrailRun' };
    case 'walk':
      return { type: 'Walk', sport_type: 'Walk' };
    case 'cycle':
      return { type: 'Ride', sport_type: 'Ride' };
    default:
      return { type: 'Run', sport_type: 'Run' };
  }
}

/**
 * Builds an activity description for Strava.
 */
export function buildStravaDescription(workout: Workout): string {
  const distKm = (workout.distanceMeters / 1000).toFixed(2);
  const min = Math.floor(workout.durationSeconds / 60);
  const sec = workout.durationSeconds % 60;
  const durStr = `${min}:${sec < 10 ? '0' : ''}${sec}`;

  const paceStr = workout.avgPaceSecondsPerKm
    ? `${Math.floor(workout.avgPaceSecondsPerKm / 60)}:${Math.floor(workout.avgPaceSecondsPerKm % 60)
        .toString()
        .padStart(2, '0')} /km`
    : '--:--';

  const parts = [
    `Distans: ${distKm} km`,
    `Tid: ${durStr}`,
    `Snittempo: ${paceStr}`,
  ];

  if (workout.elevationGainMeters > 0) {
    parts.push(`Höjdskillnad: +${workout.elevationGainMeters} m`);
  }
  if (workout.caloriesEstimate > 0) {
    parts.push(`Kalorier: ${workout.caloriesEstimate} kcal`);
  }
  if (workout.notes) {
    parts.push(`Anteckningar: ${workout.notes}`);
  }

  parts.push('Registrerad med Run4fun 🏃‍♂️');
  return parts.join(' | ');
}

/**
 * Tests connection to Strava API using the provided access token.
 */
export async function testStravaConnection(
  accessToken: string
): Promise<{
  success: boolean;
  athlete?: StravaAthlete;
  message: string;
  statusCode: number | null;
}> {
  if (!accessToken.trim()) {
    return {
      success: false,
      message: 'Ingen Strava Access Token angiven.',
      statusCode: null,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(`${STRAVA_API_BASE}/athlete`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken.trim()}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    const data = await res.json().catch(() => null);

    const success = res.ok && Boolean(data?.id);
    const athleteName = success
      ? `${data.firstname || ''} ${data.lastname || ''}`.trim() || `ID: ${data.id}`
      : undefined;

    const message = success
      ? `Ansluten till Strava som ${athleteName} (ID: ${data.id})`
      : `Strava-fel ${res.status}: ${data?.message || res.statusText || 'Ogiltig token'}`;

    await appendIntegrationLogs([
      {
        id: `log_strava_test_${Date.now()}`,
        timestamp: new Date().toISOString(),
        targetName: 'Strava API',
        targetUrl: `${STRAVA_API_BASE}/athlete`,
        event: 'strava.test',
        statusCode: res.status,
        success,
        message,
      },
    ]);

    return {
      success,
      athlete: success ? (data as StravaAthlete) : undefined,
      message,
      statusCode: res.status,
    };
  } catch (err: unknown) {
    const msg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'Timeout mot Strava efter 8s'
          : err.message
        : 'Okänt anslutningsfel mot Strava';

    await appendIntegrationLogs([
      {
        id: `log_strava_test_${Date.now()}`,
        timestamp: new Date().toISOString(),
        targetName: 'Strava API',
        targetUrl: `${STRAVA_API_BASE}/athlete`,
        event: 'strava.test',
        statusCode: null,
        success: false,
        message: msg,
      },
    ]);

    return { success: false, message: msg, statusCode: null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Uploads a completed workout with all GPS route coordinates, timestamps, and splits
 * to Strava via the official GPX Upload endpoint (/api/v3/uploads).
 */
export async function uploadWorkoutToStrava(
  workout: Workout,
  config: StravaConfig
): Promise<{
  success: boolean;
  uploadId?: number | string;
  activityId?: number | string;
  message: string;
  /** True when the failure is temporary (offline, timeout, 5xx/429) and worth retrying. */
  retryable?: boolean;
}> {
  if (!config.enabled || !config.accessToken.trim()) {
    return {
      success: false,
      message: 'Strava-synk är inte aktiverat eller saknar token.',
    };
  }

  let activeConfig = config;
  if (isStravaTokenExpired(activeConfig)) {
    activeConfig = (await refreshStravaToken(activeConfig)) ?? activeConfig;
  }

  const gpxContent = workoutToGpx(workout);
  const stravaMeta = mapActivityTypeToStrava(workout.activityType);
  const description = buildStravaDescription(workout);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  const postUpload = (accessToken: string) => {
    const formData = new FormData();
    appendGpxFile(formData, gpxContent, `${workout.id}.gpx`);
    formData.append('data_type', 'gpx');
    formData.append('external_id', workout.id);
    formData.append('name', workout.title);
    formData.append('description', description);
    formData.append('activity_type', stravaMeta.type.toLowerCase());
    formData.append('sport_type', stravaMeta.sport_type);
    formData.append('trainer', '0');
    formData.append('commute', '0');

    return fetch(`${STRAVA_API_BASE}/uploads`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken.trim()}`,
      },
      body: formData,
      signal: controller.signal,
    });
  };

  try {
    let res = await postUpload(activeConfig.accessToken);
    if (res.status === 401) {
      const refreshed = await refreshStravaToken(activeConfig);
      if (refreshed) {
        activeConfig = refreshed;
        res = await postUpload(activeConfig.accessToken);
      }
    }

    const data = (await res.json().catch(() => null)) as StravaUploadResponse | null;

    if (res.ok && data?.id) {
      const uploadId = data.id_str ?? data.id;
      const activityId =
        data.activity_id ||
        (data.error ? undefined : await waitForStravaActivityId(uploadId, activeConfig.accessToken.trim()));
      const successMessage = `Passet "${workout.title}" har laddats upp till Strava (Upload ID: ${uploadId}).`;

      await appendIntegrationLogs([
        {
          id: `log_strava_${Date.now()}`,
          timestamp: new Date().toISOString(),
          targetName: 'Strava Uploads',
          targetUrl: `${STRAVA_API_BASE}/uploads`,
          event: 'strava.upload',
          statusCode: res.status,
          success: true,
          message: successMessage,
          workoutId: workout.id,
        },
      ]);

      return {
        success: true,
        uploadId,
        activityId,
        message: successMessage,
      };
    }

    const errorMsg = data?.error || data?.status || `HTTP ${res.status}: ${res.statusText}`;
    const failMessage = `Strava-uppladdning misslyckades: ${errorMsg}`;

    await appendIntegrationLogs([
      {
        id: `log_strava_${Date.now()}`,
        timestamp: new Date().toISOString(),
        targetName: 'Strava Uploads',
        targetUrl: `${STRAVA_API_BASE}/uploads`,
        event: 'strava.upload',
        statusCode: res.status,
        success: false,
        message: failMessage,
        workoutId: workout.id,
      },
    ]);

    return {
      success: false,
      message: failMessage,
      retryable: res.status === 408 || res.status === 429 || res.status >= 500,
    };
  } catch (err: unknown) {
    const errorText =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'Uppladdning mot Strava tog för lång tid (timeout 15s).'
          : err.message
        : 'Okänt nätverksfel vid uppladdning till Strava.';

    await appendIntegrationLogs([
      {
        id: `log_strava_${Date.now()}`,
        timestamp: new Date().toISOString(),
        targetName: 'Strava Uploads',
        targetUrl: `${STRAVA_API_BASE}/uploads`,
        event: 'strava.upload',
        statusCode: null,
        success: false,
        message: errorText,
        workoutId: workout.id,
      },
    ]);

    return {
      success: false,
      message: errorText,
      retryable: true,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Builds the Strava OAuth authorization URL (used in the 1-click connect flow).
 */
export function getStravaAuthorizeUrl(clientId: string, redirectUri: string): string {
  const cleanClientId = clientId.trim();
  if (!cleanClientId) {
    throw new Error('Strava Client ID saknas.');
  }
  const cleanRedirectUri = redirectUri.trim();
  return (
    `https://www.strava.com/oauth/mobile/authorize` +
    `?client_id=${encodeURIComponent(cleanClientId)}` +
    `&redirect_uri=${encodeURIComponent(cleanRedirectUri)}` +
    `&response_type=code` +
    `&approval_prompt=auto` +
    `&scope=read,activity:write`
  );
}

/**
 * Exchanges the OAuth authorization code returned by Strava for access & refresh tokens.
 */
export async function exchangeStravaAuthCode(
  code: string,
  clientId: string,
  clientSecret: string
): Promise<{
  success: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  athlete?: StravaAthlete;
  message: string;
}> {
  if (!code.trim()) {
    return { success: false, message: 'Ingen auktoriseringskod mottagen från Strava.' };
  }

  try {
    const res = await fetch(STRAVA_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        client_id: clientId.trim(),
        client_secret: clientSecret.trim(),
        code: code.trim(),
        grant_type: 'authorization_code',
      }),
    });

    const data = await res.json().catch(() => null);

    if (res.ok && data?.access_token) {
      return {
        success: true,
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: data.expires_at,
        athlete: data.athlete as StravaAthlete,
        message: 'Strava-kontot anslöts framgångsrikt!',
      };
    }

    const err = data?.message || data?.errors?.[0]?.field || res.statusText || 'Kunde inte växla kod';
    return {
      success: false,
      message: `Kunde inte slutföra Strava-anslutningen: ${err}`,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Nätverksfel vid Strava-auktorisering';
    return { success: false, message: msg };
  }
}
