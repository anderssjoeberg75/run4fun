export type ActivityType = 'run' | 'walk' | 'cycle' | 'trail';

export interface GeoPoint {
  latitude: number;
  longitude: number;
  altitude?: number | null;
  accuracy?: number | null;
  speed?: number | null; // m/s
  timestamp: number; // Unix ms
  /** First point after a pause/GPS gap: no distance or time is counted from the previous point. */
  segmentStart?: boolean;
  /** Heart rate (bpm) from a connected chest strap when the point was recorded. */
  heartRate?: number | null;
}

export interface KilometerSplit {
  kilometer: number; // 1, 2, 3...
  durationSeconds: number;
  paceSecondsPerKm: number;
}

export interface Workout {
  id: string;
  title: string;
  activityType: ActivityType;
  startedAt: string; // ISO 8601
  endedAt: string; // ISO 8601
  durationSeconds: number;
  distanceMeters: number;
  avgPaceSecondsPerKm: number | null; // null if distance === 0
  avgSpeedKmh: number;
  caloriesEstimate: number;
  elevationGainMeters: number;
  /** From a chest strap; absent when no heart rate was recorded. */
  avgHeartRate?: number | null;
  maxHeartRate?: number | null;
  route: GeoPoint[];
  splits: KilometerSplit[];
  notes?: string;
  syncedAt?: string | null;
  stravaActivityId?: number | string | null;
  stravaUploadId?: number | string | null;
  stravaSyncedAt?: string | null;
  /** Set when the workout was run from a RoburformaAI planned session. */
  plannedSessionId?: string | null;
  roburformaSyncedAt?: string | null;
}

export interface WebhookEndpoint {
  id: string;
  name: string;
  url: string;
  secret?: string;
  enabled: boolean;
  events: IntegrationEventType[];
}

export type IntegrationEventType =
  | 'workout.completed'
  | 'workout.deleted'
  | 'ping'
  | 'strava.upload'
  | 'strava.test'
  | 'roburforma.log';

export interface StravaConfig {
  enabled: boolean;
  accessToken: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  /** Access token expiry as Unix seconds (from Strava OAuth). */
  expiresAt?: number;
  athleteName?: string;
  athleteId?: number;
  autoSync: boolean;
}

export interface RoburformaConfig {
  enabled: boolean;
  /** Base URL of the RoburformaAI server, e.g. https://app.roburformaai.app */
  baseUrl: string;
  /** Personal external API key (hck_...). Stored in SecureStore, never in AsyncStorage. */
  apiKey: string;
  /** Log finished workouts back to RoburformaAI (needs a key with the 'write' scope). */
  autoLog: boolean;
}

export interface IntegrationConfig {
  restApiBaseUrl: string;
  restApiKey: string;
  autoSyncOnComplete: boolean;
  webhooks: WebhookEndpoint[];
  strava?: StravaConfig;
  roburforma?: RoburformaConfig;
}

export interface IntegrationDeliveryLog {
  id: string;
  timestamp: string;
  targetName: string;
  targetUrl: string;
  event: IntegrationEventType;
  statusCode: number | null;
  success: boolean;
  message: string;
  workoutId?: string;
}

export interface IntegrationEventEnvelope<T = unknown> {
  id: string;
  event: IntegrationEventType;
  source: 'run4fun';
  version: '1.0';
  timestamp: string;
  data: T;
}

export const ACTIVITY_META: Record<
  ActivityType,
  { label: string; icon: string; color: string; met: number }
> = {
  run: { label: 'Löpning', icon: 'walk-outline', color: '#3B82F6', met: 9.8 },
  trail: { label: 'Trail', icon: 'trail-sign-outline', color: '#10B981', met: 10.5 },
  walk: { label: 'Promenad', icon: 'footsteps-outline', color: '#2DD4BF', met: 3.8 },
  cycle: { label: 'Cykling', icon: 'bicycle-outline', color: '#A78BFA', met: 7.5 },
};

export type DistanceUnit = 'km' | 'mi';
export type ThemePreference = 'system' | 'dark' | 'light';

export interface AppSettings {
  /** Body weight used for calorie estimates. */
  weightKg: number;
  units: DistanceUnit;
  /** Weekly distance goal, stored in kilometres regardless of display unit. */
  weeklyGoalKm: number;
  voiceCoach: boolean;
  autoPause: boolean;
  keepAwake: boolean;
  haptics: boolean;
  theme: ThemePreference;
  /** Paired Bluetooth heart rate strap, reconnected automatically. */
  heartRateDevice: HeartRateDevice | null;
}

export interface HeartRateDevice {
  id: string;
  name: string;
}
