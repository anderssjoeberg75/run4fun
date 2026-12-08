import React, { useMemo } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ACTIVITY_META, Workout } from '../types/workout';
import { Palette } from '../theme';
import { useSettings, useTheme } from '../context/SettingsContext';
import { RoutePreviewSvg } from '../components/RoutePreviewSvg';
import { formatDuration } from '../utils/geo';
import { formatDistance, formatPaceForUnit } from '../utils/units';

interface HistoryScreenProps {
  workouts: Workout[];
  onSelectWorkout: (workout: Workout) => void;
  onSeedDemo: () => Promise<void>;
}

export function HistoryScreen({
  workouts,
  onSelectWorkout,
  onSeedDemo,
}: HistoryScreenProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { units } = useSettings().settings;
  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title} accessibilityRole="header">
            Historik
          </Text>
          <Text style={styles.subtitle}>{workouts.length} sparade pass</Text>
        </View>
        <Pressable
          style={styles.demoBtn}
          onPress={onSeedDemo}
          accessibilityRole="button"
          accessibilityLabel="Ladda exempelpass"
        >
          <Ionicons name="sparkles-outline" size={16} color={colors.teal} />
          <Text style={styles.demoBtnText}>Exempelpass</Text>
        </Pressable>
      </View>

      <FlatList
        data={workouts}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="footsteps-outline" size={40} color={colors.textDim} />
            <Text style={styles.emptyTitle}>Inga pass ännu</Text>
            <Text style={styles.emptyText}>
              Starta ett pass under fliken Spåra eller ladda exempelpass för att testa historik och grafer.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const meta = ACTIVITY_META[item.activityType] ?? ACTIVITY_META.run;
          const dateStr = new Date(item.startedAt).toLocaleDateString('sv-SE', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          });

          return (
            <Pressable
              style={styles.card}
              onPress={() => onSelectWorkout(item)}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}, ${meta.label}, ${dateStr}, ${formatDistance(item.distanceMeters, units)} ${units}, ${formatDuration(item.durationSeconds)}${item.roburformaSyncedAt ? ', loggat i RoburformaAI' : ''}`}
              accessibilityHint="Öppnar passets detaljer"
            >
              <RoutePreviewSvg route={item.route} color={meta.color} size={66} />
              <View style={styles.cardBody}>
                <View style={styles.cardTop}>
                  <Text style={styles.cardTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <View style={styles.badgeRow}>
                    {item.roburformaSyncedAt && (
                      <Ionicons
                        name="cloud-done-outline"
                        size={16}
                        color={colors.teal}
                        accessibilityLabel="Loggat i RoburformaAI"
                      />
                    )}
                  </View>
                </View>
                <Text style={styles.cardDate}>
                  {meta.label} • {dateStr}
                </Text>
                <View style={styles.metricsRow}>
                  <Text style={styles.metricHighlight}>
                    {formatDistance(item.distanceMeters, units)} {units}
                  </Text>
                  <Text style={styles.metricMuted}>
                    {formatDuration(item.durationSeconds)}
                  </Text>
                  <Text style={styles.metricMuted}>
                    {formatPaceForUnit(item.avgPaceSecondsPerKm, units)} /{units}
                  </Text>
                </View>
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const createStyles = (colors: Palette) =>
  StyleSheet.create({
  root: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 18,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '900',
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 13,
  },
  demoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  demoBtnText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  listContent: {
    gap: 12,
    paddingBottom: 32,
  },
  card: {
    flexDirection: 'row',
    gap: 14,
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  cardBody: {
    flex: 1,
    gap: 4,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
    flex: 1,
  },
  cardDate: {
    color: colors.textMuted,
    fontSize: 12,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 4,
    alignItems: 'baseline',
  },
  metricHighlight: {
    color: colors.primary,
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  metricMuted: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
    gap: 8,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
});
