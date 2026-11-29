import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AppSettings,
  IntegrationConfig,
  IntegrationDeliveryLog,
  IntegrationEventType,
  RoburformaConfig,
  StravaConfig,
  Workout,
} from '../types/workout';
import {
  calculateElevationGain,
  calculatePaceSecondsPerKm,
  calculateSpeedKmh,
  calculateSplits,
  calculateTotalDistance,
  estimateCalories,
  generateSimulatedPoint,
} from '../utils/geo';

const KEYS = {
  WORKOUTS: '@run4fun/workouts_v1',
  INTEGRATION_CONFIG: '@run4fun/integration_config_v1',
  INTEGRATION_LOGS: '@run4fun/integration_logs_v1',
  SETTINGS: '@run4fun/settings_v1',
  PENDING_DELIVERIES: '@run4fun/pending_deliveries_v1',
  // SecureStore keys may only contain alphanumerics, '.', '-' and '_'
  SECRETS: 'run4fun.integration_secrets_v1',
};

export const DEFAULT_STRAVA_CONFIG: StravaConfig = {
  enabled: false,
  accessToken: '',
  refreshToken: '',
  clientId: '',
  clientSecret: '',
  athleteName: '',
  athleteId: undefined,
  autoSync: false,
};

export const DEFAULT_ROBURFORMA_CONFIG: RoburformaConfig = {
  enabled: false,
  baseUrl: 'https://app.roburformaai.app',
  apiKey: '',
  autoLog: true,
};

export const DEFAULT_INTEGRATION_CONFIG: IntegrationConfig = {
  restApiBaseUrl: '',
  restApiKey: '',
  autoSyncOnComplete: true,
  webhooks: [],
  strava: DEFAULT_STRAVA_CONFIG,
  roburforma: DEFAULT_ROBURFORMA_CONFIG,
};

// All read-modify-write operations go through one queue so concurrent writers
// (e.g. saving a workout while a sync marks another as synced) cannot lose updates.
let writeQueue: Promise<unknown> = Promise.resolve();
function withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(fn, fn);
  writeQueue = run.catch(() => undefined);
  return run;
}

function sortNewestFirst(workouts: Workout[]): Workout[] {
  return workouts.sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
  );
}

async function readWorkouts(): Promise<Workout[]> {
  const raw = await AsyncStorage.getItem(KEYS.WORKOUTS);
  if (!raw) return [];
  try {
    return sortNewestFirst(JSON.parse(raw) as Workout[]);
  } catch {
    return [];
  }
}

/**
 * Repository interface designed so local AsyncStorage can easily be swapped
 * for a remote backend/database later without changing UI code.
 */
export interface WorkoutRepository {
  getAll(): Promise<Workout[]>;
  save(workout: Workout): Promise<void>;
  /** Applies `changes` to the latest stored version. Returns null if the workout no longer exists. */
  patch(id: string, changes: Partial<Workout>): Promise<Workout | null>;
  remove(id: string): Promise<void>;
  /** Adds workouts whose id is not already stored. Returns how many were added. */
  importWorkouts(workouts: Workout[]): Promise<number>;
  seedDemoWorkouts(): Promise<Workout[]>;
}

