import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppSettings, RoburformaAccount, Workout } from '../types/workout';
import { normalizeWorkout } from '../services/backup';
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
  SETTINGS: '@run4fun/settings_v1',
  ROBURFORMA_ACCOUNT: '@run4fun/roburforma_account_v1',
  // SecureStore keys may only contain alphanumerics, '.', '-' and '_'
  ROBURFORMA_KEY: 'run4fun.roburforma_api_key_v1',
  RUN4FUN_SYNC_TOKEN: 'run4fun.sync_token_v1',
  // Left over from older versions (Strava/REST/webhooks); removed on logout/login.
  LEGACY: [
    '@run4fun/integration_config_v1',
    '@run4fun/integration_logs_v1',
    '@run4fun/pending_deliveries_v1',
  ],
  LEGACY_SECRETS: 'run4fun.integration_secrets_v1',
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
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid = parsed
      .map(normalizeWorkout)
      .filter((w): w is Workout => w !== null);
    return sortNewestFirst(valid);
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
// RoburformaAI account. The password is never stored: logging in mints a personal
// API key, which is kept in the OS keychain/keystore via expo-secure-store
// (AsyncStorage fallback on web, where SecureStore is unavailable).
// ---------------------------------------------------------------------------

type SecureStoreModule = typeof import('expo-secure-store');

async function getSecureStore(): Promise<SecureStoreModule | null> {
  try {
    const mod = await import('expo-secure-store');
    return (await mod.isAvailableAsync()) ? mod : null;
  } catch {
    return null;
  }
}

async function readSecret(key: string): Promise<string | null> {
  const store = await getSecureStore();
  return store ? store.getItemAsync(key) : AsyncStorage.getItem(key);
}

async function writeSecret(key: string, value: string): Promise<void> {
  const store = await getSecureStore();
  if (store) await store.setItemAsync(key, value);
  else await AsyncStorage.setItem(key, value);
}

async function deleteSecret(key: string): Promise<void> {
  const store = await getSecureStore();
  if (store) await store.deleteItemAsync(key);
  else await AsyncStorage.removeItem(key);
}

async function removeLegacyIntegrationData(): Promise<void> {
  await AsyncStorage.multiRemove(KEYS.LEGACY).catch(() => undefined);
  await deleteSecret(KEYS.LEGACY_SECRETS).catch(() => undefined);
}

/** The signed-in RoburformaAI account, or null when logged out. */
export async function loadRoburformaAccount(): Promise<RoburformaAccount | null> {
  const [raw, apiKey] = await Promise.all([
    AsyncStorage.getItem(KEYS.ROBURFORMA_ACCOUNT),
    readSecret(KEYS.ROBURFORMA_KEY),
  ]);
  if (!raw || !apiKey) return null;
  try {
    const stored = JSON.parse(raw) as Partial<Omit<RoburformaAccount, 'apiKey'>>;
    if (!stored.email || !stored.baseUrl) return null;
    return {
      email: stored.email,
      baseUrl: stored.baseUrl,
      keyId: stored.keyId,
      keyName: stored.keyName,
      expiresAt: stored.expiresAt,
      autoLog: stored.autoLog ?? true,
      apiKey,
    };
  } catch {
    return null;
  }
}

export function saveRoburformaAccount(account: RoburformaAccount): Promise<void> {
  return withWriteLock(async () => {
    const { apiKey, ...rest } = account;
    await writeSecret(KEYS.ROBURFORMA_KEY, apiKey);
    await deleteSecret(KEYS.RUN4FUN_SYNC_TOKEN).catch(() => undefined);
    await AsyncStorage.setItem(KEYS.ROBURFORMA_ACCOUNT, JSON.stringify(rest));
    await removeLegacyIntegrationData();
  });
}

export function updateRoburformaAccount(
  changes: Partial<Omit<RoburformaAccount, 'apiKey'>>
): Promise<RoburformaAccount | null> {
  return withWriteLock(async () => {
    const current = await loadRoburformaAccount();
    if (!current) return null;
    const { apiKey: _apiKey, ...rest } = { ...current, ...changes };
    await AsyncStorage.setItem(KEYS.ROBURFORMA_ACCOUNT, JSON.stringify(rest));
    return { ...current, ...changes };
  });
}

export function clearRoburformaAccount(): Promise<void> {
  return withWriteLock(async () => {
    await AsyncStorage.removeItem(KEYS.ROBURFORMA_ACCOUNT);
    await deleteSecret(KEYS.ROBURFORMA_KEY);
    await deleteSecret(KEYS.RUN4FUN_SYNC_TOKEN).catch(() => undefined);
    await removeLegacyIntegrationData();
  });
}

/** Dedicated Run4fun API session token (exchanged once from the RoburformaAI key). */
export function loadRun4funSyncToken(): Promise<string | null> {
  return readSecret(KEYS.RUN4FUN_SYNC_TOKEN);
}

export function saveRun4funSyncToken(token: string): Promise<void> {
  return writeSecret(KEYS.RUN4FUN_SYNC_TOKEN, token);
}

export function clearRun4funSyncToken(): Promise<void> {
  return deleteSecret(KEYS.RUN4FUN_SYNC_TOKEN);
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
  glassesDevice: null,
  age: null,
  maxHeartRate: null,
  restingHeartRate: null,
  roburformaHeartRate: null,
  roburformaBody: null,
  manualStrideLengthM: null,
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
