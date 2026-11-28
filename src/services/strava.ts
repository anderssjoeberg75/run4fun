import {
  ActivityType,
  StravaConfig,
  Workout,
} from '../types/workout';
import { appendIntegrationLogs } from '../storage/workoutRepository';
import { workoutToGpx } from '../utils/geo';

const STRAVA_API_BASE = 'https://www.strava.com/api/v3';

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
}> {
  if (!config.enabled || !config.accessToken.trim()) {
    return {
      success: false,
      message: 'Strava-synk är inte aktiverat eller saknar token.',
    };
  }

  const gpxContent = workoutToGpx(workout);
  const stravaMeta = mapActivityTypeToStrava(workout.activityType);
  const description = buildStravaDescription(workout);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const formData = new FormData();

    // Create file blob if available (standard in web & modern RN fetch)
    if (typeof Blob !== 'undefined') {
      const gpxBlob = new Blob([gpxContent], { type: 'application/gpx+xml' });
      formData.append('file', gpxBlob, `${workout.id}.gpx`);
    } else {
      formData.append('file', gpxContent as any);
    }

    formData.append('data_type', 'gpx');
    formData.append('name', workout.title);
    formData.append('description', description);
    formData.append('activity_type', stravaMeta.type.toLowerCase());
    formData.append('trainer', '0');
    formData.append('commute', '0');

    const res = await fetch(`${STRAVA_API_BASE}/uploads`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.accessToken.trim()}`,
      },
      body: formData,
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => null)) as StravaUploadResponse | null;

    if (res.ok && data?.id) {
      const uploadId = data.id;
      const activityId = data.activity_id || undefined;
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
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Builds the Strava OAuth authorization URL (used in the 1-click connect flow).
 */
export function getStravaAuthorizeUrl(clientId: string, redirectUri: string): string {
  const cleanClientId = clientId.trim() || '12345';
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
  athlete?: StravaAthlete;
  message: string;
}> {
  if (!code.trim()) {
    return { success: false, message: 'Ingen auktoriseringskod mottagen från Strava.' };
  }

  try {
    const res = await fetch('https://www.strava.com/oauth/token', {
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
