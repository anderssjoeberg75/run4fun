import { IntegrationConfig, IntegrationDeliveryLog, IntegrationEventEnvelope, Workout } from '../types/workout';
import {
  appendIntegrationLogs,
  deliveryBackoffMs,
  enqueueDeliveries,
  loadIntegrationConfig,
  loadPendingDeliveries,
  localWorkoutRepository,
  PendingDelivery,
  updatePendingDeliveries,
} from '../storage/workoutRepository';
import {
  DeliveryResult,
  dispatchWorkoutEvent,
  isRetryableStatus,
  makeDeliveryLog,
  restWorkoutsUrl,
  sendToRestApi,
  sendToWebhook,
} from './integrations';
import { uploadWorkoutToStrava } from './strava';
import { logWorkoutToRoburforma, normalizeRoburformaUrl } from './roburforma';

/** After this many failed retries a delivery is given up (≈ 1–2 days with backoff). */
export const MAX_DELIVERY_ATTEMPTS = 8;

/**
 * Pushes a newly saved workout to REST/webhooks and Strava. Temporary failures are
 * queued and retried by processDeliveryQueue().
 */
export async function syncCompletedWorkout(workout: Workout): Promise<void> {
  const config = await loadIntegrationConfig();

  if (config.autoSyncOnComplete) {
    const result = await dispatchWorkoutEvent('workout.completed', workout, config);
    if (result.anySuccess) {
      await localWorkoutRepository.patch(workout.id, { syncedAt: new Date().toISOString() });
    }
  }

  if (config.strava?.enabled && config.strava.autoSync && config.strava.accessToken) {
    const res = await uploadWorkoutToStrava(workout, config.strava);
    if (res.success) {
      await localWorkoutRepository.patch(workout.id, {
        stravaSyncedAt: new Date().toISOString(),
        stravaUploadId: res.uploadId ?? null,
        stravaActivityId: res.activityId ?? null,
      });
    } else if (res.retryable) {
      await enqueueDeliveries([{ kind: 'strava', event: 'strava.upload', workoutId: workout.id }]);
    }
  }

  const robur = config.roburforma;
  if (robur?.enabled && robur.autoLog && robur.apiKey.trim()) {
    const res = await logWorkoutToRoburforma(robur, workout);
    await appendIntegrationLogs([
      makeDeliveryLog(
        'RoburformaAI',
        normalizeRoburformaUrl(robur.baseUrl) ?? robur.baseUrl,
        'roburforma.log',
        { ok: res.success, status: res.status, message: res.message },
        workout.id
      ),
    ]);
    if (res.success) {
      await localWorkoutRepository.patch(workout.id, { roburformaSyncedAt: new Date().toISOString() });
    }
  }
}

interface Attempt {
  /** null: the target no longer exists/is disabled — drop the delivery silently. */
  result: DeliveryResult | null;
  retryable: boolean;
  log?: IntegrationDeliveryLog;
}

async function attemptDelivery(
  d: PendingDelivery,
  config: IntegrationConfig,
  workouts: Workout[]
): Promise<Attempt> {
  switch (d.kind) {
    case 'rest': {
      const url = restWorkoutsUrl(config);
      if (!url) return { result: null, retryable: false };
      const result = await sendToRestApi(config, d.event, d.workoutId, d.body);
      if (result.ok && d.event === 'workout.completed') {
        await localWorkoutRepository.patch(d.workoutId, { syncedAt: new Date().toISOString() });
      }
      return {
        result,
        retryable: isRetryableStatus(result.status),
        log: makeDeliveryLog('REST API', url, d.event, result, d.workoutId, '(omförsök)'),
      };
    }
    case 'webhook': {
      const wh = config.webhooks.find((w) => w.id === d.webhookId && w.enabled && w.url.trim());
      if (!wh) return { result: null, retryable: false };
      const result = await sendToWebhook(wh, d.body as IntegrationEventEnvelope);
      if (result.ok && d.event === 'workout.completed') {
        await localWorkoutRepository.patch(d.workoutId, { syncedAt: new Date().toISOString() });
      }
      return {
        result,
        retryable: isRetryableStatus(result.status),
        log: makeDeliveryLog(wh.name || 'Webhook', wh.url.trim(), d.event, result, d.workoutId, '(omförsök)'),
      };
    }
    case 'strava': {
      const workout = workouts.find((w) => w.id === d.workoutId);
      const strava = config.strava;
      if (!workout || workout.stravaSyncedAt || !strava?.enabled || !strava.accessToken) {
        return { result: null, retryable: false };
      }
      // uploadWorkoutToStrava writes its own delivery log
      const res = await uploadWorkoutToStrava(workout, strava);
      if (res.success) {
        await localWorkoutRepository.patch(workout.id, {
          stravaSyncedAt: new Date().toISOString(),
          stravaUploadId: res.uploadId ?? null,
          stravaActivityId: res.activityId ?? null,
        });
      }
      return {
        result: { ok: res.success, status: null, message: res.message },
        retryable: Boolean(res.retryable),
      };
    }
  }
}

export interface QueueRunResult {
  delivered: number;
  failed: number;
  remaining: number;
}

async function runQueue(now: number): Promise<QueueRunResult> {
  const due = (await loadPendingDeliveries()).filter((d) => d.nextAttemptAt <= now);
  if (due.length === 0) {
    return { delivered: 0, failed: 0, remaining: (await loadPendingDeliveries()).length };
  }

  const config = await loadIntegrationConfig();
  const workouts = await localWorkoutRepository.getAll();
  const finished = new Set<string>();
  const rescheduled = new Map<string, PendingDelivery>();
  const logs: IntegrationDeliveryLog[] = [];
  let delivered = 0;
  let failed = 0;

  for (const d of due) {
    const attempt = await attemptDelivery(d, config, workouts);
    if (attempt.log) logs.push(attempt.log);

    if (!attempt.result || attempt.result.ok) {
      if (attempt.result?.ok) delivered += 1;
      finished.add(d.id);
      continue;
    }

    const attempts = d.attempts + 1;
    if (!attempt.retryable || attempts >= MAX_DELIVERY_ATTEMPTS) {
      failed += 1;
      finished.add(d.id);
    } else {
      rescheduled.set(d.id, {
        ...d,
        attempts,
        nextAttemptAt: now + deliveryBackoffMs(attempts),
        lastError: attempt.result.message,
      });
    }
  }

  if (logs.length > 0) await appendIntegrationLogs(logs);
  const remaining = await updatePendingDeliveries((current) =>
    current.filter((d) => !finished.has(d.id)).map((d) => rescheduled.get(d.id) ?? d)
  );
  return { delivered, failed, remaining: remaining.length };
}

let running: Promise<QueueRunResult> | null = null;

/** Retries all due deliveries. Concurrent calls share one run. */
export function processDeliveryQueue(now = Date.now()): Promise<QueueRunResult> {
  if (!running) {
    running = runQueue(now).finally(() => {
      running = null;
    });
  }
  return running;
}
