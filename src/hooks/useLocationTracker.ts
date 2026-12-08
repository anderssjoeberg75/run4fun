import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import {
  ActivityType,
  ACTIVITY_META,
  GeoPoint,
  Workout,
} from '../types/workout';
import {
  calculateElevationGain,
  calculatePaceSecondsPerKm,
  calculateRollingPace,
  calculateSpeedKmh,
  calculateSplits,
  calculateTotalDistance,
  estimateCalories,
  generateSimulatedPoint,
  isAccurateEnough,
  isMoving,
  shouldAcceptPoint,
  AUTO_PAUSE_AFTER_MS,
} from '../utils/geo';
import { getLatestHeartRate, summarizeHeartRate } from '../utils/heartRate';
import {
  addSteps,
  getLatestCadence,
  getStepCount,
  recordCadence,
  resetStepCount,
  summarizeCadence,
} from '../utils/cadence';
import {
  DEFAULT_STRIDE_LENGTH_M,
  distanceFromSteps,
  paceFromCadence,
  strideLength,
} from '../utils/stride';
import {
  ActiveWorkoutSnapshot,
  appendPointsToSnapshot,
  clearSnapshot,
  saveSnapshot,
} from '../storage/activeWorkout';

export type TrackingStatus = 'idle' | 'tracking' | 'paused';

export interface TrackerOptions {
  /** Pause the clock automatically while standing still. */
  autoPause?: boolean;
  /** Body weight for the calorie estimate. */
  weightKg?: number;
  /** Stride length in metres; treadmill distance is steps × stride. */
  strideLengthM?: number;
}

/** Simulated runner: 3 steps per second (180 spm). */
const SIM_STEPS_PER_SECOND = 3;

export interface TrackerState {
  status: TrackingStatus;
  /** True while tracking but automatically paused because the athlete stands still. */
  autoPaused: boolean;
  activityType: ActivityType;
  setActivityType: (type: ActivityType) => void;
  simulationMode: boolean;
  setSimulationMode: (enabled: boolean) => void;
  /** Treadmill mode: no GPS, distance and pace come from steps × stride length. */
  treadmill: boolean;
  setTreadmill: (enabled: boolean) => void;
  /** Steps counted so far in this workout. */
  steps: number;
  /** Stride length used for treadmill distance. */
  strideLengthM: number;
  route: GeoPoint[];
  currentLocation: GeoPoint | null;
  elapsedSeconds: number;
  distanceMeters: number;
  currentPaceSecondsPerKm: number | null;
  avgPaceSecondsPerKm: number | null;
  permissionError: string | null;
  start: () => Promise<void>;
  pause: () => void;
  resume: () => Promise<void>;
  restore: (snapshot: ActiveWorkoutSnapshot) => Promise<void>;
  stopAndBuildWorkout: () => Workout | null;
  discard: () => void;
}

const LOCATION_TASK = 'run4fun-workout-location';
const SUPPORTS_BACKGROUND = Platform.OS !== 'web';
/** How often the active workout is checkpointed to AsyncStorage while tracking. */
const SNAPSHOT_INTERVAL_MS = 12_000;

function toGeoPoint(loc: Location.LocationObject): GeoPoint {
  return {
    latitude: loc.coords.latitude,
    longitude: loc.coords.longitude,
    altitude: loc.coords.altitude,
    accuracy: loc.coords.accuracy,
    speed: loc.coords.speed,
    timestamp: loc.timestamp,
  };
}

// Background location updates are delivered to a task that must be defined at module
// scope. It forwards points to whichever tracker is currently recording, or appends
// them directly to the persisted snapshot if the JS UI context was killed by the OS.
let backgroundListener: ((points: GeoPoint[]) => void) | null = null;
if (SUPPORTS_BACKGROUND) {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(
    LOCATION_TASK,
    async ({ data, error }) => {
      if (error || !data?.locations) return;
      const points = data.locations.map(toGeoPoint);
      if (backgroundListener) {
        backgroundListener(points);
        return;
      }
      const hasActive = await appendPointsToSnapshot(points);
      if (!hasActive) {
        await Location.stopLocationUpdatesAsync(LOCATION_TASK).catch(() => undefined);
      }
    }
  );
}

