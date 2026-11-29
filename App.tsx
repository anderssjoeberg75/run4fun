import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Workout } from './src/types/workout';
import { Palette } from './src/theme';
import { SettingsProvider, useSettings, useTheme } from './src/context/SettingsContext';
import {
  loadIntegrationConfig,
  localWorkoutRepository,
} from './src/storage/workoutRepository';
import { dispatchWorkoutEvent } from './src/services/integrations';
import { uploadWorkoutToStrava } from './src/services/strava';
import { processDeliveryQueue, syncCompletedWorkout } from './src/services/deliveryQueue';
import { estimateCalories } from './src/utils/geo';
import { TrackScreen } from './src/screens/TrackScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { StatsScreen } from './src/screens/StatsScreen';
import { IntegrationsScreen } from './src/screens/IntegrationsScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { WorkoutDetailModal, WorkoutEdits } from './src/components/WorkoutDetailModal';
import { useLocationTracker } from './src/hooks/useLocationTracker';
import { useWorkoutFeedback } from './src/hooks/useWorkoutFeedback';
import { usePlannedSessionCoach } from './src/hooks/usePlannedSessionCoach';
import { useHeartRateMonitor } from './src/hooks/useHeartRateMonitor';
import { PlannedSession } from './src/services/roburforma';

type TabKey = 'track' | 'history' | 'stats' | 'integrations' | 'settings';

const TABS: {
  key: TabKey;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
}[] = [
  { key: 'track', label: 'Spåra', icon: 'navigate-outline', activeIcon: 'navigate' },
  { key: 'history', label: 'Historik', icon: 'list-outline', activeIcon: 'list' },
  { key: 'stats', label: 'Statistik', icon: 'bar-chart-outline', activeIcon: 'bar-chart' },
  {
    key: 'integrations',
    label: 'API / Hooks',
    icon: 'git-network-outline',
    activeIcon: 'git-network',
  },
  { key: 'settings', label: 'Inställningar', icon: 'settings-outline', activeIcon: 'settings' },
];

/** How often the retry queue is checked while the app is open. */
const QUEUE_INTERVAL_MS = 60_000;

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
  const { settings } = useSettings();
  const [activeTab, setActiveTab] = useState<TabKey>('track');
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [selectedWorkout, setSelectedWorkout] = useState<Workout | null>(null);
  // Owned by App (not TrackScreen) so an active workout survives switching tabs.
  const tracker = useLocationTracker({ autoPause: settings.autoPause, weightKg: settings.weightKg });
  useWorkoutFeedback(tracker, settings);
  // Owned here so the chest strap stays connected across tab switches.
  const heartRate = useHeartRateMonitor(settings.heartRateDevice);
  // Selected RoburformaAI session; owned here so its step guide survives tab switches.
  const [plannedSession, setPlannedSession] = useState<PlannedSession | null>(null);
  usePlannedSessionCoach(tracker, plannedSession, settings);

  const reloadWorkouts = useCallback(async () => {
    const loaded = await localWorkoutRepository.getAll();
    setWorkouts(loaded);
  }, []);

  useEffect(() => {
    let cancelled = false;
    localWorkoutRepository.getAll().then((loaded) => {
      if (!cancelled) setWorkouts(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Retry failed integration deliveries: at launch, when returning to the app, and periodically.
  useEffect(() => {
    const run = () => {
      processDeliveryQueue()
        .then((r) => (r.delivered > 0 ? reloadWorkouts() : undefined))
        .catch((err: unknown) => console.warn('Delivery queue failed:', err));
    };
    run();
    const timer = setInterval(run, QUEUE_INTERVAL_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [reloadWorkouts]);

  /** Saves locally and returns as soon as the workout is safe; syncing continues in the background. */
  const handleWorkoutComplete = useCallback(
    async (workout: Workout) => {
      await localWorkoutRepository.save(workout);
      await reloadWorkouts();
      syncCompletedWorkout(workout)
        .then(reloadWorkouts)
        .catch((err: unknown) => {
          console.warn('Background sync failed:', err);
        });
    },
    [reloadWorkouts]
  );

  const handleSyncWorkoutNow = useCallback(
    async (workout: Workout): Promise<boolean> => {
      const result = await dispatchWorkoutEvent('workout.completed', workout);
      if (result.anySuccess) {
        const synced = await localWorkoutRepository.patch(workout.id, {
          syncedAt: new Date().toISOString(),
        });
        if (synced) setSelectedWorkout(synced);
        await reloadWorkouts();
      }
      return result.anySuccess;
    },
    [reloadWorkouts]
  );

  const handleSyncStravaNow = useCallback(
    async (workout: Workout): Promise<{ success: boolean; message: string }> => {
      const config = await loadIntegrationConfig();
      if (!config.strava?.enabled || !config.strava?.accessToken) {
        return {
          success: false,
          message: 'Strava är inte aktiverat. Konfigurera din token under fliken Integrationer.',
        };
      }
      const res = await uploadWorkoutToStrava(workout, config.strava);
      if (res.success) {
        const synced = await localWorkoutRepository.patch(workout.id, {
          stravaSyncedAt: new Date().toISOString(),
          stravaUploadId: res.uploadId ?? null,
          stravaActivityId: res.activityId ?? null,
        });
        if (synced) setSelectedWorkout(synced);
        await reloadWorkouts();
      }
      return res;
    },
    [reloadWorkouts]
  );

  const handleDeleteWorkout = useCallback(
    async (id: string) => {
      const target = workouts.find((w) => w.id === id);
      await localWorkoutRepository.remove(id);
      await reloadWorkouts();
      if (target) {
        const config = await loadIntegrationConfig();
        if (config.autoSyncOnComplete) {
          await dispatchWorkoutEvent('workout.deleted', target, config);
        }
      }
    },
    [reloadWorkouts, workouts]
  );

  const handleUpdateWorkout = useCallback(
    async (workout: Workout, edits: WorkoutEdits) => {
      const changes: Partial<Workout> = { ...edits };
      if (edits.activityType !== workout.activityType) {
        changes.caloriesEstimate = estimateCalories(
          edits.activityType,
          workout.durationSeconds,
          settings.weightKg,
          workout.distanceMeters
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
          {activeTab === 'integrations' && <IntegrationsScreen />}
          {activeTab === 'settings' && (
            <SettingsScreen
              workouts={workouts}
              onWorkoutsImported={reloadWorkouts}
              heartRate={heartRate}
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
          onSyncNow={handleSyncWorkoutNow}
          onSyncStrava={handleSyncStravaNow}
          onUpdate={handleUpdateWorkout}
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
