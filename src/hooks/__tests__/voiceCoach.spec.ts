import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { renderHook } from '@testing-library/react-native';

jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn(),
}));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Medium: 'medium' },
  NotificationFeedbackType: { Success: 'success' },
}));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async () => undefined),
  deactivateKeepAwake: jest.fn(async () => undefined),
}));

// eslint-disable-next-line import/first
import * as Speech from 'expo-speech';
// eslint-disable-next-line import/first
import { useWorkoutFeedback } from '../useWorkoutFeedback';
// eslint-disable-next-line import/first
import { usePlannedSessionCoach } from '../usePlannedSessionCoach';
// eslint-disable-next-line import/first
import { TrackerState } from '../useLocationTracker';
// eslint-disable-next-line import/first
import { PlannedSession } from '../../services/roburforma';
// eslint-disable-next-line import/first
import { AppSettings } from '../../types/workout';

const DEFAULT_TEST_SETTINGS: AppSettings = {
  weightKg: 75,
  units: 'km',
  weeklyGoalKm: 20,
  voiceCoach: true,
  autoPause: false,
  keepAwake: false,
  haptics: false,
  theme: 'system',
  age: null,
  maxHeartRate: null,
  restingHeartRate: null,
  roburformaHeartRate: null,
  roburformaBody: null,
  heartRateDevice: null,
  glassesDevice: null,
  manualStrideLengthM: null,
};

function makeTracker(overrides: Partial<TrackerState> = {}): TrackerState {
  return {
    status: 'idle',
    autoPaused: false,
    activityType: 'run',
    setActivityType: jest.fn(),
    simulationMode: false,
    setSimulationMode: jest.fn(),
    treadmillMode: false,
    setTreadmillMode: jest.fn(),
    route: [],
    currentLocation: null,
    elapsedSeconds: 0,
    distanceMeters: 0,
    currentPaceSecondsPerKm: null,
    avgPaceSecondsPerKm: null,
    permissionError: null,
    start: jest.fn(async () => undefined),
    pause: jest.fn(),
    resume: jest.fn(async () => undefined),
    stopAndBuildWorkout: jest.fn(() => null),
    discard: jest.fn(),
    ...overrides,
  } as unknown as TrackerState;
}

const plannedSession: PlannedSession = {
  id: 'ps1',
  date: '2026-12-08',
  startTime: '07:00',
  activityType: 'run',
  sessionType: 'easy',
  title: 'Distanspass',
  purpose: 'Bas',
  durationMinutes: 30,
  intensity: null,
  steps: [{ kind: 'warmup', title: 'Uppvärmning', durationSeconds: 600 }],
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('voice coach coordination and unit switching (#44)', () => {
  it('queues start message and first planned step without calling Speech.stop', async () => {
    const settings: AppSettings = { ...DEFAULT_TEST_SETTINGS };
    const { rerender } = await renderHook(
      ({ tracker }: { tracker: TrackerState }) => {
        useWorkoutFeedback(tracker, settings);
        usePlannedSessionCoach(tracker, plannedSession, settings);
      },
      { initialProps: { tracker: makeTracker({ status: 'idle' }) } }
    );

    await rerender({ tracker: makeTracker({ status: 'tracking', elapsedSeconds: 0 }) });

    const speak = Speech.speak as jest.Mock;
    expect(Speech.stop).not.toHaveBeenCalled();
    expect(speak).toHaveBeenCalledTimes(2);
    expect(speak.mock.calls[0][0]).toBe('Passet har startat.');
    expect(speak.mock.calls[1][0]).toContain('Uppvärmning');
  });

  it('handles switching km -> mi mid-run without skipping or double-announcing', async () => {
    const baseSettings: AppSettings = { ...DEFAULT_TEST_SETTINGS, units: 'km' };
    const speak = Speech.speak as jest.Mock;

    const { rerender } = await renderHook(
      ({ tracker, settings }: { tracker: TrackerState; settings: AppSettings }) => {
        useWorkoutFeedback(tracker, settings);
      },
      { initialProps: { tracker: makeTracker({ status: 'tracking', distanceMeters: 5200 }), settings: baseSettings } }
    );

    // Initial 5 km announcement
    expect(speak).toHaveBeenCalledTimes(1);
    speak.mockClear();

    // Switch to miles at 5.2 km (3.23 mi) -> should NOT announce immediately
    await rerender({
      tracker: makeTracker({ status: 'tracking', distanceMeters: 5200 }),
      settings: { ...baseSettings, units: 'mi' },
    });
    expect(speak).not.toHaveBeenCalled();

    // Reach 4 miles (~6440 m) -> should announce 4 miles (not skipped!)
    await rerender({
      tracker: makeTracker({ status: 'tracking', distanceMeters: 6450 }),
      settings: { ...baseSettings, units: 'mi' },
    });
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0][0]).toContain('4 miles');
  });
});
