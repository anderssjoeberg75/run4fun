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
import { TrackScreen } from './src/screens/TrackScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { StatsScreen } from './src/screens/StatsScreen';
import { IntegrationsScreen } from './src/screens/IntegrationsScreen';
import { WorkoutDetailModal } from './src/components/WorkoutDetailModal';

type TabKey = 'track' | 'history' | 'stats' | 'integrations';

const TABS: Array<{
  key: TabKey;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
}> = [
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

  const reloadWorkouts = useCallback(async () => {
    const loaded = await localWorkoutRepository.getAll();
    setWorkouts(loaded);
  }, []);

  useEffect(() => {
    reloadWorkouts();
  }, [reloadWorkouts]);

  const handleWorkoutComplete = useCallback(async (workout: Workout) => {
    await localWorkoutRepository.save(workout);
    await reloadWorkouts();

    // Auto-dispatch to REST API & webhooks if enabled
    const config = await loadIntegrationConfig();
    if (config.autoSyncOnComplete) {
      const result = await dispatchWorkoutEvent('workout.completed', workout, config);
      if (result.anySuccess) {
        const synced: Workout = { ...workout, syncedAt: new Date().toISOString() };
        await localWorkoutRepository.update(synced);
        await reloadWorkouts();
      }
    }
  }, [reloadWorkouts]);

  const handleSyncWorkoutNow = useCallback(
    async (workout: Workout): Promise<boolean> => {
      const result = await dispatchWorkoutEvent('workout.completed', workout);
      if (result.anySuccess) {
        const synced: Workout = { ...workout, syncedAt: new Date().toISOString() };
        await localWorkoutRepository.update(synced);
        setSelectedWorkout(synced);
        await reloadWorkouts();
      }
      return result.anySuccess;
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
            <TrackScreen onWorkoutComplete={handleWorkoutComplete} />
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
