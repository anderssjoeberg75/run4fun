import React, { useMemo, useState } from 'react';
import {
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ACTIVITY_META, ActivityType, Workout } from '../types/workout';
import { Palette } from '../theme';
import { useSettings, useTheme } from '../context/SettingsContext';
import { calculateSplits, formatDuration, formatPace, workoutToGpx } from '../utils/geo';
import {
  formatDistance,
  formatPaceForUnit,
  METERS_PER_UNIT,
  speedForUnit,
  speedLabel,
} from '../utils/units';
import { RouteMap } from './RouteMap';

export type WorkoutEdits = Pick<Workout, 'title' | 'activityType' | 'notes'>;

interface WorkoutDetailModalProps {
  workout: Workout | null;
  onClose: () => void;
  onDelete: (id: string) => void;
  onSyncNow: (workout: Workout) => Promise<boolean>;
  onSyncStrava?: (workout: Workout) => Promise<{ success: boolean; message: string }>;
  onUpdate: (workout: Workout, edits: WorkoutEdits) => Promise<void>;
}

const ACTIVITIES: ActivityType[] = ['run', 'trail', 'walk', 'cycle'];

export function WorkoutDetailModal({
  workout,
  onClose,
  onDelete,
  onSyncNow,
  onSyncStrava,
  onUpdate,
}: WorkoutDetailModalProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { units } = useSettings().settings;
  const [syncing, setSyncing] = useState(false);
  const [stravaSyncing, setStravaSyncing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<WorkoutEdits>({ title: '', activityType: 'run', notes: '' });

  const splits = useMemo(() => {
    if (!workout) return [];
    return units === 'km' ? workout.splits : calculateSplits(workout.route, METERS_PER_UNIT[units]);
  }, [workout, units]);

  if (!workout) return null;

  const meta = ACTIVITY_META[workout.activityType];
  const dateLabel = new Date(workout.startedAt).toLocaleString('sv-SE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  const unitName = units === 'km' ? 'Kilometertider' : 'Miletider';

  const startEditing = () => {
    setDraft({ title: workout.title, activityType: workout.activityType, notes: workout.notes ?? '' });
    setEditing(true);
  };

  const saveEdits = async () => {
    const title = draft.title.trim();
    if (!title) {
      Alert.alert('Titel saknas', 'Ge passet en titel.');
      return;
    }
    await onUpdate(workout, { ...draft, title, notes: draft.notes?.trim() || undefined });
    setEditing(false);
  };

  const handleShareGpx = async () => {
    try {
      const gpx = workoutToGpx(workout);
      await Share.share({
        title: `${workout.title}.gpx`,
        message: gpx,
      });
    } catch {
      Alert.alert('Kunde inte dela', 'GPX-export misslyckades.');
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const ok = await onSyncNow(workout);
      Alert.alert(
        ok ? 'Synkat!' : 'Ingen mottagare svarade',
        ok
          ? 'Passet skickades till dina aktiva integrationer.'
          : 'Kontrollera dina webhooks eller REST API under fliken Integrationer. Tillfälliga fel försöks igen automatiskt.'
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleStravaSync = async () => {
    if (!onSyncStrava) return;
    setStravaSyncing(true);
    try {
      const res = await onSyncStrava(workout);
      Alert.alert(
        res.success ? 'Uppladdad till Strava! 🏃‍♂️' : 'Strava-fel',
        res.message
      );
    } finally {
      setStravaSyncing(false);
    }
  };

  const handleOpenStrava = () => {
    Linking.openURL(`https://www.strava.com/activities/${workout.stravaActivityId}`).catch(() =>
      Alert.alert('Kunde inte öppna Strava', 'Länken till aktiviteten kunde inte öppnas.')
    );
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

  const renderStravaAction = () => {
    if (!onSyncStrava) return null;
    if (workout.stravaActivityId) {
      return (
        <Pressable
          style={[styles.actionBtn, styles.stravaBtn]}
          onPress={handleOpenStrava}
          accessibilityRole="link"
          accessibilityLabel="Öppna aktiviteten i Strava"
        >
          <Ionicons name="open-outline" size={18} color="#FFFFFF" />
          <Text style={styles.stravaBtnText}>Öppna i Strava</Text>
        </Pressable>
      );
    }
    if (workout.stravaSyncedAt) {
      // Uploaded, but Strava has not (yet) reported the activity id: avoid a duplicate upload.
      return (
        <View
          style={[styles.actionBtn, styles.stravaBtn, styles.disabledBtn]}
          accessible
          accessibilityLabel="Passet är redan uppladdat till Strava"
        >
          <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" />
          <Text style={styles.stravaBtnText}>Uppladdat till Strava ✓</Text>
        </View>
      );
    }
    return (
      <Pressable
        style={[styles.actionBtn, styles.stravaBtn]}
        onPress={handleStravaSync}
        disabled={stravaSyncing}
        accessibilityRole="button"
        accessibilityState={{ busy: stravaSyncing }}
      >
        <Ionicons name="flame" size={18} color="#FFFFFF" />
        <Text style={styles.stravaBtnText}>
          {stravaSyncing ? 'Skickar till Strava…' : 'Ladda upp till Strava'}
        </Text>
      </Pressable>
    );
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
              <Text style={styles.inputLabel}>Aktivitet</Text>
              <View style={styles.chipRow} accessibilityRole="radiogroup">
                {ACTIVITIES.map((type) => {
                  const m = ACTIVITY_META[type];
                  const selected = draft.activityType === type;
                  return (
                    <Pressable
                      key={type}
                      onPress={() => setDraft((d) => ({ ...d, activityType: type }))}
                      style={[styles.chip, selected && { borderColor: m.color, backgroundColor: `${m.color}22` }]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      accessibilityLabel={m.label}
                    >
                      <Text style={[styles.chipText, selected && { color: m.color }]}>{m.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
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

          <RouteMap
            route={workout.route}
            strokeColor={meta.color}
            height={230}
          />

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
            {renderStravaAction()}

            <Pressable
              style={[styles.actionBtn, styles.primaryBtn]}
              onPress={handleSync}
              disabled={syncing}
              accessibilityRole="button"
              accessibilityState={{ busy: syncing }}
            >
              <Ionicons name="cloud-upload-outline" size={18} color={colors.primaryInk} />
              <Text style={styles.primaryBtnText}>
                {syncing
                  ? 'Skickar…'
                  : workout.syncedAt
                    ? 'Skicka igen (Synkad)'
                    : 'Skicka till integrationer'}
              </Text>
            </Pressable>

            <Pressable
              style={[styles.actionBtn, styles.secondaryBtn]}
              onPress={handleShareGpx}
              accessibilityRole="button"
            >
              <Ionicons name="share-outline" size={18} color={colors.text} />
              <Text style={styles.secondaryBtnText}>Exportera GPX</Text>
            </Pressable>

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
  stravaBtn: {
    backgroundColor: '#FC4C02',
  },
  stravaBtnText: {
    color: '#FFFFFF',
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
  chipRow: {
    flexDirection: 'row',
    gap: 8,
  },
  chip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElevated,
  },
  chipText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700',
  },
  editButtons: {
    flexDirection: 'row',
    gap: 10,
  },
});
