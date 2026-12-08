import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { useLocationTracker } from '../useLocationTracker';
import { addSteps, recordCadence } from '../../utils/cadence';
import { ACTIVE_WORKOUT_KEY, loadSnapshot } from '../../storage/activeWorkout';

type FixCallback = (loc: Location.LocationObject) => void;
let emitFix: FixCallback | null = null;

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (k: string) => store.get(k) ?? null),
      setItem: jest.fn(async (k: string, v: string) => {
        store.set(k, v);
      }),
      removeItem: jest.fn(async (k: string) => {
        store.delete(k);
      }),
    },
  };
});
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));
jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3, BestForNavigation: 6 },
  ActivityType: { Fitness: 3 },
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getBackgroundPermissionsAsync: jest.fn(async () => ({ status: 'denied' })),
  requestBackgroundPermissionsAsync: jest.fn(async () => ({ status: 'denied' })),
  getCurrentPositionAsync: jest.fn(() => new Promise(() => undefined)),
  startLocationUpdatesAsync: jest.fn(),
  stopLocationUpdatesAsync: jest.fn(async () => undefined),
  watchPositionAsync: jest.fn(async (_opts: unknown, cb: FixCallback) => {
    emitFix = cb;
    return { remove: jest.fn() };
  }),
}));

const LAT_PER_10M = 0.0000899;

