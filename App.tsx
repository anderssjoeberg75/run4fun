import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Workout } from './src/types/workout';
import { colors } from './src/theme';
import {
  loadIntegrationConfig,
  localWorkoutRepository,
} from './src/storage/workoutRepository';
import { dispatchWorkoutEvent } from './src/services/integrations';
import { uploadWorkoutToStrava } from './src/services/strava';
import { TrackScreen } from './src/screens/TrackScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { StatsScreen } from './src/screens/StatsScreen';
import { IntegrationsScreen } from './src/screens/IntegrationsScreen';
import { WorkoutDetailModal } from './src/components/WorkoutDetailModal';
import { useLocationTracker } from './src/hooks/useLocationTracker';

type TabKey = 'track' | 'history' | 'stats' | 'integrations';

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
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('track');
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [selectedWorkout, setSelectedWorkout] = useState<Workout | null>(null);
  // Owned by App (not TrackScreen) so an active workout survives switching tabs.
  const tracker = useLocationTracker();

  const reloadWorkouts = useCallback(async () => {
    const loaded = await localWorkoutRepository.getAll();
    setWorkouts(loaded);
  }, []);

  useEffect(() => {
    reloadWorkouts();
  }, [reloadWorkouts]);

  /** Pushes a newly saved workout to REST/webhooks and Strava. Runs in the background. */
  const syncCompletedWorkout = useCallback(
    async (workout: Workout) => {
      const config = await loadIntegrationConfig();

      if (config.autoSyncOnComplete) {
        const result = await dispatchWorkoutEvent('workout.completed', workout, config);
        if (result.anySuccess) {
          await localWorkoutRepository.patch(workout.id, { syncedAt: new Date().toISOString() });
        }
      }

      if (config.strava?.enabled && config.strava?.autoSync && config.strava?.accessToken) {
        const stravaRes = await uploadWorkoutToStrava(workout, config.strava);
        if (stravaRes.success) {
          await localWorkoutRepository.patch(workout.id, {
            stravaSyncedAt: new Date().toISOString(),
            stravaUploadId: stravaRes.uploadId ?? null,
            stravaActivityId: stravaRes.activityId ?? null,
          });
        }
      }

      await reloadWorkouts();
    },
    [reloadWorkouts]
  );

  /** Saves locally and returns as soon as the workout is safe; syncing continues in the background. */
  const handleWorkoutComplete = useCallback(
    async (workout: Workout) => {
      await localWorkoutRepository.save(workout);
      await reloadWorkouts();
      syncCompletedWorkout(workout).catch((err: unknown) => {
        console.warn('Background sync failed:', err);
      });
    },
    [reloadWorkouts, syncCompletedWorkout]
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

  const handleSeedDemo = useCallback(async () => {
    const seeded = await localWorkoutRepository.seedDemoWorkouts();
    setWorkouts(seeded);
  }, []);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <StatusBar style="light" />

        <View style={styles.content}>
          {activeTab === 'track' && (
            <TrackScreen tracker={tracker} onWorkoutComplete={handleWorkoutComplete} />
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
        </View>

        <View style={styles.tabBar}>
          {TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                style={styles.tabItem}
                onPress={() => setActiveTab(tab.key)}
              >
                <Ionicons
                  name={active ? tab.activeIcon : tab.icon}
                  size={22}
                  color={active ? colors.primary : colors.textMuted}
                />
                <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <WorkoutDetailModal
          workout={selectedWorkout}
          onClose={() => setSelectedWorkout(null)}
          onDelete={handleDeleteWorkout}
          onSyncNow={handleSyncWorkoutNow}
          onSyncStrava={handleSyncStravaNow}
        />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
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
