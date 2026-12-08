import { HeartRateProfile } from '../utils/heartRateZones';
import { RoburformaBody } from '../utils/roburformaProfile';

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
  /** Steps per minute from the phone's pedometer when the point was recorded. */
  cadence?: number | null;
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
  /** Average steps per minute; absent when no cadence was recorded. */
  avgCadence?: number | null;
  /** Steps counted by the phone's pedometer during the workout. */
  totalSteps?: number | null;
  /** Average stride length in metres (distance / steps). */
  strideLengthM?: number | null;
  /** Run on a treadmill: distance is steps × stride length instead of GPS. */
  treadmill?: boolean;
  /** The runner corrected the distance afterwards (e.g. from the treadmill display). */
  distanceCorrected?: boolean;
  route: GeoPoint[];
  splits: KilometerSplit[];
  notes?: string;
  /** Set when the workout was run from a RoburformaAI planned session. */
  plannedSessionId?: string | null;
  /** When the workout was logged in RoburformaAI. */
  roburformaSyncedAt?: string | null;
}

export interface RoburformaAccount {
  /** E-mail the user signed in with (shown in the UI only). */
  email: string;
  /** Base URL of the RoburformaAI server. */
  baseUrl: string;
  /** Personal API key (hck_...) minted at login. Stored in SecureStore only. */
  apiKey: string;
  /** Server-side key identifier returned at login, used to revoke the key on logout. */
  keyId?: string;
  /** Display name given to the key in RoburformaAI so the user can recognize this device. */
  keyName?: string;
  /** ISO timestamp when the key expires and the user must sign in again. */
  expiresAt?: string;
  /** Log finished workouts back to RoburformaAI. */
  autoLog: boolean;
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
  /** Profile: age in years (estimates max HR when it is not set). */
  age: number | null;
  /** Profile: max and resting heart rate in bpm, used when not signed in to RoburformaAI. */
  maxHeartRate: number | null;
  restingHeartRate: number | null;
  /** Last heart rate zones fetched from RoburformaAI, kept for offline use. */
  roburformaHeartRate: HeartRateProfile | null;
  /** Last weight/age fetched from RoburformaAI; a non-null value locks that field in Profile. */
  roburformaBody: RoburformaBody | null;
  /** Paired Bluetooth heart rate strap, reconnected automatically. */
  heartRateDevice: HeartRateDevice | null;
  /** Paired Engo/ActiveLook glasses, reconnected automatically. */
  glassesDevice: HeartRateDevice | null;
  /** Stride length in metres entered by the runner; null uses the calibrated value. */
  manualStrideLengthM: number | null;
}

export interface HeartRateDevice {
  id: string;
  name: string;
}