export function useLocationTracker({
  autoPause = false,
  weightKg = 75,
  strideLengthM = DEFAULT_STRIDE_LENGTH_M,
}: TrackerOptions = {}): TrackerState {
  const [status, setStatus] = useState<TrackingStatus>('idle');
  const [autoPaused, setAutoPaused] = useState<boolean>(false);
  const [activityType, setActivityType] = useState<ActivityType>('run');
  const [simulationMode, setSimulationMode] = useState<boolean>(Platform.OS === 'web');
  const [treadmill, setTreadmill] = useState<boolean>(false);
  const [steps, setSteps] = useState<number>(0);
  const [route, setRoute] = useState<GeoPoint[]>([]);
  const [currentLocation, setCurrentLocation] = useState<GeoPoint | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [permissionError, setPermissionError] = useState<string | null>(null);

  const locationSubRef = useRef<Location.LocationSubscription | null>(null);
  const backgroundActiveRef = useRef<boolean>(false);
  const askedBackgroundRef = useRef<boolean>(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const simTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const simStepRef = useRef<number>(0);
  const startedAtRef = useRef<number | null>(null);
  // Active time is derived from wall-clock timestamps so it stays correct even when
  // JS timers are suspended (app in background, screen off).
  const activeMsRef = useRef<number>(0);
  const runningSinceRef = useRef<number | null>(null);
  // Set on resume: the next fix starts a new segment so the pause is not counted.
  const newSegmentRef = useRef<boolean>(false);
  // Auto-pause bookkeeping
  const autoPauseRef = useRef<boolean>(autoPause);
  const autoPausedRef = useRef<boolean>(false);
  const lastMovingAtRef = useRef<number>(0);
  const lastFixRef = useRef<GeoPoint | null>(null);
  const weightKgRef = useRef<number>(weightKg);
  const treadmillRef = useRef<boolean>(treadmill);
  const routeRef = useRef<GeoPoint[]>([]);
  const lastSnapshotAtRef = useRef<number>(0);

  useEffect(() => {
    autoPauseRef.current = autoPause;
    weightKgRef.current = weightKg;
    treadmillRef.current = treadmill;
  }, [autoPause, weightKg, treadmill]);

  useEffect(() => {
    routeRef.current = route;
  }, [route]);

  const writeCheckpoint = useCallback(
    (nextStatus: 'tracking' | 'paused', force = false) => {
      const now = Date.now();
      if (!force && now - lastSnapshotAtRef.current < SNAPSHOT_INTERVAL_MS) return;
      if (startedAtRef.current === null) return;
      lastSnapshotAtRef.current = now;
      const running = runningSinceRef.current;
      const activeMs = activeMsRef.current + (running !== null ? now - running : 0);
      saveSnapshot({
        startedAt: startedAtRef.current,
        activeMs,
        runningSince: nextStatus === 'tracking' ? now : null,
        status: nextStatus,
        activityType,
        treadmill: treadmillRef.current,
        steps: getStepCount(),
        route: routeRef.current,
      }).catch(() => undefined);
    },
    [activityType]
  );

  const currentActiveMs = useCallback(() => {
    const running = runningSinceRef.current;
    return activeMsRef.current + (running !== null ? Date.now() - running : 0);
  }, []);

  const enterAutoPause = useCallback(() => {
    if (runningSinceRef.current !== null) {
      activeMsRef.current += Date.now() - runningSinceRef.current;
      runningSinceRef.current = null;
    }
    autoPausedRef.current = true;
    setAutoPaused(true);
  }, []);

  // Auto-pause relies on GPS movement, which a treadmill never has.
  const shouldAutoPause = () =>
    autoPauseRef.current &&
    !treadmillRef.current &&
    !autoPausedRef.current &&
    runningSinceRef.current !== null &&
    Date.now() - lastMovingAtRef.current > AUTO_PAUSE_AFTER_MS;

  const tick = useCallback(() => {
    if (shouldAutoPause()) enterAutoPause();
    setElapsedSeconds(Math.floor(currentActiveMs() / 1000));
    setSteps(getStepCount());
  }, [currentActiveMs, enterAutoPause]);

  const resetAutoPause = () => {
    autoPausedRef.current = false;
    lastMovingAtRef.current = Date.now();
    lastFixRef.current = null;
    setAutoPaused(false);
  };

  const stopWatchers = useCallback(() => {
    if (locationSubRef.current) {
      locationSubRef.current.remove();
      locationSubRef.current = null;
    }
    if (backgroundActiveRef.current) {
      backgroundActiveRef.current = false;
      backgroundListener = null;
      Location.stopLocationUpdatesAsync(LOCATION_TASK).catch(() => undefined);
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (simTimerRef.current) {
      clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
    if (runningSinceRef.current !== null) {
      activeMsRef.current += Date.now() - runningSinceRef.current;
      runningSinceRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => stopWatchers();
  }, [stopWatchers]);

  // Catch the clock up immediately when returning from the background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && runningSinceRef.current !== null) tick();
    });
    return () => sub.remove();
  }, [tick]);

  // Grab initial position once for map centering when not simulating
  useEffect(() => {
    if (treadmill) return;
    if (simulationMode) {
      const timer = setTimeout(() => {
        setCurrentLocation((prev) => prev ?? generateSimulatedPoint(0, Date.now()));
      }, 0);
      return () => clearTimeout(timer);
    }

    let cancelled = false;
    (async () => {
      try {
        const { status: perm } = await Location.requestForegroundPermissionsAsync();
        if (perm !== 'granted') {
          if (!cancelled) {
            setPermissionError('Platsbehörighet nekades. Aktivera platsåtkomst för Run4fun i telefonens inställningar.');
          }
          return;
        }
        setPermissionError(null);
        const pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (!cancelled) {
          setCurrentLocation(toGeoPoint(pos));
        }
      } catch {
        // Silently keep null; user can retry on Start or use simulator
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [simulationMode, treadmill]);

  const appendPoints = useCallback(
    (raw: GeoPoint[]) => {
      const heartRate = getLatestHeartRate();
      const cadence = getLatestCadence();
      const incoming = raw.filter(isAccurateEnough).map((pt) => ({
        ...pt,
        ...(heartRate !== null && pt.heartRate == null ? { heartRate } : null),
        ...(cadence !== null && pt.cadence == null ? { cadence } : null),
      }));
      if (incoming.length === 0) return;
      setCurrentLocation(incoming[incoming.length - 1]);

      // Movement detection runs on every fix, also while auto-paused.
      let moving = false;
      let prevFix = lastFixRef.current;
      for (const pt of incoming) {
        if (prevFix && isMoving(prevFix, pt)) moving = true;
        prevFix = pt;
      }
      lastFixRef.current = prevFix;
      if (moving) lastMovingAtRef.current = Date.now();

      if (autoPausedRef.current) {
        if (!moving) return;
        // Moving again: resume the clock and start a new route segment.
        autoPausedRef.current = false;
        setAutoPaused(false);
        newSegmentRef.current = true;
        runningSinceRef.current = Date.now();
      } else if (shouldAutoPause()) {
        // Also checked here because JS timers do not run in the background.
        enterAutoPause();
        return;
      }

      const startSegment = newSegmentRef.current;
      newSegmentRef.current = false;

      setRoute((prev) => {
        const next = prev.slice();
        incoming.forEach((pt, i) => {
          const last = next[next.length - 1];
          if (!last) {
            next.push(pt);
          } else if (i === 0 && startSegment) {
            next.push({ ...pt, segmentStart: true });
          } else if (shouldAcceptPoint(last, pt)) {
            next.push(pt);
          }
        });
        return next.length === prev.length ? prev : next;
      });
    },
    [enterAutoPause]
  );

  const startBackgroundUpdates = useCallback(async (): Promise<boolean> => {
    if (!SUPPORTS_BACKGROUND) return false;
    try {
      let { status: bg } = await Location.getBackgroundPermissionsAsync();
      if (bg !== 'granted' && !askedBackgroundRef.current) {
        askedBackgroundRef.current = true;
        bg = (await Location.requestBackgroundPermissionsAsync()).status;
      }
      if (bg !== 'granted') return false;

      backgroundListener = appendPoints;
      await Location.startLocationUpdatesAsync(LOCATION_TASK, {
        accuracy: Location.Accuracy.BestForNavigation,
        timeInterval: 1500,
        distanceInterval: 3,
        activityType: Location.ActivityType.Fitness,
        pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: 'Run4fun spårar ditt pass',
          notificationBody: 'GPS-spårning pågår i bakgrunden.',
        },
      });
      backgroundActiveRef.current = true;
      return true;
    } catch {
      backgroundListener = null;
      return false;
    }
  }, [appendPoints]);

  /** Starts clock + location streams. Returns false if location permission is missing. */
  const beginRecordingStreams = useCallback(async (): Promise<boolean> => {
    stopWatchers();

    const startClock = () => {
      runningSinceRef.current = Date.now();
      timerRef.current = setInterval(tick, 1000);
    };

    if (simulationMode) {
      setPermissionError(null);
      startClock();
      const baseTime = startedAtRef.current ?? Date.now();
      simTimerRef.current = setInterval(() => {
        simStepRef.current += 1;
        addSteps(SIM_STEPS_PER_SECOND);
        recordCadence(SIM_STEPS_PER_SECOND * 60);
        if (!treadmill) appendPoints([generateSimulatedPoint(simStepRef.current, baseTime)]);
      }, 1000);
      return true;
    }

    // Treadmill: only the clock runs; distance comes from the pedometer.
    if (treadmill) {
      setPermissionError(null);
      startClock();
      return true;
    }

    const { status: perm } = await Location.requestForegroundPermissionsAsync();
    if (perm !== 'granted') {
      setPermissionError('GPS-behörighet krävs för live-spårning. Aktivera platsåtkomst för Run4fun i telefonens inställningar.');
      return false;
    }

    setPermissionError(null);
    startClock();

    if (await startBackgroundUpdates()) return true;

    // Fallback: foreground-only tracking (web, or background permission denied)
    if (SUPPORTS_BACKGROUND) {
      setPermissionError(
        'Tillåt plats "Alltid" för att fortsätta spåra när skärmen är släckt eller appen ligger i bakgrunden.'
      );
    }
    locationSubRef.current = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.BestForNavigation,
        timeInterval: 1500,
        distanceInterval: 3,
      },
      (loc) => appendPoints([toGeoPoint(loc)])
    );
    return true;
  }, [appendPoints, simulationMode, startBackgroundUpdates, stopWatchers, tick, treadmill]);

  const start = useCallback(async () => {
    const now = Date.now();
    startedAtRef.current = now;
    simStepRef.current = 0;
    activeMsRef.current = 0;
    runningSinceRef.current = null;
    newSegmentRef.current = false;
    resetAutoPause();
    resetStepCount();
    setSteps(0);
    setRoute([]);
    setElapsedSeconds(0);
    setStatus('tracking');

    if (simulationMode && !treadmill) {
      const startPt = generateSimulatedPoint(0, now);
      setRoute([startPt]);
      setCurrentLocation(startPt);
    }

    if (!(await beginRecordingStreams())) {
      setStatus('idle');
      return;
    }
    writeCheckpoint('tracking', true);
  }, [beginRecordingStreams, simulationMode, treadmill, writeCheckpoint]);

  const pause = useCallback(() => {
    stopWatchers();
    autoPausedRef.current = false;
    setAutoPaused(false);
    tick();
    setStatus('paused');
    writeCheckpoint('paused', true);
  }, [stopWatchers, tick, writeCheckpoint]);

  const resume = useCallback(async () => {
    newSegmentRef.current = true;
    resetAutoPause();
    setStatus('tracking');
    if (!(await beginRecordingStreams())) {
      setStatus('paused');
      return;
    }
    writeCheckpoint('tracking', true);
  }, [beginRecordingStreams, writeCheckpoint]);

  const restore = useCallback(
    async (snapshot: ActiveWorkoutSnapshot) => {
      stopWatchers();
      startedAtRef.current = snapshot.startedAt;
      activeMsRef.current = snapshot.activeMs;
      runningSinceRef.current = null;
      // Start a new segment so any time spent while the app was closed is not counted as movement.
      newSegmentRef.current = true;
      resetAutoPause();
      resetStepCount();
      if (snapshot.steps > 0) addSteps(snapshot.steps);
      setActivityType(snapshot.activityType);
      setTreadmill(snapshot.treadmill);
      treadmillRef.current = snapshot.treadmill;
      setSteps(snapshot.steps);
      setRoute(snapshot.route);
      routeRef.current = snapshot.route;
      if (snapshot.route.length > 0) {
        setCurrentLocation(snapshot.route[snapshot.route.length - 1]);
      }
      setElapsedSeconds(Math.floor(snapshot.activeMs / 1000));
      if (snapshot.status === 'paused') {
        setStatus('paused');
        return;
      }
      setStatus('tracking');
      if (!(await beginRecordingStreams())) {
        setStatus('paused');
      }
    },
    [beginRecordingStreams, stopWatchers]
  );

  // Periodically checkpoint active workouts so an OS kill or crash does not lose the run.
  useEffect(() => {
    if (status === 'idle') return;
    writeCheckpoint(status, false);
  }, [elapsedSeconds, status, writeCheckpoint]);

  const discard = useCallback(() => {
    stopWatchers();
    startedAtRef.current = null;
    simStepRef.current = 0;
    activeMsRef.current = 0;
    newSegmentRef.current = false;
    autoPausedRef.current = false;
    lastSnapshotAtRef.current = 0;
    setAutoPaused(false);
    setStatus('idle');
    setRoute([]);
    routeRef.current = [];
    setElapsedSeconds(0);
    resetStepCount();
    setSteps(0);
    clearSnapshot().catch(() => undefined);
  }, [stopWatchers]);

  const stopAndBuildWorkout = useCallback((): Workout | null => {
    stopWatchers();
    const endedAt = Date.now();
    const durationSeconds = Math.floor(activeMsRef.current / 1000);
    const startedAt = startedAtRef.current ?? endedAt - durationSeconds * 1000;

    if (durationSeconds < 2 && route.length < 2) {
      discard();
      return null;
    }

    const totalSteps = getStepCount();
    const totalDistance = treadmill
      ? distanceFromSteps(totalSteps, strideLengthM)
      : calculateTotalDistance(route);
    const label = ACTIVITY_META[activityType].label;
    const hour = new Date(startedAt).getHours();
    const timeOfDay =
      hour < 10 ? 'Morgon' : hour < 14 ? 'Lunch' : hour < 18 ? 'Eftermiddags' : 'Kvälls';

    const workout: Workout = {
      id: `w_${startedAt}_${Math.random().toString(36).slice(2, 7)}`,
      title: `${timeOfDay}${label.toLowerCase()}${treadmill ? ' på löpband' : ''}`,
      activityType,
      startedAt: new Date(startedAt).toISOString(),
      endedAt: new Date(endedAt).toISOString(),
      durationSeconds,
      distanceMeters: totalDistance,
      avgPaceSecondsPerKm: calculatePaceSecondsPerKm(totalDistance, durationSeconds),
      avgSpeedKmh: calculateSpeedKmh(totalDistance, durationSeconds),
      caloriesEstimate: estimateCalories(activityType, durationSeconds, weightKgRef.current, totalDistance),
      elevationGainMeters: calculateElevationGain(route),
      ...summarizeHeartRate(route),
      ...summarizeCadence(route),
      ...(treadmill && totalSteps > 0 && durationSeconds > 0
        ? { avgCadence: Math.round(totalSteps / (durationSeconds / 60)) }
        : null),
      ...(totalSteps > 0
        ? {
            totalSteps,
            strideLengthM: treadmill ? strideLengthM : strideLength(totalDistance, totalSteps),
          }
        : null),
      ...(treadmill ? { treadmill: true } : null),
      route,
      splits: calculateSplits(route),
    };

    discard();
    return workout;
  }, [activityType, discard, route, stopWatchers, strideLengthM, treadmill]);

  // Derived from the route (which never counts distance across a pause) instead of
  // being accumulated as a side effect inside a state updater.
  const routeDistance = useMemo(() => calculateTotalDistance(route), [route]);
  const distanceMeters = treadmill ? distanceFromSteps(steps, strideLengthM) : routeDistance;
  const avgPaceSecondsPerKm = calculatePaceSecondsPerKm(distanceMeters, elapsedSeconds);
  // Re-evaluated on every clock tick; on the treadmill the live pace follows the cadence.
  const currentPaceSecondsPerKm =
    (treadmill
      ? paceFromCadence(getLatestCadence(), strideLengthM)
      : calculateRollingPace(route)) ?? avgPaceSecondsPerKm;

  return {
    status,
    autoPaused,
    activityType,
    setActivityType,
    simulationMode,
    setSimulationMode,
    treadmill,
    setTreadmill,
    steps,
    strideLengthM,
    route,
    currentLocation,
    elapsedSeconds,
    distanceMeters,
    currentPaceSecondsPerKm,
    avgPaceSecondsPerKm,
    permissionError,
    start,
    pause,
    resume,
    restore,
    stopAndBuildWorkout,
    discard,
  };
}