export const localWorkoutRepository: WorkoutRepository = {
  getAll: readWorkouts,

  save(workout: Workout): Promise<void> {
    return withWriteLock(async () => {
      const existing = await readWorkouts();
      const updated = [workout, ...existing.filter((w) => w.id !== workout.id)];
      await AsyncStorage.setItem(KEYS.WORKOUTS, JSON.stringify(updated));
    });
  },

  patch(id: string, changes: Partial<Workout>): Promise<Workout | null> {
    return withWriteLock(async () => {
      const existing = await readWorkouts();
      const current = existing.find((w) => w.id === id);
      if (!current) return null;
      const next: Workout = { ...current, ...changes, id };
      await AsyncStorage.setItem(
        KEYS.WORKOUTS,
        JSON.stringify(existing.map((w) => (w.id === id ? next : w)))
      );
      return next;
    });
  },

  remove(id: string): Promise<void> {
    return withWriteLock(async () => {
      const existing = await readWorkouts();
      await AsyncStorage.setItem(
        KEYS.WORKOUTS,
        JSON.stringify(existing.filter((w) => w.id !== id))
      );
    });
  },

  importWorkouts(workouts: Workout[]): Promise<number> {
    return withWriteLock(async () => {
      const existing = await readWorkouts();
      const ids = new Set(existing.map((w) => w.id));
      const added = workouts.filter((w) => !ids.has(w.id));
      if (added.length > 0) {
        await AsyncStorage.setItem(
          KEYS.WORKOUTS,
          JSON.stringify(sortNewestFirst([...added, ...existing]))
        );
      }
      return added.length;
    });
  },

  async seedDemoWorkouts(): Promise<Workout[]> {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    const specs: {
      id: string;
      title: string;
      activityType: Workout['activityType'];
      daysAgo: number;
      steps: number;
      stepSeconds: number;
    }[] = [
      {
        id: 'demo-run-1',
        title: 'Morgonrunda Djurgården',
        activityType: 'run',
        daysAgo: 1,
        steps: 145,
        stepSeconds: 12,
      },
      {
        id: 'demo-run-2',
        title: 'Tempopass längs vattnet',
        activityType: 'run',
        daysAgo: 3,
        steps: 105,
        stepSeconds: 10,
      },
      {
        id: 'demo-walk-1',
        title: 'Lunchpromenad i solen',
        activityType: 'walk',
        daysAgo: 4,
        steps: 70,
        stepSeconds: 20,
      },
      {
        id: 'demo-cycle-1',
        title: 'Kvällscykling',
        activityType: 'cycle',
        daysAgo: 5,
        steps: 210,
        stepSeconds: 8,
      },
    ];

    const created: Workout[] = specs.map((spec) => {
      const startMs = now - spec.daysAgo * dayMs;
      const route = Array.from({ length: spec.steps }, (_, i) => {
        const pt = generateSimulatedPoint(i, startMs);
        return { ...pt, timestamp: startMs + i * spec.stepSeconds * 1000 };
      });
      const durationSeconds = spec.steps * spec.stepSeconds;
      const distanceMeters = calculateTotalDistance(route);
      return {
        id: spec.id,
        title: spec.title,
        activityType: spec.activityType,
        startedAt: new Date(startMs).toISOString(),
        endedAt: new Date(startMs + durationSeconds * 1000).toISOString(),
        durationSeconds,
        distanceMeters,
        avgPaceSecondsPerKm: calculatePaceSecondsPerKm(distanceMeters, durationSeconds),
        avgSpeedKmh: calculateSpeedKmh(distanceMeters, durationSeconds),
        caloriesEstimate: estimateCalories(spec.activityType, durationSeconds, DEFAULT_SETTINGS.weightKg, distanceMeters),
        elevationGainMeters: calculateElevationGain(route),
        route,
        splits: calculateSplits(route),
        notes: 'Exempelpass genererat av Run4fun',
        syncedAt: null,
      };
    });

    return withWriteLock(async () => {
      const existing = await readWorkouts();
      const existingIds = new Set(existing.map((w) => w.id));
      const merged = sortNewestFirst([
        ...created.filter((c) => !existingIds.has(c.id)),
        ...existing,
      ]);
      await AsyncStorage.setItem(KEYS.WORKOUTS, JSON.stringify(merged));
      return merged;
    });
  },
};

// ---------------------------------------------------------------------------
// Integration config. Secrets (API keys, tokens, webhook secrets) are kept out of
// AsyncStorage and stored in the OS keychain/keystore via expo-secure-store.
// On web, where SecureStore is unavailable, they fall back to AsyncStorage.
// ---------------------------------------------------------------------------

interface IntegrationSecrets {
  restApiKey: string;
  stravaAccessToken: string;
  stravaRefreshToken: string;
  stravaClientSecret: string;
  roburformaApiKey?: string;
  webhookSecrets: Record<string, string>;
}

type SecureStoreModule = typeof import('expo-secure-store');

async function getSecureStore(): Promise<SecureStoreModule | null> {
  try {
    const mod = await import('expo-secure-store');
    return (await mod.isAvailableAsync()) ? mod : null;
  } catch {
    return null;
  }
}

async function readSecrets(): Promise<IntegrationSecrets | null> {
  const store = await getSecureStore();
  const raw = store
    ? await store.getItemAsync(KEYS.SECRETS)
    : await AsyncStorage.getItem(KEYS.SECRETS);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as IntegrationSecrets;
  } catch {
    return null;
  }
}

