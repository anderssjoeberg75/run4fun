import {
  IntegrationConfig,
  IntegrationDeliveryLog,
  IntegrationEventEnvelope,
  IntegrationEventType,
  WebhookEndpoint,
  Workout,
} from '../types/workout';
import {
  appendIntegrationLogs,
  enqueueDeliveries,
  loadIntegrationConfig,
  NewDelivery,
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
 * Signature header for webhook receivers:
 * `t=<unix seconds>,sha256=<hex HMAC-SHA256 of "<t>.<raw body>">`.
 * Including the timestamp lets receivers reject replayed requests. The secret itself
 * is never sent over the wire.
 */
export function signWebhookBody(
  secret: string,
  body: string,
  timestampSeconds = Math.floor(Date.now() / 1000)
): string {
  return `t=${timestampSeconds},sha256=${hmacSha256Hex(secret, `${timestampSeconds}.${body}`)}`;
}

export interface DeliveryResult {
  ok: boolean;
  status: number | null;
  message: string;
}

/** Network errors, timeouts, 408, 429 and 5xx are worth retrying; other 4xx are not. */
export function isRetryableStatus(status: number | null): boolean {
  return status === null || status === 408 || status === 429 || status >= 500;
}

async function postJsonWithTimeout(
  url: string,
  body: unknown,
  headers: Record<string, string>,
  signingSecret?: string,
  timeoutMs = 8000
): Promise<DeliveryResult> {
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

export function restWorkoutsUrl(config: IntegrationConfig): string | null {
  const base = config.restApiBaseUrl.trim().replace(/\/+$/, '');
  return base ? `${base}/workouts` : null;
}

/** POSTs a workout payload to the REST API. Idempotency-Key lets the server drop duplicates on retry. */
export function sendToRestApi(
  config: IntegrationConfig,
  event: IntegrationEventType,
  workoutId: string,
  payload: unknown
): Promise<DeliveryResult> {
  const url = restWorkoutsUrl(config)!;
  const headers: Record<string, string> = { 'Idempotency-Key': `${workoutId}:${event}` };
  if (config.restApiKey.trim()) {
    headers.Authorization = `Bearer ${config.restApiKey.trim()}`;
  }
  return postJsonWithTimeout(url, payload, headers);
}

/** POSTs an event envelope to a webhook. Retries reuse the same envelope (and delivery id). */
export function sendToWebhook(
  wh: WebhookEndpoint,
  envelope: IntegrationEventEnvelope
): Promise<DeliveryResult> {
  return postJsonWithTimeout(
    wh.url.trim(),
    envelope,
    {
      'X-Run4fun-Event': envelope.event,
      'X-Run4fun-Delivery': envelope.id,
      'Idempotency-Key': envelope.id,
    },
    wh.secret?.trim() || undefined
  );
}

export function makeDeliveryLog(
  targetName: string,
  targetUrl: string,
  event: IntegrationEventType,
  result: DeliveryResult,
  workoutId?: string,
  note = ''
): IntegrationDeliveryLog {
  return {
    id: makeId('log'),
    timestamp: new Date().toISOString(),
    targetName,
    targetUrl,
    event,
    statusCode: result.status,
    success: result.ok,
    message: note ? `${result.message} ${note}` : result.message,
    workoutId,
  };
}

/**
 * Dispatches a workout event to the configured REST API (POST /workouts)
 * and all enabled webhooks subscribed to the event. Deliveries that fail with a
 * temporary error (offline, timeout, 5xx) are queued and retried later.
 */
export async function dispatchWorkoutEvent(
  event: 'workout.completed' | 'workout.deleted',
  workout: Workout,
  overrideConfig?: IntegrationConfig
): Promise<{ logs: IntegrationDeliveryLog[]; anySuccess: boolean; queued: number }> {
  const config = overrideConfig ?? (await loadIntegrationConfig());
  const payload =
    event === 'workout.completed'
      ? buildWorkoutPayload(workout)
      : { id: workout.id, deletedAt: new Date().toISOString() };

  const envelope = buildEventEnvelope(event, payload);
  const logs: IntegrationDeliveryLog[] = [];
  const toQueue: NewDelivery[] = [];
  const retryNote = '(försöker igen senare)';

  // 1. Optional REST API sync (only on completed)
  const restUrl = restWorkoutsUrl(config);
  if (event === 'workout.completed' && restUrl) {
    const result = await sendToRestApi(config, event, workout.id, payload);
    const retry = !result.ok && isRetryableStatus(result.status);
    if (retry) toQueue.push({ kind: 'rest', event, workoutId: workout.id, body: payload });
    logs.push(makeDeliveryLog('REST API', restUrl, event, result, workout.id, retry ? retryNote : ''));
  }

  // 2. Enabled webhooks subscribed to this event
  const activeHooks = config.webhooks.filter(
    (wh) => wh.enabled && wh.url.trim() && wh.events.includes(event)
  );

  for (const wh of activeHooks) {
    const result = await sendToWebhook(wh, envelope);
    const retry = !result.ok && isRetryableStatus(result.status);
    if (retry) {
      toQueue.push({ kind: 'webhook', event, workoutId: workout.id, webhookId: wh.id, body: envelope });
    }
    logs.push(
      makeDeliveryLog(wh.name || 'Webhook', wh.url.trim(), event, result, workout.id, retry ? retryNote : '')
    );
  }

  if (logs.length > 0) {
    await appendIntegrationLogs(logs);
  }
  if (toQueue.length > 0) {
    await enqueueDeliveries(toQueue);
  }

  return {
    logs,
    anySuccess: logs.some((l) => l.success),
    queued: toQueue.length,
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
