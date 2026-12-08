import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Workout } from './src/types/workout';
import { Palette } from './src/theme';
import { SettingsProvider, useSettings, useTheme } from './src/context/SettingsContext';
import { loadRoburformaAccount, localWorkoutRepository } from './src/storage/workoutRepository';
import { buildWorkoutFromSnapshot, clearSnapshot, loadSnapshot } from './src/storage/activeWorkout';
import { syncRoburformaProfile } from './src/services/roburformaProfileSync';
import { calculatePaceSecondsPerKm, calculateSpeedKmh, estimateCalories } from './src/utils/geo';
import { effectiveStrideLength, strideLength } from './src/utils/stride';
import { TrackScreen } from './src/screens/TrackScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { StatsScreen } from './src/screens/StatsScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { WorkoutDetailModal, WorkoutEdits } from './src/components/WorkoutDetailModal';
import { useLocationTracker } from './src/hooks/useLocationTracker';
import { useWorkoutFeedback } from './src/hooks/useWorkoutFeedback';
import { usePlannedSessionCoach } from './src/hooks/usePlannedSessionCoach';
import { useHeartRateMonitor } from './src/hooks/useHeartRateMonitor';
import { useCadence } from './src/hooks/useCadence';
import { useEngoGlasses } from './src/hooks/useEngoGlasses';
import { useRun4funSync } from './src/hooks/useRun4funSync';
import { useRoburformaAutoLog } from './src/hooks/useRoburformaAutoLog';
import { PlannedSession } from './src/services/roburforma';
import { GlassesMetrics } from './src/utils/activelook';
import { summarizeHeartRate } from './src/utils/heartRate';

type TabKey = 'track' | 'history' | 'stats' | 'profile' | 'settings';

const TABS: {
  key: TabKey;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
}[] = [
  { key: 'track', label: 'Spåra', icon: 'navigate-outline', activeIcon: 'navigate' },
  { key: 'history', label: 'Historik', icon: 'list-outline', activeIcon: 'list' },
  { key: 'stats', label: 'Statistik', icon: 'bar-chart-outline', activeIcon: 'bar-chart' },
  { key: 'profile', label: 'Profil', icon: 'person-outline', activeIcon: 'person' },
  { key: 'settings', label: 'Inställningar', icon: 'settings-outline', activeIcon: 'settings' },
];

export default function App() {
  return (
    <SettingsProvider>
      <AppContent />
    </SettingsProvider>
  );
}