async function writeSecrets(secrets: IntegrationSecrets): Promise<void> {
  const raw = JSON.stringify(secrets);
  const store = await getSecureStore();
  if (store) {
    await store.setItemAsync(KEYS.SECRETS, raw);
  } else {
    await AsyncStorage.setItem(KEYS.SECRETS, raw);
  }
}

function freshDefaultConfig(): IntegrationConfig {
  return {
    ...DEFAULT_INTEGRATION_CONFIG,
    webhooks: [],
    strava: { ...DEFAULT_STRAVA_CONFIG },
    roburforma: { ...DEFAULT_ROBURFORMA_CONFIG },
  };
}

function hasPlaintextSecrets(config: Partial<IntegrationConfig>): boolean {
  return Boolean(
    config.restApiKey ||
      config.strava?.accessToken ||
      config.strava?.refreshToken ||
      config.strava?.clientSecret ||
      config.roburforma?.apiKey ||
      config.webhooks?.some((w) => w.secret)
  );
}

async function readIntegrationConfig(): Promise<{ config: IntegrationConfig; needsMigration: boolean }> {
  const raw = await AsyncStorage.getItem(KEYS.INTEGRATION_CONFIG);
  let parsed: Partial<IntegrationConfig> = {};
  if (raw) {
    try {
      parsed = JSON.parse(raw) as Partial<IntegrationConfig>;
    } catch {
      parsed = {};
    }
  }
  const base = freshDefaultConfig();
  const config: IntegrationConfig = {
    ...base,
    ...parsed,
    webhooks: (parsed.webhooks ?? []).map((w) => ({ ...w })),
    strava: { ...DEFAULT_STRAVA_CONFIG, ...(parsed.strava || {}) },
    roburforma: { ...DEFAULT_ROBURFORMA_CONFIG, ...(parsed.roburforma || {}) },
  };

  const secrets = await readSecrets();
  if (secrets) {
    config.restApiKey = secrets.restApiKey || config.restApiKey;
    config.roburforma = {
      ...config.roburforma!,
      apiKey: secrets.roburformaApiKey || config.roburforma!.apiKey,
    };
    config.strava = {
      ...config.strava!,
      accessToken: secrets.stravaAccessToken || config.strava!.accessToken,
      refreshToken: secrets.stravaRefreshToken || config.strava!.refreshToken,
      clientSecret: secrets.stravaClientSecret || config.strava!.clientSecret,
    };
    config.webhooks = config.webhooks.map((w) => ({
      ...w,
      secret: secrets.webhookSecrets?.[w.id] || w.secret,
    }));
  }
  return { config, needsMigration: hasPlaintextSecrets(parsed) };
}

async function writeIntegrationConfig(config: IntegrationConfig): Promise<void> {
  const strava = config.strava ?? DEFAULT_STRAVA_CONFIG;
  const roburforma = config.roburforma ?? DEFAULT_ROBURFORMA_CONFIG;
  const webhookSecrets: Record<string, string> = {};
  for (const w of config.webhooks) {
    if (w.secret) webhookSecrets[w.id] = w.secret;
  }
  await writeSecrets({
    restApiKey: config.restApiKey,
    stravaAccessToken: strava.accessToken,
    stravaRefreshToken: strava.refreshToken ?? '',
    stravaClientSecret: strava.clientSecret ?? '',
    roburformaApiKey: roburforma.apiKey,
    webhookSecrets,
  });

  const publicConfig: IntegrationConfig = {
    ...config,
    restApiKey: '',
    webhooks: config.webhooks.map(({ secret: _secret, ...w }) => w),
    strava: { ...strava, accessToken: '', refreshToken: '', clientSecret: '' },
    roburforma: { ...roburforma, apiKey: '' },
  };
  await AsyncStorage.setItem(KEYS.INTEGRATION_CONFIG, JSON.stringify(publicConfig));
}

export async function loadIntegrationConfig(): Promise<IntegrationConfig> {
  const { config, needsMigration } = await readIntegrationConfig();
  if (needsMigration) {
    // Move secrets saved by older versions out of plaintext storage.
    await withWriteLock(() => writeIntegrationConfig(config));
  }
  return config;
}

/**
 * Applies `mutator` to the latest stored config and saves it. Mutators should only
 * touch the fields they intend to change, so concurrent writers (UI edits, Strava
 * token refresh) never overwrite each other with stale copies.
 */
