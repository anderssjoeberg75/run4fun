import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { ACTIVITY_META, ActivityType, Workout } from '../types/workout';
import { colors } from '../theme';
import { computeSummaryStats } from '../utils/stats';
import { formatDuration, formatPace } from '../utils/geo';
import { WeeklyBarChart } from '../components/WeeklyBarChart';

interface StatsScreenProps {
  workouts: Workout[];
}

export function StatsScreen({ workouts }: StatsScreenProps) {
  const stats = useMemo(() => computeSummaryStats(workouts), [workouts]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Statistik</Text>
      <Text style={styles.subtitle}>Översikt över all din träning</Text>

      <View style={styles.heroCard}>
        <Text style={styles.heroLabel}>TOTAL DISTANS</Text>
        <Text style={styles.heroValue}>{stats.totalDistanceKm.toFixed(2)} km</Text>
        <Text style={styles.heroSub}>
          {stats.totalWorkouts} pass • {formatDuration(stats.totalDurationSeconds)} • {stats.totalCalories} kcal
        </Text>
      </View>

      <WeeklyBarChart buckets={stats.last7Days} />

      <View style={styles.grid}>
        <MetricCard
          label="Snittempo löpning"
          value={`${formatPace(stats.avgPaceSecondsPerKm)} /km`}
        />
        <MetricCard
          label="Längsta löppass"
          value={`${stats.longestRunKm.toFixed(2)} km`}
        />
        <MetricCard
          label="Snabbaste löptempo"
          value={`${formatPace(stats.fastestPaceSecondsPerKm)} /km`}
        />
        <MetricCard
          label="Antal pass"
          value={`${stats.totalWorkouts} st`}
        />
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Fördelning per aktivitet</Text>
        {(['run', 'trail', 'walk', 'cycle'] as ActivityType[]).map((type) => {
          const meta = ACTIVITY_META[type];
          const item = stats.byActivity[type];
          const pct =
            stats.totalDistanceKm > 0
              ? Math.min(100, (item.distanceKm / stats.totalDistanceKm) * 100)
              : 0;

          return (
            <View key={type} style={styles.barRow}>
              <View style={styles.barHeader}>
                <Text style={styles.barLabel}>
                  {meta.label} ({item.count})
                </Text>
                <Text style={styles.barValue}>{item.distanceKm.toFixed(1)} km</Text>
              </View>
              <View style={styles.barTrack}>
                <View
                  style={[
                    styles.barFill,
                    { width: `${pct}%`, backgroundColor: meta.color },
                  ]}
                />
              </View>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metricCard}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 18,
    gap: 14,
    paddingBottom: 32,
  },
  title: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '900',
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 13,
    marginTop: -8,
  },
  heroCard: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    gap: 4,
  },
  heroLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  heroValue: {
    color: colors.primary,
    fontSize: 38,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  heroSub: {
    color: colors.textMuted,
    fontSize: 13,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metricCard: {
    width: '48%',
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  metricLabel: {
    color: colors.textMuted,
    fontSize: 12,
    marginBottom: 4,
  },
  metricValue: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 12,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  barRow: {
    gap: 6,
  },
  barHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  barLabel: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  barValue: {
    color: colors.textMuted,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  barTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.bg,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
  },
});
