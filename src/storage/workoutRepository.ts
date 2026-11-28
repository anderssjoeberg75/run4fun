import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  IntegrationConfig,
  IntegrationDeliveryLog,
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

export const DEFAULT_INTEGRATION_CONFIG: IntegrationConfig = {
  restApiBaseUrl: '',
  restApiKey: '',
  autoSyncOnComplete: true,
  webhooks: [],
  strava: DEFAULT_STRAVA_CONFIG,
};

/**
 * Repository interface designed so local AsyncStorage can easily be swapped
 * for a remote backend/database later without changing UI code.
 */
export interface WorkoutRepository {
  getAll(): Promise<Workout[]>;
  save(workout: Workout): Promise<void>;
  update(workout: Workout): Promise<void>;
  remove(id: string): Promise<void>;
  seedDemoWorkouts(): Promise<Workout[]>;
}

export const localWorkoutRepository: WorkoutRepository = {
  async getAll(): Promise<Workout[]> {
    const raw = await AsyncStorage.getItem(KEYS.WORKOUTS);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as Workout[];
      return parsed.sort(
        (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
      );
    } catch {
      return [];
    }
  },

  async save(workout: Workout): Promise<void> {
    const existing = await this.getAll();
    const updated = [workout, ...existing.filter((w) => w.id !== workout.id)];
    await AsyncStorage.setItem(KEYS.WORKOUTS, JSON.stringify(updated));
  },

  async update(workout: Workout): Promise<void> {
    const existing = await this.getAll();
    const updated = existing.map((w) => (w.id === workout.id ? workout : w));
    await AsyncStorage.setItem(KEYS.WORKOUTS, JSON.stringify(updated));
  },

  async remove(id: string): Promise<void> {
    const existing = await this.getAll();
    const updated = existing.filter((w) => w.id !== id);
    await AsyncStorage.setItem(KEYS.WORKOUTS, JSON.stringify(updated));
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
        caloriesEstimate: estimateCalories(spec.activityType, durationSeconds),
        elevationGainMeters: calculateElevationGain(route),
        route,
        splits: calculateSplits(route),
        notes: 'Exempelpass genererat av Run4fun',
        syncedAt: null,
      };
    });

    const existing = await this.getAll();
    const existingIds = new Set(existing.map((w) => w.id));
    const merged = [...created.filter((c) => !existingIds.has(c.id)), ...existing];
    await AsyncStorage.setItem(KEYS.WORKOUTS, JSON.stringify(merged));
    return merged.sort(
      (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    );
  },
};

export async function loadIntegrationConfig(): Promise<IntegrationConfig> {
  const raw = await AsyncStorage.getItem(KEYS.INTEGRATION_CONFIG);
  if (!raw) return DEFAULT_INTEGRATION_CONFIG;
  try {
    const parsed = JSON.parse(raw) as Partial<IntegrationConfig>;
    return {
      ...DEFAULT_INTEGRATION_CONFIG,
      ...parsed,
      strava: {
        ...DEFAULT_STRAVA_CONFIG,
        ...(parsed.strava || {}),
      },
    };
  } catch {
    return DEFAULT_INTEGRATION_CONFIG;
  }
}

export async function saveIntegrationConfig(config: IntegrationConfig): Promise<void> {
  await AsyncStorage.setItem(KEYS.INTEGRATION_CONFIG, JSON.stringify(config));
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

export async function appendIntegrationLogs(
  newLogs: IntegrationDeliveryLog[]
): Promise<IntegrationDeliveryLog[]> {
  const existing = await loadIntegrationLogs();
  const merged = [...newLogs, ...existing].slice(0, 50); // keep latest 50 deliveries
  await AsyncStorage.setItem(KEYS.INTEGRATION_LOGS, JSON.stringify(merged));
  return merged;
}

export async function clearIntegrationLogs(): Promise<void> {
  await AsyncStorage.removeItem(KEYS.INTEGRATION_LOGS);
}