export function updateIntegrationConfig(
  mutator: (current: IntegrationConfig) => IntegrationConfig
): Promise<IntegrationConfig> {
  return withWriteLock(async () => {
    const { config } = await readIntegrationConfig();
    const next = mutator(config);
    await writeIntegrationConfig(next);
    return next;
  });
}

export async function loadIntegrationLogs(): Promise<IntegrationDeliveryLog[]> {
  const raw = await AsyncStorage.getItem(KEYS.INTEGRATION_LOGS);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as IntegrationDeliveryLog[];
  } catch {
    return [];
  }
}

export function appendIntegrationLogs(
  newLogs: IntegrationDeliveryLog[]
): Promise<IntegrationDeliveryLog[]> {
  return withWriteLock(async () => {
    const existing = await loadIntegrationLogs();
    const merged = [...newLogs, ...existing].slice(0, 50); // keep latest 50 deliveries
    await AsyncStorage.setItem(KEYS.INTEGRATION_LOGS, JSON.stringify(merged));
    return merged;
  });
}

export function clearIntegrationLogs(): Promise<void> {
  return withWriteLock(() => AsyncStorage.removeItem(KEYS.INTEGRATION_LOGS));
}

// ---------------------------------------------------------------------------
// App settings
// ---------------------------------------------------------------------------

export const DEFAULT_SETTINGS: AppSettings = {
  weightKg: 75,
  units: 'km',
  weeklyGoalKm: 20,
  voiceCoach: true,
  autoPause: false,
  keepAwake: true,
  haptics: true,
  theme: 'system',
  heartRateDevice: null,
};

export async function loadSettings(): Promise<AppSettings> {
  const raw = await AsyncStorage.getItem(KEYS.SETTINGS);
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function updateSettings(
  mutator: (current: AppSettings) => AppSettings
): Promise<AppSettings> {
  return withWriteLock(async () => {
    const next = mutator(await loadSettings());
    await AsyncStorage.setItem(KEYS.SETTINGS, JSON.stringify(next));
    return next;
  });
}

// ---------------------------------------------------------------------------
// Retry queue for integration deliveries that failed temporarily
// ---------------------------------------------------------------------------

export interface PendingDelivery {
  id: string;
  kind: 'rest' | 'webhook' | 'strava';
  event: IntegrationEventType;
  workoutId: string;
  webhookId?: string;
  /** REST payload or webhook envelope, stored so retries resend the identical delivery. */
  body?: unknown;
  attempts: number;
  nextAttemptAt: number;
  lastError?: string;
}

export type NewDelivery = Pick<PendingDelivery, 'kind' | 'event' | 'workoutId' | 'webhookId' | 'body'>;

/** First retry 30 s after the failure, doubling up to 6 hours. */
export function deliveryBackoffMs(attempts: number): number {
  return Math.min(6 * 60 * 60 * 1000, 30_000 * 2 ** attempts);
}

function deliveryKey(d: NewDelivery): string {
  return `${d.kind}|${d.event}|${d.workoutId}|${d.webhookId ?? ''}`;
}

export async function loadPendingDeliveries(): Promise<PendingDelivery[]> {
  const raw = await AsyncStorage.getItem(KEYS.PENDING_DELIVERIES);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as PendingDelivery[];
  } catch {
    return [];
  }
}

export function updatePendingDeliveries(
  mutator: (current: PendingDelivery[]) => PendingDelivery[]
): Promise<PendingDelivery[]> {
  return withWriteLock(async () => {
    const next = mutator(await loadPendingDeliveries());
    await AsyncStorage.setItem(KEYS.PENDING_DELIVERIES, JSON.stringify(next));
    return next;
  });
}

/** Queues deliveries for retry. A newer delivery for the same target replaces an older one. */
export function enqueueDeliveries(items: NewDelivery[], now = Date.now()): Promise<PendingDelivery[]> {
  const keys = new Set(items.map(deliveryKey));
  return updatePendingDeliveries((current) => [
    ...current.filter((d) => !keys.has(deliveryKey(d))),
    ...items.map((item, i) => ({
      ...item,
      id: `dlv_${now}_${i}_${Math.random().toString(36).slice(2, 7)}`,
      attempts: 0,
      nextAttemptAt: now + deliveryBackoffMs(0),
    })),
  ]);
}
