import React, { useMemo, useRef } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ACTIVITY_META, Workout } from '../types/workout';
import { Palette } from '../theme';
import { useSettings, useTheme } from '../context/SettingsContext';
import { TrackerState } from '../hooks/useLocationTracker';
import { RouteMap } from '../components/RouteMap';
import { formatDuration } from '../utils/geo';
import { summarizeHeartRate } from '../utils/heartRate';
import { formatDistance, formatPaceForUnit } from '../utils/units';
import { PlannedSession } from '../services/roburforma';
import { usePlannedSessions } from '../hooks/usePlannedSessions';
import { PlannedSessionGuide, PlannedSessionsPanel } from '../components/PlannedSessions';
import { HeartRateState } from '../hooks/useHeartRateMonitor';
import { CadenceState } from '../hooks/useCadence';

interface TrackScreenProps {
  tracker: TrackerState;
  onWorkoutComplete: (workout: Workout) => Promise<void>;
  plannedSession: PlannedSession | null;
  onSelectPlannedSession: (session: PlannedSession | null) => void;
  heartRate: HeartRateState;
  cadence: CadenceState;
}

export function TrackScreen({
  tracker,
  onWorkoutComplete,
  plannedSession,
  onSelectPlannedSession,
  heartRate,
  cadence,
}: TrackScreenProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { units, heartRateDevice } = useSettings().settings;
  const unitUpper = units.toUpperCase();
  const activeMeta = ACTIVITY_META[tracker.activityType];
  const showCadence =
    tracker.status !== 'idle' && tracker.activityType !== 'cycle' && cadence.available;
  // Same calculation as the saved workout, so the live average matches what gets stored.
  const avgHeartRate = useMemo(
    () => (heartRateDevice ? summarizeHeartRate(tracker.route)?.avgHeartRate ?? null : null),
    [heartRateDevice, tracker.route]
  );
  const planned = usePlannedSessions();
  // Guards against a double tap building and saving the same workout twice.
  const finishingRef = useRef(false);

  const handleFinish = async () => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    try {
      const built = tracker.stopAndBuildWorkout();
      if (!built) {
        Alert.alert('För kort pass', 'Spåra i minst några sekunder innan du sparar.');
        return;
      }
      const workout: Workout = plannedSession
        ? { ...built, title: plannedSession.title, plannedSessionId: plannedSession.id }
        : built;
      try {
        await onWorkoutComplete(workout);
      } catch {
        Alert.alert('Kunde inte spara passet', 'Något gick fel när passet skulle sparas. Försök igen.');
        return;
      }
      if (plannedSession) {
        onSelectPlannedSession(null);
        planned.refresh().catch(() => undefined);
      }
      Alert.alert(
        'Pass sparat!',
        `${workout.title} — ${formatDistance(workout.distanceMeters, units)} ${units} på ${formatDuration(workout.durationSeconds)}.`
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
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.topRow}>
          <View>
            <Text style={styles.brand} accessibilityRole="header">
              Run4fun
            </Text>
            <Text style={styles.subtitle} accessibilityLiveRegion="polite">
              {tracker.status === 'tracking'
                ? tracker.autoPaused
                  ? 'Auto-pausad – fortsätter när du rör dig'
                  : 'Spårar live…'
                : tracker.status === 'paused'
                  ? 'Pausad'
                  : 'Redo för nästa pass'}
            </Text>
          </View>
        </View>

        {tracker.status === 'idle' && (
          <PlannedSessionsPanel
            state={planned}
            selectedId={plannedSession?.id ?? null}
            onSelect={onSelectPlannedSession}
          />
        )}

        {tracker.status !== 'idle' && plannedSession && (
          <PlannedSessionGuide session={plannedSession} elapsedSeconds={tracker.elapsedSeconds} />
        )}

        {tracker.permissionError && (
          <View style={styles.errorBanner}>
            <Ionicons name="warning-outline" size={18} color={colors.warning} />
            <Text style={styles.errorText}>{tracker.permissionError}</Text>
          </View>
        )}

        {tracker.activityType !== 'cycle' && (
          <View style={styles.modeRow} accessibilityRole="radiogroup">
            {([
              { treadmill: false, label: 'Utomhus', icon: 'navigate-outline' },
              { treadmill: true, label: 'Löpband', icon: 'footsteps-outline' },
            ] as const).map((mode) => {
              const selected = tracker.treadmill === mode.treadmill;
              const locked = tracker.status !== 'idle';
              return (
                <Pressable
                  key={mode.label}
                  style={[styles.modeBtn, selected && styles.modeBtnSelected]}
                  onPress={() => tracker.setTreadmill(mode.treadmill)}
                  disabled={locked}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected, disabled: locked }}
                  accessibilityLabel={mode.label}
                >
                  <Ionicons
                    name={mode.icon}
                    size={16}
                    color={selected ? colors.primaryInk : colors.textMuted}
                  />
                  <Text style={[styles.modeText, selected && styles.modeTextSelected]}>
                    {mode.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {tracker.treadmill ? (
          <View
            style={styles.treadmillCard}
            accessible
            accessibilityLabel={`Löpband. ${tracker.steps} steg, steglängd ${Math.round(tracker.strideLengthM * 100)} centimeter.`}
          >
            <Ionicons name="footsteps" size={28} color={activeMeta.color} />
            <View style={styles.flex1}>
              <Text style={styles.treadmillSteps}>{tracker.steps.toLocaleString('sv-SE')} steg</Text>
              <Text style={styles.treadmillHint}>
                Distans = steg × steglängd ({Math.round(tracker.strideLengthM * 100)} cm). Ändra
                steglängden under Profil, eller rätta distansen i passet efteråt.
              </Text>
              {!cadence.available && !tracker.simulationMode && (
                <Text style={styles.treadmillWarning}>
                  Stegräknaren är inte tillgänglig – tillåt Fysisk aktivitet för Run4fun.
                </Text>
              )}
            </View>
          </View>
        ) : (
          <RouteMap
            route={tracker.route}
            currentLocation={tracker.currentLocation}
            followUser={tracker.status === 'tracking'}
            strokeColor={activeMeta.color}
            // Shorter with a chest strap so the extra pulse row still fits without scrolling.
            height={heartRateDevice ? 220 : 250}
          />
        )}

        {/* Big Runkeeper-style HUD */}
        <View
          style={styles.hudCard}
          accessible
          accessibilityLabel={`Tid ${formatDuration(tracker.elapsedSeconds)}, distans ${formatDistance(tracker.distanceMeters, units)} ${units}, tempo ${formatPaceForUnit(tracker.currentPaceSecondsPerKm, units)}, snittempo ${formatPaceForUnit(tracker.avgPaceSecondsPerKm, units)} per ${units}${
            heartRateDevice
              ? `, puls ${heartRate.bpm ?? 'saknas'}, snittpuls ${avgHeartRate ?? 'saknas'}`
              : ''
          }`}
        >
          <View style={styles.hudPrimary}>
            <Text style={styles.hudLabel}>TID</Text>
            <Text style={styles.hudBigValue}>
              {formatDuration(tracker.elapsedSeconds)}
            </Text>
            {(heartRateDevice || showCadence) && (
              <View style={styles.hudExtras}>
                {heartRateDevice && (
                  <View
                    style={styles.hudPulse}
                    accessible
                    accessibilityLabel={
                      heartRate.bpm !== null ? `Puls ${heartRate.bpm} slag per minut` : 'Ingen puls'
                    }
                  >
                    <Ionicons
                      name={heartRate.bpm !== null ? 'heart' : 'heart-dislike-outline'}
                      size={20}
                      color={heartRate.bpm !== null ? colors.danger : colors.textDim}
                    />
                    <Text style={styles.hudPulseValue}>{heartRate.bpm ?? '--'}</Text>
                    <Text style={styles.hudLabel}>BPM</Text>
                  </View>
                )}
                {heartRateDevice && (
                  <View style={styles.hudPulse}>
                    <Ionicons name="pulse" size={20} color={colors.danger} />
                    <Text style={styles.hudPulseValue}>{avgHeartRate ?? '--'}</Text>
                    <Text style={styles.hudLabel}>SNITT</Text>
                  </View>
                )}
                {showCadence && (
                  <View
                    style={styles.hudPulse}
                    accessible
                    accessibilityLabel={
                      cadence.spm !== null
                        ? `Stegfrekvens ${cadence.spm} steg per minut`
                        : 'Ingen stegfrekvens'
                    }
                  >
                    <Ionicons name="footsteps" size={20} color={colors.teal} />
                    <Text style={styles.hudPulseValue}>{cadence.spm ?? '--'}</Text>
                    <Text style={styles.hudLabel}>SPM</Text>
                  </View>
                )}
              </View>
            )}
          </View>

          <View style={styles.hudDivider} />

          <View style={styles.hudMetricsRow}>
            <View style={styles.hudMetric}>
              <Text style={styles.hudLabel}>DISTANS ({unitUpper})</Text>
              <Text style={styles.hudValue}>
                {formatDistance(tracker.distanceMeters, units)}
              </Text>
            </View>

            <View style={styles.hudMetric}>
              <Text style={styles.hudLabel}>TEMPO (/{unitUpper})</Text>
              <Text style={styles.hudValue}>
                {formatPaceForUnit(tracker.currentPaceSecondsPerKm, units)}
              </Text>
            </View>

            <View style={styles.hudMetric}>
              <Text style={styles.hudLabel}>SNITT (/{unitUpper})</Text>
              <Text style={styles.hudValue}>
                {formatPaceForUnit(tracker.avgPaceSecondsPerKm, units)}
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Primary action controls stay pinned above the tab bar so they never scroll out of view */}
      <View style={styles.controlsRow}>
        {tracker.status === 'idle' && (
          <Pressable
            style={[styles.mainBtn, { backgroundColor: activeMeta.color }]}
            onPress={tracker.start}
            accessibilityRole="button"
            accessibilityLabel={plannedSession ? `Kör ${plannedSession.title}` : `Starta ${activeMeta.label}`}
          >
            <Ionicons name="play" size={24} color={colors.primaryInk} />
            <Text style={styles.mainBtnText} numberOfLines={1}>
              {plannedSession ? `Kör ${plannedSession.title}` : `Starta ${activeMeta.label}`}
            </Text>
          </Pressable>
        )}

        {tracker.status === 'tracking' && (
          <>
            <Pressable
              style={[styles.mainBtn, { backgroundColor: colors.warning, flex: 1 }]}
              onPress={tracker.pause}
              accessibilityRole="button"
              accessibilityLabel="Pausa passet"
            >
              <Ionicons name="pause" size={22} color={colors.primaryInk} />
              <Text style={styles.mainBtnText}>Pausa</Text>
            </Pressable>
            <Pressable
              style={[styles.mainBtn, { backgroundColor: colors.danger, flex: 1 }]}
              onPress={handleFinish}
              accessibilityRole="button"
              accessibilityLabel="Avsluta och spara passet"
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
              accessibilityRole="button"
              accessibilityLabel="Kasta passet"
            >
              <Ionicons name="trash-outline" size={22} color={colors.danger} />
            </Pressable>
            <Pressable
              style={[styles.mainBtn, { backgroundColor: colors.primary, flex: 1 }]}
              onPress={tracker.resume}
              accessibilityRole="button"
              accessibilityLabel="Fortsätt passet"
            >
              <Ionicons name="play" size={22} color={colors.primaryInk} />
              <Text style={styles.mainBtnText}>Fortsätt</Text>
            </Pressable>
            <Pressable
              style={[styles.mainBtn, { backgroundColor: colors.teal, flex: 1 }]}
              onPress={handleFinish}
              accessibilityRole="button"
              accessibilityLabel="Spara passet"
            >
              <Ionicons name="checkmark" size={22} color={colors.primaryInk} />
              <Text style={styles.mainBtnText}>Spara</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

const createStyles = (colors: Palette) =>
  StyleSheet.create({
  screen: {
    flex: 1,
  },
  container: {
    padding: 18,
    gap: 14,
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
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  modeBtnSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  modeText: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '700',
  },
  modeTextSelected: {
    color: colors.primaryInk,
  },
  treadmillCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
  },
  flex1: {
    flex: 1,
  },
  treadmillSteps: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  treadmillHint: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 4,
  },
  treadmillWarning: {
    color: colors.warning,
    fontSize: 12,
    marginTop: 6,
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
  hudExtras: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: 24,
  },
  hudPulse: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginTop: 4,
  },
  hudPulseValue: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '800',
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
    paddingHorizontal: 18,
    paddingVertical: 12,
    backgroundColor: colors.bg,
    borderTopWidth: 1,
    borderColor: colors.border,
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
