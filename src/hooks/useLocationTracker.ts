import { useCallback, useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { Platform } from 'react-native';
import {
  ActivityType,
  ACTIVITY_META,
  GeoPoint,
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
  haversineMeters,
} from '../utils/geo';

export type TrackingStatus = 'idle' | 'tracking' | 'paused';

export interface TrackerState {
  status: TrackingStatus;
  activityType: ActivityType;
  setActivityType: (type: ActivityType) => void;
  simulationMode: boolean;
  setSimulationMode: (enabled: boolean) => void;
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
  stopAndBuildWorkout: () => Workout | null;
  discard: () => void;
}

export function useLocationTracker(): TrackerState {
  const [status, setStatus] = useState<TrackingStatus>('idle');
  const [activityType, setActivityType] = useState<ActivityType>('run');
  const [simulationMode, setSimulationMode] = useState<boolean>(Platform.OS === 'web');
  const [route, setRoute] = useState<GeoPoint[]>([]);
  const [currentLocation, setCurrentLocation] = useState<GeoPoint | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [distanceMeters, setDistanceMeters] = useState<number>(0);
  const [permissionError, setPermissionError] = useState<string | null>(null);

  const locationSubRef = useRef<Location.LocationSubscription | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const simTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const simStepRef = useRef<number>(0);
  const startedAtRef = useRef<number | null>(null);

  const stopWatchers = useCallback(() => {
    if (locationSubRef.current) {
      locationSubRef.current.remove();
      locationSubRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (simTimerRef.current) {
      clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => stopWatchers();
  }, [stopWatchers]);

  // Grab initial position once for map centering when not simulating
  useEffect(() => {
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
            setPermissionError('Platsbehörighet nekades. Aktivera GPS eller testa med GPS-simulatorn.');
          }
          return;
        }
        setPermissionError(null);
        const pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (!cancelled) {
          setCurrentLocation({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            altitude: pos.coords.altitude,
            accuracy: pos.coords.accuracy,
            speed: pos.coords.speed,
            timestamp: pos.timestamp,
          });
        }
      } catch {
        // Silently keep null; user can retry on Start or use simulator
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [simulationMode]);

  const appendPoint = useCallback((pt: GeoPoint) => {
    setCurrentLocation(pt);
    setRoute((prev) => {
      if (prev.length === 0) {
        return [pt];
      }
      const last = prev[prev.length - 1];
      const delta = haversineMeters(last, pt);
      // Filter tiny GPS jitter (< 2m) and impossible teleports (> 150m in 1s)
      if (delta < 2 || delta > 150) {
        return prev;
      }
      setDistanceMeters((d) => d + delta);
      return [...prev, pt];
    });
  }, []);

  const beginRecordingStreams = useCallback(async () => {
    stopWatchers();

    // 1-second active duration timer
    timerRef.current = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);

    if (simulationMode) {
      setPermissionError(null);
      const baseTime = startedAtRef.current ?? Date.now();
      simTimerRef.current = setInterval(() => {
        simStepRef.current += 1;
        const nextPt = generateSimulatedPoint(simStepRef.current, baseTime);
        appendPoint(nextPt);
      }, 1000);
      return;
    }

    const { status: perm } = await Location.requestForegroundPermissionsAsync();
    if (perm !== 'granted') {
      stopWatchers();
      setStatus('idle');
      setPermissionError('GPS-behörighet krävs för live-spårning. Du kan även slå på GPS-simulatorn.');
      return;
    }

    setPermissionError(null);
    locationSubRef.current = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.BestForNavigation,
        timeInterval: 1500,
        distanceInterval: 3,
      },
      (loc) => {
        appendPoint({
          latitude: loc.coords.latitude,
          longitude: loc.coords.longitude,
          altitude: loc.coords.altitude,
          accuracy: loc.coords.accuracy,
          speed: loc.coords.speed,
          timestamp: loc.timestamp,
        });
      }
    );
  }, [appendPoint, simulationMode, stopWatchers]);

  const start = useCallback(async () => {
    const now = Date.now();
    startedAtRef.current = now;
    simStepRef.current = 0;
    setRoute([]);
    setDistanceMeters(0);
    setElapsedSeconds(0);
    setStatus('tracking');

    if (simulationMode) {
      const startPt = generateSimulatedPoint(0, now);
      setRoute([startPt]);
      setCurrentLocation(startPt);
    }

    await beginRecordingStreams();
  }, [beginRecordingStreams, simulationMode]);

  const pause = useCallback(() => {
    stopWatchers();
    setStatus('paused');
  }, [stopWatchers]);

  const resume = useCallback(async () => {
    setStatus('tracking');
    await beginRecordingStreams();
  }, [beginRecordingStreams]);

  const discard = useCallback(() => {
    stopWatchers();
    startedAtRef.current = null;
    simStepRef.current = 0;
    setStatus('idle');
    setRoute([]);
    setDistanceMeters(0);
    setElapsedSeconds(0);
  }, [stopWatchers]);

  const stopAndBuildWorkout = useCallback((): Workout | null => {
    stopWatchers();
    const endedAt = Date.now();
    const startedAt = startedAtRef.current ?? endedAt - elapsedSeconds * 1000;

    if (elapsedSeconds < 2 && route.length < 2) {
      discard();
      return null;
    }

    const totalDistance = Math.max(distanceMeters, calculateTotalDistance(route));
    const avgPace = calculatePaceSecondsPerKm(totalDistance, elapsedSeconds);
    const avgSpeed = calculateSpeedKmh(totalDistance, elapsedSeconds);
    const label = ACTIVITY_META[activityType].label;
    const hour = new Date(startedAt).getHours();
    const timeOfDay =
      hour < 10 ? 'Morgon' : hour < 14 ? 'Lunch' : hour < 18 ? 'Eftermiddags' : 'Kvälls';

    const workout: Workout = {
      id: `w_${startedAt}_${Math.random().toString(36).slice(2, 7)}`,
      title: `${timeOfDay}${label.toLowerCase()}`,
      activityType,
      startedAt: new Date(startedAt).toISOString(),
      endedAt: new Date(endedAt).toISOString(),
      durationSeconds: elapsedSeconds,
      distanceMeters: totalDistance,
      avgPaceSecondsPerKm: avgPace,
      avgSpeedKmh: avgSpeed,
      caloriesEstimate: estimateCalories(activityType, elapsedSeconds),
      elevationGainMeters: calculateElevationGain(route),
      route,
      splits: calculateSplits(route),
      syncedAt: null,
    };

    discard();
    return workout;
  }, [activityType, discard, distanceMeters, elapsedSeconds, route, stopWatchers]);

  const avgPaceSecondsPerKm = calculatePaceSecondsPerKm(distanceMeters, elapsedSeconds);

  // Compute rolling pace over the last ~8 points for responsive live pace display
  let currentPaceSecondsPerKm: number | null = avgPaceSecondsPerKm;
  if (route.length >= 4) {
    const windowPts = route.slice(-8);
    const windowDist = calculateTotalDistance(windowPts);
    const windowSecs =
      (windowPts[windowPts.length - 1].timestamp - windowPts[0].timestamp) / 1000;
    const rolling = calculatePaceSecondsPerKm(windowDist, windowSecs);
    if (rolling !== null) {
      currentPaceSecondsPerKm = rolling;
    }
  }

  return {
    status,
    activityType,
    setActivityType,
    simulationMode,
    setSimulationMode,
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
    stopAndBuildWorkout,
    discard,
  };
}
