import React, { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ACTIVITY_META, Workout } from '../types/workout';
import { Palette } from '../theme';
import { useSettings, useTheme } from '../context/SettingsContext';
import { calculateSplits, formatDuration, formatPace } from '../utils/geo';
import { shareGpx } from '../services/gpxExport';
import {
  formatDistance,
  formatPaceForUnit,
  METERS_PER_UNIT,
  speedForUnit,
  speedLabel,
} from '../utils/units';
import { RouteMap } from './RouteMap';

export type WorkoutEdits = Pick<Workout, 'title' | 'activityType' | 'notes'> & {
  /** Corrected distance; only offered for workouts without a GPS route (treadmill). */
  distanceMeters?: number;
};

interface WorkoutDetailModalProps {
  workout: Workout | null;
  onClose: () => void;
  onDelete: (id: string) => void;
  onLogToRoburforma: (workout: Workout) => Promise<{ success: boolean; message: string }>;
  onUpdate: (workout: Workout, edits: WorkoutEdits) => Promise<void>;
  /** True when the workout is queued for automatic RoburformaAI logging (e.g. finished offline). */
  pendingRoburformaLog?: boolean;
}

export function WorkoutDetailModal({
  workout,
  onClose,
  onDelete,
  onLogToRoburforma,
  onUpdate,
  pendingRoburformaLog = false,
}: WorkoutDetailModalProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { units } = useSettings().settings;
  const [syncing, setSyncing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<WorkoutEdits>({ title: '', activityType: 'run', notes: '' });
  const [distanceDraft, setDistanceDraft] = useState('');

  const splits = useMemo(() => {
    if (!workout) return [];
    const existing = Array.isArray(workout.splits) ? workout.splits : [];
    return units === 'km' ? existing : calculateSplits(workout.route, METERS_PER_UNIT[units]);
  }, [workout, units]);

  if (!workout) return null;

  const meta = ACTIVITY_META[workout.activityType] ?? ACTIVITY_META.run;
  const dateLabel = new Date(workout.startedAt).toLocaleString('sv-SE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  const unitName = units === 'km' ? 'Kilometertider' : 'Miletider';
  const hasRoute = workout.route.length >= 2;
  // Without GPS the distance is an estimate from steps, so it can be corrected by hand.
  const distanceEditable = !hasRoute;

  const startEditing = () => {
    setDraft({ title: workout.title, activityType: workout.activityType, notes: workout.notes ?? '' });
    setDistanceDraft(formatDistance(workout.distanceMeters, units));
    setEditing(true);
  };

  const saveEdits = async () => {
    const title = draft.title.trim();
    if (!title) {
      Alert.alert('Titel saknas', 'Ge passet en titel.');
      return;
    }
    let distanceMeters: number | undefined;
    if (distanceEditable) {
      const parsed = Number(distanceDraft.trim().replace(',', '.'));
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 500) {
        Alert.alert('Ogiltig distans', `Ange distansen i ${units}, t.ex. 5,2.`);
        return;
      }
      // Only a real change counts as a correction, not the rounding in the text field.
      if (distanceDraft.trim() !== formatDistance(workout.distanceMeters, units)) {
        distanceMeters = parsed * METERS_PER_UNIT[units];
      }
    }
    await onUpdate(workout, {
      ...draft,
      title,
      notes: draft.notes?.trim() || undefined,
      ...(distanceMeters !== undefined ? { distanceMeters } : null),
    });
    setEditing(false);
  };

  const handleShareGpx = async () => {
    try {
      await shareGpx(workout);
    } catch {
      Alert.alert('Kunde inte dela', 'GPX-export misslyckades.');
    }
  };

  const handleLogToRoburforma = async () => {
    setSyncing(true);
    try {
      const res = await onLogToRoburforma(workout);
      Alert.alert(res.success ? 'Loggat i RoburformaAI! 🏃' : 'Kunde inte logga passet', res.message);
    } finally {
      setSyncing(false);
    }
  };

  const handleDelete = () => {
    Alert.alert('Ta bort pass?', `Vill du ta bort "${workout.title}"?`, [
      { text: 'Avbryt', style: 'cancel' },
      {
        text: 'Ta bort',
        style: 'destructive',
        onPress: () => {
          onDelete(workout.id);
          onClose();
        },
      },
    ]);
  };

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <View style={[styles.badge, { backgroundColor: `${meta.color}22` }]}>
              <Text style={[styles.badgeText, { color: meta.color }]}>{meta.label}</Text>
            </View>
            <Text style={styles.title} accessibilityRole="header">
              {workout.title}
            </Text>
            <Text style={styles.date}>{dateLabel}</Text>
          </View>
          <View style={styles.headerButtons}>
            {!editing && (
              <Pressable
                style={styles.closeBtn}
                onPress={startEditing}
                accessibilityRole="button"
                accessibilityLabel="Redigera pass"
              >
                <Ionicons name="create-outline" size={20} color={colors.text} />
              </Pressable>
            )}
            <Pressable
              style={styles.closeBtn}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Stäng"
            >
              <Ionicons name="close" size={22} color={colors.text} />
            </Pressable>
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {editing && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Redigera pass</Text>
              <Text style={styles.inputLabel}>Titel</Text>
              <TextInput
                style={styles.input}
                value={draft.title}
                onChangeText={(title) => setDraft((d) => ({ ...d, title }))}
                accessibilityLabel="Titel"
                maxLength={80}
              />
              {distanceEditable && (
                <>
                  <Text style={styles.inputLabel}>Distans ({units})</Text>
                  <TextInput
                    style={styles.input}
                    value={distanceDraft}
                    onChangeText={setDistanceDraft}
                    keyboardType="decimal-pad"
                    accessibilityLabel={`Distans i ${units}`}
                    accessibilityHint="Rätta distansen, t.ex. från löpbandets display. Det kalibrerar även din steglängd."
                  />
                  {workout.totalSteps ? (
                    <Text style={styles.inputHint}>
                      Rätta mot löpbandets display – då kalibreras även din steglängd.
                    </Text>
                  ) : null}
                </>
              )}
              <Text style={styles.inputLabel}>Anteckningar</Text>
              <TextInput
                style={[styles.input, styles.notesInput]}
                value={draft.notes ?? ''}
                onChangeText={(notes) => setDraft((d) => ({ ...d, notes }))}
                multiline
                accessibilityLabel="Anteckningar"
                maxLength={1000}
              />
              <View style={styles.editButtons}>
                <Pressable
                  style={[styles.actionBtn, styles.secondaryBtn, styles.flex1]}
                  onPress={() => setEditing(false)}
                  accessibilityRole="button"
                >
                  <Text style={styles.secondaryBtnText}>Avbryt</Text>
                </Pressable>
                <Pressable
                  style={[styles.actionBtn, styles.primaryBtn, styles.flex1]}
                  onPress={saveEdits}
                  accessibilityRole="button"
                >
                  <Text style={styles.primaryBtnText}>Spara</Text>
                </Pressable>
              </View>
            </View>
          )}

          {hasRoute || !workout.treadmill ? (
            <RouteMap route={workout.route} strokeColor={meta.color} height={230} />
          ) : (
            <View style={styles.treadmillBanner}>
              <Ionicons name="footsteps" size={22} color={meta.color} />
              <Text style={styles.treadmillText}>
                Löpband – distansen är beräknad från steg × steglängd
                {workout.distanceCorrected ? ' och rättad i efterhand' : ''}.
              </Text>
            </View>
          )}

          <View style={styles.statsGrid}>
            <StatTile label="Distans" value={`${formatDistance(workout.distanceMeters, units)} ${units}`} />
            <StatTile label="Tid" value={formatDuration(workout.durationSeconds)} />
            <StatTile
              label="Snittempo"
              value={`${formatPaceForUnit(workout.avgPaceSecondsPerKm, units)} /${units}`}
            />
            <StatTile
              label="Hastighet"
              value={`${speedForUnit(workout.avgSpeedKmh, units).toFixed(1)} ${speedLabel(units)}`}
            />
            <StatTile label="Höjdmeter" value={`+${workout.elevationGainMeters} m`} />
            <StatTile label="Kalorier" value={`${workout.caloriesEstimate} kcal`} />
            {typeof workout.avgHeartRate === 'number' && (
              <StatTile label="Snittpuls" value={`${workout.avgHeartRate} bpm`} />
            )}
            {typeof workout.maxHeartRate === 'number' && (
              <StatTile label="Maxpuls" value={`${workout.maxHeartRate} bpm`} />
            )}
            {typeof workout.avgCadence === 'number' && (
              <StatTile label="Stegfrekvens" value={`${workout.avgCadence} spm`} />
            )}
            {typeof workout.totalSteps === 'number' && workout.totalSteps > 0 && (
              <StatTile label="Steg" value={workout.totalSteps.toLocaleString('sv-SE')} />
            )}
            {typeof workout.strideLengthM === 'number' && (
              <StatTile label="Steglängd" value={`${Math.round(workout.strideLengthM * 100)} cm`} />
            )}
          </View>

          {!editing && workout.notes ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Anteckningar</Text>
              <Text style={styles.notesText}>{workout.notes}</Text>
            </View>
          ) : null}

          {splits.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{unitName} (splits)</Text>
              {splits.map((split) => (
                <View
                  key={split.kilometer}
                  style={styles.splitRow}
                  accessible
                  accessibilityLabel={`${units === 'km' ? 'Kilometer' : 'Mile'} ${split.kilometer}: ${formatPace(split.paceSecondsPerKm)} per ${units}`}
                >
                  <Text style={styles.splitKm}>
                    {units === 'km' ? 'Km' : 'Mi'} {split.kilometer}
                  </Text>
                  <Text style={styles.splitPace}>
                    {formatPace(split.paceSecondsPerKm)} /{units}
                  </Text>
                </View>
              ))}
            </View>
          )}

          <View style={styles.actions}>
            <Pressable
              style={[styles.actionBtn, styles.primaryBtn, workout.roburformaSyncedAt && styles.disabledBtn]}
              onPress={handleLogToRoburforma}
              disabled={syncing || Boolean(workout.roburformaSyncedAt)}
              accessibilityRole="button"
              accessibilityState={{ busy: syncing, disabled: Boolean(workout.roburformaSyncedAt) }}
            >
              <Ionicons
                name={workout.roburformaSyncedAt ? 'checkmark-circle' : 'cloud-upload-outline'}
                size={18}
                color={colors.primaryInk}
              />
              <Text style={styles.primaryBtnText}>
                {syncing
                  ? 'Skickar…'
                  : workout.roburformaSyncedAt
                    ? 'Loggat i RoburformaAI ✓'
                    : pendingRoburformaLog
                      ? 'Väntar på att loggas i RoburformaAI'
                      : 'Logga i RoburformaAI'}
              </Text>
            </Pressable>

            {hasRoute && (
              <Pressable
                style={[styles.actionBtn, styles.secondaryBtn]}
                onPress={handleShareGpx}
                accessibilityRole="button"
              >
                <Ionicons name="share-outline" size={18} color={colors.text} />
                <Text style={styles.secondaryBtnText}>Exportera GPX</Text>
              </Pressable>
            )}

            <Pressable
              style={[styles.actionBtn, styles.dangerBtn]}
              onPress={handleDelete}
              accessibilityRole="button"
            >
              <Ionicons name="trash-outline" size={18} color={colors.danger} />
              <Text style={styles.dangerBtnText}>Ta bort pass</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.statTile} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