/** Emits a GPS fix `meters` north of the origin at the current (fake) time. */
async function fix(meters: number, extra: Partial<Location.LocationObjectCoords> = {}) {
  await act(() => {
    emitFix!({
      timestamp: Date.now(),
      coords: {
        latitude: 59 + (meters / 10) * LAT_PER_10M,
        longitude: 18,
        altitude: 10,
        accuracy: 5,
        altitudeAccuracy: 5,
        heading: 0,
        speed: 3,
        ...extra,
      },
    });
  });
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  emitFix = null;
  AsyncStorage.removeItem(ACTIVE_WORKOUT_KEY);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useLocationTracker', () => {
  it('records a simulated workout and freezes the clock while paused', async () => {
    const { result } = await renderHook(() => useLocationTracker());
    await act(() => result.current.setSimulationMode(true));
    await act(async () => {
      await result.current.start();
    });

    await advance(10_000);
    expect(result.current.status).toBe('tracking');
    expect(result.current.elapsedSeconds).toBe(10);
    expect(result.current.distanceMeters).toBeGreaterThan(20);

    await act(() => result.current.pause());
    const pausedAt = result.current.elapsedSeconds;
    await advance(30_000);
    expect(result.current.elapsedSeconds).toBe(pausedAt);

    await act(async () => {
      await result.current.resume();
    });
    await advance(5_000);
    expect(result.current.elapsedSeconds).toBe(pausedAt + 5);

    let workout: ReturnType<typeof result.current.stopAndBuildWorkout> = null;
    await act(() => {
      workout = result.current.stopAndBuildWorkout();
    });
    expect(workout).not.toBeNull();
    expect(workout!.durationSeconds).toBe(15);
    // The first point after resuming starts a new segment
    expect(workout!.route.some((p) => p.segmentStart)).toBe(true);
    expect(result.current.status).toBe('idle');
  });

  it('filters inaccurate fixes and keeps tracking after a GPS gap', async () => {
    const { result } = await renderHook(() => useLocationTracker());
    await act(async () => {
      await result.current.start();
    });
    expect(emitFix).not.toBeNull();

    await fix(0);
    await advance(2_000);
    await fix(6);
    await advance(2_000);
    await fix(500, { accuracy: 80 }); // poor accuracy: ignored
    expect(result.current.route).toHaveLength(2);

    // 2 minutes without signal, then 360 m further: a plausible 3 m/s, must be accepted
    await advance(120_000);
    await fix(366);
    expect(result.current.route).toHaveLength(3);
    expect(result.current.distanceMeters).toBeGreaterThan(350);
  });

  it('auto-pauses when standing still and resumes when moving again', async () => {
    const { result } = await renderHook(() => useLocationTracker({ autoPause: true }));
    await act(async () => {
      await result.current.start();
    });

    await fix(0);
    await advance(2_000);
    await fix(6);
    expect(result.current.autoPaused).toBe(false);

    // No movement for longer than the auto-pause threshold
    await advance(12_000);
    expect(result.current.autoPaused).toBe(true);
    const frozen = result.current.elapsedSeconds;
    await advance(20_000);
    expect(result.current.elapsedSeconds).toBe(frozen);

    // Standing-still fixes do not resume
    await fix(7, { speed: 0.1 });
    expect(result.current.autoPaused).toBe(true);

    // Moving again resumes the clock and starts a new segment
    await fix(20, { speed: 3 });
    expect(result.current.autoPaused).toBe(false);
    await advance(3_000);
    expect(result.current.elapsedSeconds).toBe(frozen + 3);
    expect(result.current.route[result.current.route.length - 1].segmentStart).toBe(true);
  });

  it('discards workouts that are too short', async () => {
    const { result } = await renderHook(() => useLocationTracker());
    await act(() => result.current.setSimulationMode(true));
    await act(async () => {
      await result.current.start();
    });
    let workout: ReturnType<typeof result.current.stopAndBuildWorkout> = null;
    await act(() => {
      workout = result.current.stopAndBuildWorkout();
    });
    expect(workout).toBeNull();
    expect(result.current.status).toBe('idle');
  });

  it('on the treadmill counts distance from steps × stride, without GPS or auto-pause', async () => {
    const { result } = await renderHook(() =>
      useLocationTracker({ autoPause: true, strideLengthM: 1.2 })
    );
    await act(() => result.current.setSimulationMode(false));
    await act(() => result.current.setTreadmill(true));
    const watch = Location.watchPositionAsync as jest.Mock;
    watch.mockClear();
    await act(async () => {
      await result.current.start();
    });
    expect(watch).not.toHaveBeenCalled();

    // 60 s at 170 spm, delivered by the pedometer about once a second
    for (let i = 0; i < 60; i++) {
      addSteps(170 / 60);
      recordCadence(170);
      await advance(1_000);
    }
    expect(result.current.autoPaused).toBe(false);
    expect(result.current.elapsedSeconds).toBe(60);
    expect(result.current.steps).toBeCloseTo(170);
    expect(result.current.distanceMeters).toBeCloseTo(204);
    // 170 spm × 1.2 m = 3.4 m/s → 294 s/km
    expect(result.current.currentPaceSecondsPerKm).toBe(294);

    let workout: ReturnType<typeof result.current.stopAndBuildWorkout> = null;
    await act(() => {
      workout = result.current.stopAndBuildWorkout();
    });
    expect(workout!.treadmill).toBe(true);
    expect(workout!.route).toHaveLength(0);
    expect(workout!.distanceMeters).toBeCloseTo(204);
    expect(workout!.totalSteps).toBeCloseTo(170);
    expect(workout!.strideLengthM).toBe(1.2);
    expect(workout!.avgCadence).toBe(170);
    expect(workout!.title).toMatch(/löpband/);
    expect(result.current.steps).toBe(0);
  });

  it('saves total steps and the measured stride length on an outdoor run', async () => {
    const { result } = await renderHook(() => useLocationTracker());
    await act(() => result.current.setSimulationMode(true));
    await act(async () => {
      await result.current.start();
    });
    await advance(30_000);
    let workout: ReturnType<typeof result.current.stopAndBuildWorkout> = null;
    await act(() => {
      workout = result.current.stopAndBuildWorkout();
    });
    // The simulator runs at 3 steps per second
    expect(workout!.totalSteps).toBe(90);
    expect(workout!.treadmill).toBeUndefined();
    const expected = workout!.distanceMeters / 90;
    if (expected >= 0.4 && expected <= 2.5) {
      expect(workout!.strideLengthM).toBeCloseTo(expected, 2);
    } else {
      expect(workout!.strideLengthM).toBeNull();
    }
  });

  it('persists a snapshot while tracking, clears it on finish, and restores elapsed time and distance (#40)', async () => {
    const { result } = await renderHook(() => useLocationTracker());
    await act(() => result.current.setSimulationMode(true));
    await act(async () => {
      await result.current.start();
    });
    await advance(15_000);

    const saved = await loadSnapshot();
    expect(saved).not.toBeNull();
    expect(saved!.activeMs).toBeGreaterThanOrEqual(12_000);
    expect(saved!.route.length).toBeGreaterThan(5);

    // Finish clears the snapshot
    await act(() => {
      result.current.stopAndBuildWorkout();
    });
    expect(await loadSnapshot()).toBeNull();

    // Restoring the saved snapshot recovers route, distance and elapsed seconds
    const { result: restored } = await renderHook(() => useLocationTracker());
    await act(() => restored.current.setSimulationMode(true));
    await act(async () => {
      await restored.current.restore({ ...saved!, status: 'paused' });
    });
    expect(restored.current.status).toBe('paused');
    expect(restored.current.elapsedSeconds).toBe(Math.floor(saved!.activeMs / 1000));
    expect(restored.current.route.length).toBe(saved!.route.length);
    expect(restored.current.distanceMeters).toBeGreaterThan(20);
  });
});
