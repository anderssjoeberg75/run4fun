import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { ACTIVITY_META, ActivityType, Workout } from '../types/workout';
import { Palette } from '../theme';
import { useSettings, useTheme } from '../context/SettingsContext';
import { computeSummaryStats } from '../utils/stats';
import { formatDuration } from '../utils/geo';
import { formatPaceForUnit, METERS_PER_UNIT } from '../utils/units';
import { WeeklyBarChart } from '../components/WeeklyBarChart';

interface StatsScreenProps {
  workouts: Workout[];
}

export function StatsScreen({ workouts }: StatsScreenProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { units, weeklyGoalKm } = useSettings().settings;
  const stats = useMemo(() => computeSummaryStats(workouts), [workouts]);

  const kmToUnit = 1000 / METERS_PER_UNIT[units];
  const dist = (km: number, digits = 2) => `${(km * kmToUnit).toFixed(digits)} ${units}`;
  const pace = (secPerKm: number | null) => `${formatPaceForUnit(secPerKm, units)} /${units}`;

  const goalPct =
    weeklyGoalKm > 0 ? Math.min(100, (stats.thisWeekDistanceKm / weeklyGoalKm) * 100) : 0;
  const goalReached = weeklyGoalKm > 0 && stats.thisWeekDistanceKm >= weeklyGoalKm;
  const recordsWithTimes = stats.personalRecords.filter((r) => r.seconds !== null);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title} accessibilityRole="header">
        Statistik
      </Text>
      <Text style={styles.subtitle}>Översikt över all din träning</Text>

      <View
        style={styles.heroCard}
        accessible
        accessibilityLabel={`Total distans ${dist(stats.totalDistanceKm)}, ${stats.totalWorkouts} pass, ${formatDuration(stats.totalDurationSeconds)}, ${stats.totalCalories} kalorier`}
      >
        <Text style={styles.heroLabel}>TOTAL DISTANS</Text>
        <Text style={styles.heroValue}>{dist(stats.totalDistanceKm)}</Text>
        <Text style={styles.heroSub}>
          {stats.totalWorkouts} pass • {formatDuration(stats.totalDurationSeconds)} • {stats.totalCalories} kcal
        </Text>
      </View>

      {weeklyGoalKm > 0 && (
        <View
          style={styles.card}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`Veckomål: ${dist(stats.thisWeekDistanceKm, 1)} av ${dist(weeklyGoalKm, 1)}`}
          accessibilityValue={{ min: 0, max: 100, now: Math.round(goalPct) }}
        >
          <View style={styles.barHeader}>
            <Text style={styles.sectionTitle}>Veckomål</Text>
            <Text style={styles.barValue}>
              {dist(stats.thisWeekDistanceKm, 1)} / {dist(weeklyGoalKm, 1)}
            </Text>
          </View>
          <View style={styles.goalTrack}>
            <View
              style={[
                styles.barFill,
                { width: `${goalPct}%`, backgroundColor: goalReached ? colors.emerald : colors.primary },
              ]}
            />
          </View>
          <Text style={styles.goalText}>
            {goalReached
              ? 'Veckomålet är uppnått! 🎉'
              : `${dist(weeklyGoalKm - stats.thisWeekDistanceKm, 1)} kvar den här veckan`}
          </Text>
        </View>
      )}

      <WeeklyBarChart buckets={stats.last7Days} />

      <View style={styles.grid}>
        <MetricCard label="Snittempo löpning" value={pace(stats.avgPaceSecondsPerKm)} />
        <MetricCard label="Längsta löppass" value={dist(stats.longestRunKm)} />
        <MetricCard label="Snabbaste löptempo" value={pace(stats.fastestPaceSecondsPerKm)} />
        <MetricCard label="Antal pass" value={`${stats.totalWorkouts} st`} />
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Personbästa (löpning)</Text>
        {recordsWithTimes.length === 0 ? (
          <Text style={styles.goalText}>Spring minst 1 km för att sätta ditt första rekord.</Text>
        ) : (
          stats.personalRecords.map((pr) => (
            <View
              key={pr.label}
              style={styles.recordRow}
              accessible
              accessibilityLabel={
                pr.seconds === null
                  ? `${pr.label}: inget rekord än`
                  : `${pr.label}: ${formatDuration(pr.seconds)}`
              }
            >
              <Text style={styles.barLabel}>{pr.label}</Text>
              <View style={styles.recordRight}>
                <Text style={styles.recordTime}>
                  {pr.seconds === null ? '–' : formatDuration(pr.seconds)}
                </Text>
                {pr.date && (
                  <Text style={styles.recordDate}>
                    {new Date(pr.date).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </Text>
                )}
              </View>
            </View>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Fördelning per aktivitet</Text>
        {(['run', 'trail', 'walk', 'cycle'] as ActivityType[]).map((type) => {
          const meta = ACTIVITY_META[type] ?? ACTIVITY_META.run;
          const item = stats.byActivity[type];
          const pct =
            stats.totalDistanceKm > 0
              ? Math.min(100, (item.distanceKm / stats.totalDistanceKm) * 100)
              : 0;

          return (
            <View
              key={type}
              style={styles.barRow}
              accessible
              accessibilityLabel={`${meta.label}: ${item.count} pass, ${dist(item.distanceKm, 1)}`}
            >
              <View style={styles.barHeader}>
                <Text style={styles.barLabel}>
                  {meta.label} ({item.count})
                </Text>
                <Text style={styles.barValue}>{dist(item.distanceKm, 1)}</Text>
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
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.metricCard} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

const createStyles = (colors: Palette) =>
  StyleSheet.create({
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
  goalTrack: {
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.surfaceElevated,
    overflow: 'hidden',
  },
  goalText: {
    color: colors.textMuted,
    fontSize: 13,
  },
  recordRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  recordRight: {
    alignItems: 'flex-end',
  },
  recordTime: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  recordDate: {
    color: colors.textDim,
    fontSize: 11,
  },
});