const createStyles = (colors: Palette) =>
  StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  headerText: {
    flex: 1,
    gap: 4,
  },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  title: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '800',
  },
  date: {
    color: colors.textMuted,
    fontSize: 13,
  },
  headerButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: 20,
    gap: 18,
    paddingBottom: 40,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  statTile: {
    width: '48%',
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statLabel: {
    color: colors.textMuted,
    fontSize: 12,
    marginBottom: 4,
  },
  statValue: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  section: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  splitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  splitKm: {
    color: colors.textMuted,
    fontSize: 14,
  },
  splitPace: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  actions: {
    gap: 10,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
  },
  primaryBtn: {
    backgroundColor: colors.primary,
  },
  primaryBtnText: {
    color: colors.primaryInk,
    fontWeight: '800',
    fontSize: 15,
  },
  secondaryBtn: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  secondaryBtnText: {
    color: colors.text,
    fontWeight: '700',
    fontSize: 15,
  },
  dangerBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
  },
  dangerBtnText: {
    color: colors.danger,
    fontWeight: '700',
    fontSize: 15,
  },
  disabledBtn: {
    opacity: 0.7,
  },
  flex1: {
    flex: 1,
  },
  inputLabel: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
  inputHint: {
    color: colors.textMuted,
    fontSize: 12,
  },
  treadmillBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 14,
  },
  treadmillText: {
    color: colors.textMuted,
    fontSize: 13,
    flex: 1,
  },
  input: {
    color: colors.text,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  notesInput: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  notesText: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
  },
  editButtons: {
    flexDirection: 'row',
    gap: 10,
  },
});
