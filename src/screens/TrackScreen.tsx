import React, { useRef } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ACTIVITY_META, ActivityType, Workout } from '../types/workout';
import { colors } from '../theme';
import { TrackerState } from '../hooks/useLocationTracker';
import { RouteMap } from '../components/RouteMap';
import { formatDistanceKm, formatDuration, formatPace } from '../utils/geo';

interface TrackScreenProps {
  tracker: TrackerState;
  onWorkoutComplete: (workout: Workout) => Promise<void>;
}

const ACTIVITIES: ActivityType[] = ['run', 'trail', 'walk', 'cycle'];

export function TrackScreen({ tracker, onWorkoutComplete }: TrackScreenProps) {
  const activeMeta = ACTIVITY_META[tracker.activityType];
  // Guards against a double tap building and saving the same workout twice.
  const finishingRef = useRef(false);

  const handleFinish = async () => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    try {
      const workout = tracker.stopAndBuildWorkout();
      if (!workout) {
        Alert.alert('För kort pass', 'Spåra i minst några sekunder innan du sparar.');
        return;
      }
      try {
        await onWorkoutComplete(workout);
      } catch {
        Alert.alert('Kunde inte spara passet', 'Något gick fel när passet skulle sparas. Försök igen.');
        return;
      }
      Alert.alert(
        'Pass sparat!',
        `${workout.title} — ${formatDistanceKm(workout.distanceMeters)} km på ${formatDuration(workout.durationSeconds)}.`
      );
    } finally {
      finishingRef.current = false;
    }
  };

  const handleDiscard = () => {
    Alert.alert('Avbryt pass?', 'Nuvarande spårning kommer inte att sparas.', [
      { text: 'Fortsätt passet', style: 'cancel' },
      { text: 'Kasta', style: 'destructive', onPress: tracker.discard },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.topRow}>
        <View>
          <Text style={styles.brand}>Run4fun</Text>
          <Text style={styles.subtitle}>
            {tracker.status === 'tracking'
              ? 'Spårar live…'
              : tracker.status === 'paused'
                ? 'Pausad'
                : 'Redo för nästa pass'}
          </Text>
        </View>

        <View style={styles.simPill}>
          <Text style={styles.simLabel}>GPS-sim</Text>
          <Switch
            value={tracker.simulationMode}
            onValueChange={tracker.setSimulationMode}
            disabled={tracker.status !== 'idle'}
            trackColor={{ false: colors.border, true: colors.primaryDark }}
            thumbColor={tracker.simulationMode ? colors.primary : colors.textMuted}
          />
        </View>
      </View>

      {tracker.status === 'idle' && (
        <View style={styles.activityRow}>
          {ACTIVITIES.map((type) => {
            const meta = ACTIVITY_META[type];
            const selected = tracker.activityType === type;
            return (
              <Pressable
                key={type}
                onPress={() => tracker.setActivityType(type)}
                style={[
                  styles.activityChip,
                  selected && {
                    borderColor: meta.color,
                    backgroundColor: `${meta.color}22`,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.activityChipText,
                    selected && { color: meta.color, fontWeight: '700' },
                  ]}
                >
                  {meta.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {tracker.permissionError && (
        <View style={styles.errorBanner}>
          <Ionicons name="warning-outline" size={18} color={colors.warning} />
          <Text style={styles.errorText}>{tracker.permissionError}</Text>
        </View>
      )}

      <RouteMap
        route={tracker.route}
        currentLocation={tracker.currentLocation}
        followUser={tracker.status === 'tracking'}
        strokeColor={activeMeta.color}
        height={250}
      />

      {/* Big Runkeeper-style HUD */}
      <View style={styles.hudCard}>
        <View style={styles.hudPrimary}>
          <Text style={styles.hudLabel}>TID</Text>
          <Text style={styles.hudBigValue}>
            {formatDuration(tracker.elapsedSeconds)}
          </Text>
        </View>

        <View style={styles.hudDivider} />

        <View style={styles.hudMetricsRow}>
          <View style={styles.hudMetric}>
            <Text style={styles.hudLabel}>DISTANS (KM)</Text>
            <Text style={styles.hudValue}>
              {formatDistanceKm(tracker.distanceMeters)}
            </Text>
          </View>

          <View style={styles.hudMetric}>
            <Text style={styles.hudLabel}>TEMPO (/KM)</Text>
            <Text style={styles.hudValue}>
              {formatPace(tracker.currentPaceSecondsPerKm)}
            </Text>
          </View>

          <View style={styles.hudMetric}>
            <Text style={styles.hudLabel}>SNITT (/KM)</Text>
            <Text style={styles.hudValue}>
              {formatPace(tracker.avgPaceSecondsPerKm)}
            </Text>
          </View>
        </View>
      </View>

      {/* Primary Action Controls */}
      <View style={styles.controlsRow}>
        {tracker.status === 'idle' && (
          <Pressable
            style={[styles.mainBtn, { backgroundColor: activeMeta.color }]}
            onPress={tracker.start}
          >
            <Ionicons name="play" size={24} color={colors.primaryInk} />
            <Text style={styles.mainBtnText}>Starta {activeMeta.label}</Text>
          </Pressable>
        )}

        {tracker.status === 'tracking' && (
          <>
            <Pressable
              style={[styles.mainBtn, { backgroundColor: colors.warning, flex: 1 }]}
              onPress={tracker.pause}
            >
              <Ionicons name="pause" size={22} color={colors.primaryInk} />
              <Text style={styles.mainBtnText}>Pausa</Text>
            </Pressable>
            <Pressable
              style={[styles.mainBtn, { backgroundColor: colors.danger, flex: 1 }]}
              onPress={handleFinish}
            >
              <Ionicons name="stop" size={22} color={colors.primaryInk} />
              <Text style={[styles.mainBtnText, { color: colors.primaryInk }]}>Avsluta</Text>
            </Pressable>
          </>
        )}

        {tracker.status === 'paused' && (
          <>
            <Pressable
              style={[styles.iconBtn, { borderColor: colors.danger }]}
              onPress={handleDiscard}
            >
              <Ionicons name="trash-outline" size={22} color={colors.danger} />
            </Pressable>
            <Pressable
              style={[styles.mainBtn, { backgroundColor: colors.primary, flex: 1 }]}
              onPress={tracker.resume}
            >
              <Ionicons name="play" size={22} color={colors.primaryInk} />
              <Text style={styles.mainBtnText}>Fortsätt</Text>
            </Pressable>
            <Pressable
              style={[styles.mainBtn, { backgroundColor: colors.teal, flex: 1 }]}
              onPress={handleFinish}
            >
              <Ionicons name="checkmark" size={22} color={colors.primaryInk} />
              <Text style={styles.mainBtnText}>Spara</Text>
            </Pressable>
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 18,
    gap: 14,
    paddingBottom: 32,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  brand: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 13,
  },
  simPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
  },
  simLabel: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  activityRow: {
    flexDirection: 'row',
    gap: 8,
  },
  activityChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  activityChipText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '600',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.35)',
    borderRadius: 12,
    padding: 10,
  },
  errorText: {
    color: colors.warning,
    fontSize: 12,
    flex: 1,
  },
  hudCard: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 14,
  },
  hudPrimary: {
    alignItems: 'center',
  },
  hudLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 4,
  },
  hudBigValue: {
    color: colors.text,
    fontSize: 44,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  hudDivider: {
    height: 1,
    backgroundColor: colors.border,
  },
  hudMetricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  hudMetric: {
    flex: 1,
    alignItems: 'center',
  },
  hudValue: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  controlsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  mainBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
    borderRadius: 16,
  },
  mainBtnText: {
    color: colors.primaryInk,
    fontSize: 16,
    fontWeight: '800',
  },
  iconBtn: {
    width: 54,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
