import {
  IntegrationConfig,
  IntegrationDeliveryLog,
  IntegrationEventEnvelope,
  IntegrationEventType,
  Workout,
} from '../types/workout';
import {
  appendIntegrationLogs,
  loadIntegrationConfig,
} from '../storage/workoutRepository';
import { hmacSha256Hex } from '../utils/hmac';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function buildEventEnvelope<T>(
  event: IntegrationEventType,
  data: T
): IntegrationEventEnvelope<T> {
  return {
    id: makeId('evt'),
    event,
    source: 'run4fun',
    version: '1.0',
    timestamp: new Date().toISOString(),
    data,
  };
}

/**
 * Strips heavy route metadata or formats a clean JSON payload for external systems.
 */
export function buildWorkoutPayload(workout: Workout) {
  return {
    id: workout.id,
    title: workout.title,
    activityType: workout.activityType,
    startedAt: workout.startedAt,
    endedAt: workout.endedAt,
    durationSeconds: workout.durationSeconds,
    distanceMeters: Math.round(workout.distanceMeters),
    distanceKm: Number((workout.distanceMeters / 1000).toFixed(3)),
    avgPaceSecondsPerKm: workout.avgPaceSecondsPerKm
      ? Math.round(workout.avgPaceSecondsPerKm)
      : null,
    avgSpeedKmh: Number(workout.avgSpeedKmh.toFixed(2)),
    caloriesEstimate: workout.caloriesEstimate,
    elevationGainMeters: workout.elevationGainMeters,
    splits: workout.splits,
    routePointsCount: workout.route.length,
    route: workout.route.map((pt) => ({
      lat: pt.latitude,
      lng: pt.longitude,
      alt: pt.altitude ?? null,
      ts: pt.timestamp,
    })),
    notes: workout.notes ?? null,
  };
}

/**
 * Signature header for webhook receivers: `sha256=<hex HMAC-SHA256 of the raw body>`.
 * The secret itself is never sent over the wire.
 */
export function signWebhookBody(secret: string, body: string): string {
  return `sha256=${hmacSha256Hex(secret, body)}`;
}

async function postJsonWithTimeout(
  url: string,
  body: unknown,
  headers: Record<string, string>,
  signingSecret?: string,
  timeoutMs = 8000
): Promise<{ ok: boolean; status: number | null; message: string }> {
  const json = JSON.stringify(body);
  if (signingSecret) {
    headers = { ...headers, 'X-Run4fun-Signature': signWebhookBody(signingSecret, json) };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Run4fun-Source': 'run4fun-mobile',
        ...headers,
      },
      body: json,
      signal: controller.signal,
    });

    const text = await res.text().catch(() => '');
    return {
      ok: res.ok,
      status: res.status,
      message: res.ok
        ? `HTTP ${res.status} OK`
        : `HTTP ${res.status}: ${text.slice(0, 120) || res.statusText}`,
    };
  } catch (err: unknown) {
    const msg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? `Timeout efter ${timeoutMs / 1000}s`
          : err.message
        : 'Okänt nätverksfel';
    return { ok: false, status: null, message: msg };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Dispatches a workout event to the configured REST API (POST /workouts)
 * and all enabled webhooks subscribed to the event.
 */
export async function dispatchWorkoutEvent(
  event: 'workout.completed' | 'workout.deleted',
  workout: Workout,
  overrideConfig?: IntegrationConfig
): Promise<{ logs: IntegrationDeliveryLog[]; anySuccess: boolean }> {
  const config = overrideConfig ?? (await loadIntegrationConfig());
  const payload =
    event === 'workout.completed'
      ? buildWorkoutPayload(workout)
      : { id: workout.id, deletedAt: new Date().toISOString() };

  const envelope = buildEventEnvelope(event, payload);
  const logs: IntegrationDeliveryLog[] = [];

  // 1. Optional REST API sync (only on completed)
  if (event === 'workout.completed' && config.restApiBaseUrl.trim()) {
    const baseUrl = config.restApiBaseUrl.trim().replace(/\/+$/, '');
    const targetUrl = `${baseUrl}/workouts`;
    const headers: Record<string, string> = {};
    if (config.restApiKey.trim()) {
      headers.Authorization = `Bearer ${config.restApiKey.trim()}`;
    }

    const result = await postJsonWithTimeout(targetUrl, payload, headers);
    logs.push({
      id: makeId('log'),
      timestamp: new Date().toISOString(),
      targetName: 'REST API',
      targetUrl,
      event,
      statusCode: result.status,
      success: result.ok,
      message: result.message,
      workoutId: workout.id,
    });
  }

  // 2. Enabled webhooks subscribed to this event
  const activeHooks = config.webhooks.filter(
    (wh) => wh.enabled && wh.url.trim() && wh.events.includes(event)
  );

  for (const wh of activeHooks) {
    const headers: Record<string, string> = {
      'X-Run4fun-Event': event,
      'X-Run4fun-Delivery': envelope.id,
    };
    const result = await postJsonWithTimeout(
      wh.url.trim(),
      envelope,
      headers,
      wh.secret?.trim() || undefined
    );
    logs.push({
      id: makeId('log'),
      timestamp: new Date().toISOString(),
      targetName: wh.name || 'Webhook',
      targetUrl: wh.url.trim(),
      event,
      statusCode: result.status,
      success: result.ok,
      message: result.message,
      workoutId: workout.id,
    });
  }

  if (logs.length > 0) {
    await appendIntegrationLogs(logs);
  }

  return {
    logs,
    anySuccess: logs.some((l) => l.success),
  };
}

/**
 * Sends a test "ping" event to a single webhook or REST API endpoint.
 */
export async function sendTestPing(
  targetName: string,
  targetUrl: string,
  secretOrApiKey?: string,
  mode: 'webhook' | 'rest' = 'webhook'
): Promise<IntegrationDeliveryLog> {
  const envelope = buildEventEnvelope('ping', {
    message: 'Hej från Run4fun! Kopplingen fungerar.',
    appVersion: '1.0.0',
  });

  const headers: Record<string, string> = {
    'X-Run4fun-Event': 'ping',
    'X-Run4fun-Delivery': envelope.id,
  };

  const secret = secretOrApiKey?.trim() || undefined;
  if (secret && mode === 'rest') {
    headers.Authorization = `Bearer ${secret}`;
  }

  const result = await postJsonWithTimeout(
    targetUrl.trim(),
    envelope,
    headers,
    mode === 'webhook' ? secret : undefined
  );
  const log: IntegrationDeliveryLog = {
    id: makeId('log'),
    timestamp: new Date().toISOString(),
    targetName,
    targetUrl: targetUrl.trim(),
    event: 'ping',
    statusCode: result.status,
    success: result.ok,
    message: result.message,
  };

  await appendIntegrationLogs([log]);
  return log;
}
