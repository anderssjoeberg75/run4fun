import React, { useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ACTIVITY_META, Workout } from '../types/workout';
import { colors } from '../theme';
import {
  formatDistanceKm,
  formatDuration,
  formatPace,
  workoutToGpx,
} from '../utils/geo';
import { RouteMap } from './RouteMap';

interface WorkoutDetailModalProps {
  workout: Workout | null;
  onClose: () => void;
  onDelete: (id: string) => void;
  onSyncNow: (workout: Workout) => Promise<boolean>;
  onSyncStrava?: (workout: Workout) => Promise<{ success: boolean; message: string }>;
}

export function WorkoutDetailModal({
  workout,
  onClose,
  onDelete,
  onSyncNow,
  onSyncStrava,
}: WorkoutDetailModalProps) {
  const [syncing, setSyncing] = useState(false);
  const [stravaSyncing, setStravaSyncing] = useState(false);

  if (!workout) return null;

  const meta = ACTIVITY_META[workout.activityType];
  const dateLabel = new Date(workout.startedAt).toLocaleString('sv-SE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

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
          : 'Kontrollera dina webhooks eller REST API under fliken Integrationer.'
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
            <Text style={styles.title}>{workout.title}</Text>
            <Text style={styles.date}>{dateLabel}</Text>
          </View>
          <Pressable style={styles.closeBtn} onPress={onClose}>
            <Ionicons name="close" size={22} color={colors.text} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.content}>
          <RouteMap
            route={workout.route}
            strokeColor={meta.color}
            height={230}
          />

          <View style={styles.statsGrid}>
            <StatTile label="Distans" value={`${formatDistanceKm(workout.distanceMeters)} km`} />
            <StatTile label="Tid" value={formatDuration(workout.durationSeconds)} />
            <StatTile label="Snittempo" value={`${formatPace(workout.avgPaceSecondsPerKm)} /km`} />
            <StatTile label="Hastighet" value={`${workout.avgSpeedKmh.toFixed(1)} km/h`} />
            <StatTile label="Höjdmeter" value={`+${workout.elevationGainMeters} m`} />
            <StatTile label="Kalorier" value={`${workout.caloriesEstimate} kcal`} />
          </View>

          {workout.splits.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Kilometertider (Splits)</Text>
              {workout.splits.map((split) => (
                <View key={split.kilometer} style={styles.splitRow}>
                  <Text style={styles.splitKm}>Km {split.kilometer}</Text>
                  <Text style={styles.splitPace}>
                    {formatPace(split.paceSecondsPerKm)} /km
                  </Text>
                </View>
              ))}
            </View>
          )}

          <View style={styles.actions}>
            {onSyncStrava && (
              <Pressable
                style={[styles.actionBtn, styles.stravaBtn]}
                onPress={handleStravaSync}
                disabled={stravaSyncing}
              >
                <Ionicons name="flame" size={18} color="#FFFFFF" />
                <Text style={styles.stravaBtnText}>
                  {stravaSyncing
                    ? 'Skickar till Strava…'
                    : workout.stravaSyncedAt
                      ? 'Skickat till Strava ✓'
                      : 'Ladda upp till Strava'}
                </Text>
              </Pressable>
            )}

            <Pressable
              style={[styles.actionBtn, styles.primaryBtn]}
              onPress={handleSync}
              disabled={syncing}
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

            <Pressable style={[styles.actionBtn, styles.secondaryBtn]} onPress={handleShareGpx}>
              <Ionicons name="share-outline" size={18} color={colors.text} />
              <Text style={styles.secondaryBtnText}>Exportera GPX</Text>
            </Pressable>

            <Pressable style={[styles.actionBtn, styles.dangerBtn]} onPress={handleDelete}>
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
  return (
    <View style={styles.statTile}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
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
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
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
});