function AppContent() {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { settings, updateSettings } = useSettings();
  const [activeTab, setActiveTab] = useState<TabKey>('track');
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  // False until stored workouts are read; the server sync must not see the empty start list.
  const [workoutsLoaded, setWorkoutsLoaded] = useState(false);
  const [selectedWorkout, setSelectedWorkout] = useState<Workout | null>(null);
  // Treadmill distance = steps × this stride: the runner's own value, else calibrated from runs.
  const stride = useMemo(
    () => effectiveStrideLength(settings.manualStrideLengthM, workouts),
    [settings.manualStrideLengthM, workouts]
  );
  // Owned by App (not TrackScreen) so an active workout survives switching tabs.
  const tracker = useLocationTracker({
    autoPause: settings.autoPause,
    weightKg: settings.weightKg,
    strideLengthM: stride.strideLengthM,
  });
  useWorkoutFeedback(tracker, settings);
  // Owned here so the chest strap stays connected across tab switches.
  const heartRate = useHeartRateMonitor(settings.heartRateDevice);
  const cadence = useCadence(tracker.status === 'tracking' && tracker.activityType !== 'cycle');
  // Selected RoburformaAI session; owned here so its step guide survives tab switches.
  const [plannedSession, setPlannedSession] = useState<PlannedSession | null>(null);
  usePlannedSessionCoach(tracker, plannedSession, settings);
  // Mirrors the Track screen on paired Engo glasses; null before a workout starts.
  const hasStrap = settings.heartRateDevice !== null;
  const glassesMetrics = useMemo<GlassesMetrics | null>(
    () =>
      tracker.status === 'idle'
        ? null
        : {
            elapsedSeconds: tracker.elapsedSeconds,
            distanceMeters: tracker.distanceMeters,
            currentPaceSecondsPerKm: tracker.currentPaceSecondsPerKm,
            avgPaceSecondsPerKm: tracker.avgPaceSecondsPerKm,
            units: settings.units,
            ...(hasStrap
              ? {
                  heartRate: heartRate.bpm,
                  avgHeartRate: summarizeHeartRate(tracker.route)?.avgHeartRate ?? null,
                }
              : null),
          },
    [
      tracker.status,
      tracker.elapsedSeconds,
      tracker.distanceMeters,
      tracker.currentPaceSecondsPerKm,
      tracker.avgPaceSecondsPerKm,
      tracker.route,
      settings.units,
      hasStrap,
      heartRate.bpm,
    ]
  );
  const glasses = useEngoGlasses(settings.glassesDevice, glassesMetrics);
  // Copies workouts and settings to the Run4fun API; the phone stays the source of truth.
  const sync = useRun4funSync(workouts, settings, workoutsLoaded);

  const reloadWorkouts = useCallback(async () => {
    const loaded = await localWorkoutRepository.getAll();
    setWorkouts(loaded);
  }, []);
  const roburformaAutoLog = useRoburformaAutoLog(reloadWorkouts);

  // Weight, age, pulse and heart rate zones come from RoburformaAI when signed in.
  useEffect(() => {
    loadRoburformaAccount()
      .then((acc) => (acc ? syncRoburformaProfile(acc, updateSettings) : undefined))
      .catch(() => undefined);
  }, [updateSettings]);

  useEffect(() => {
    let cancelled = false;
    localWorkoutRepository.getAll().then((loaded) => {
      if (cancelled) return;
      setWorkouts(loaded);
      setWorkoutsLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Saves locally and returns as soon as the workout is safe; logging continues via the retry queue. */
  const handleWorkoutComplete = useCallback(
    async (workout: Workout) => {
      await localWorkoutRepository.save(workout);
      await reloadWorkouts();
      roburformaAutoLog.queueWorkout(workout.id).catch((err: unknown) => {
        console.warn('RoburformaAI logging failed:', err);
      });
    },
    [reloadWorkouts, roburformaAutoLog]
  );

  // Offer to recover an unfinished workout if the app was killed or crashed mid-run.
  const checkedSnapshotRef = useRef(false);
  useEffect(() => {
    if (!workoutsLoaded || checkedSnapshotRef.current) return;
    checkedSnapshotRef.current = true;
    loadSnapshot()
      .then((snapshot) => {
        if (!snapshot) return;
        Alert.alert(
          'Oavslutat pass hittades',
          'Ett pass pågick när appen stängdes. Vill du fortsätta, spara eller slänga passet?',
          [
            {
              text: 'Släng',
              style: 'destructive',
              onPress: () => {
                clearSnapshot().catch(() => undefined);
              },
            },
            {
              text: 'Spara',
              onPress: () => {
                const built = buildWorkoutFromSnapshot(snapshot, {
                  weightKg: settings.weightKg,
                  strideLengthM: stride.strideLengthM,
                });
                clearSnapshot().catch(() => undefined);
                if (built) {
                  handleWorkoutComplete(built).catch(() => undefined);
                }
              },
            },
            {
              text: 'Fortsätt',
              onPress: () => {
                setActiveTab('track');
                tracker.restore(snapshot).catch(() => undefined);
              },
            },
          ]
        );
      })
      .catch(() => undefined);
  }, [handleWorkoutComplete, settings.weightKg, stride.strideLengthM, tracker, workoutsLoaded]);

  const handleLogToRoburforma = useCallback(
    async (workout: Workout): Promise<{ success: boolean; message: string }> => {
      const res = await roburformaAutoLog.logWorkoutNow(workout);
      if (res.updated) setSelectedWorkout(res.updated);
      return res;
    },
    [roburformaAutoLog]
  );

  const handleDeleteWorkout = useCallback(
    async (id: string) => {
      await localWorkoutRepository.remove(id);
      await reloadWorkouts();
    },
    [reloadWorkouts]
  );

  const handleUpdateWorkout = useCallback(
    async (workout: Workout, edits: WorkoutEdits) => {
      const { distanceMeters, ...rest } = edits;
      const changes: Partial<Workout> = { ...rest };
      const distanceChanged =
        typeof distanceMeters === 'number' && Math.round(distanceMeters) !== Math.round(workout.distanceMeters);
      const distance = distanceChanged ? distanceMeters : workout.distanceMeters;
      if (distanceChanged) {
        // E.g. the treadmill display showed a different distance: it also calibrates the stride.
        changes.distanceMeters = distance;
        changes.distanceCorrected = true;
        changes.avgPaceSecondsPerKm = calculatePaceSecondsPerKm(distance, workout.durationSeconds);
        changes.avgSpeedKmh = calculateSpeedKmh(distance, workout.durationSeconds);
        if (workout.totalSteps) changes.strideLengthM = strideLength(distance, workout.totalSteps);
      }
      if (distanceChanged || edits.activityType !== workout.activityType) {
        changes.caloriesEstimate = estimateCalories(
          edits.activityType,
          workout.durationSeconds,
          settings.weightKg,
          distance
        );
      }
      const updated = await localWorkoutRepository.patch(workout.id, changes);
      if (updated) setSelectedWorkout(updated);
      await reloadWorkouts();
    },
    [reloadWorkouts, settings.weightKg]
  );

  const handleSeedDemo = useCallback(async () => {
    const seeded = await localWorkoutRepository.seedDemoWorkouts();
    setWorkouts(seeded);
  }, []);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <StatusBar style={isDark ? 'light' : 'dark'} />

        <View style={styles.content}>
          {activeTab === 'track' && (
            <TrackScreen
              tracker={tracker}
              onWorkoutComplete={handleWorkoutComplete}
              plannedSession={plannedSession}
              onSelectPlannedSession={setPlannedSession}
              heartRate={heartRate}
              cadence={cadence}
            />
          )}
          {activeTab === 'history' && (
            <HistoryScreen
              workouts={workouts}
              onSelectWorkout={setSelectedWorkout}
              onSeedDemo={handleSeedDemo}
            />
          )}
          {activeTab === 'stats' && <StatsScreen workouts={workouts} />}
          {activeTab === 'profile' && <ProfileScreen workouts={workouts} />}
          {activeTab === 'settings' && (
            <SettingsScreen
              workouts={workouts}
              onWorkoutsImported={reloadWorkouts}
              heartRate={heartRate}
              glasses={glasses}
              sync={sync}
            />
          )}
        </View>

        <View style={styles.tabBar} accessibilityRole="tablist">
          {TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                style={styles.tabItem}
                onPress={() => setActiveTab(tab.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={tab.label}
              >
                <Ionicons
                  name={active ? tab.activeIcon : tab.icon}
                  size={22}
                  color={active ? colors.primary : colors.textMuted}
                />
                <Text
                  style={[styles.tabLabel, active && styles.tabLabelActive]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <WorkoutDetailModal
          // Remount per workout so edit state never leaks between workouts
          key={selectedWorkout?.id ?? 'none'}
          workout={selectedWorkout}
          onClose={() => setSelectedWorkout(null)}
          onDelete={handleDeleteWorkout}
          onLogToRoburforma={handleLogToRoburforma}
          onUpdate={handleUpdateWorkout}
          pendingRoburformaLog={
            selectedWorkout ? roburformaAutoLog.pendingIds.includes(selectedWorkout.id) : false
          }
        />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const createStyles = (colors: Palette) =>
  StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    flex: 1,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: 8,
    paddingBottom: 6,
  },
  tabItem: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  tabLabelActive: {
    color: colors.primary,
    fontWeight: '800',
  },
});
