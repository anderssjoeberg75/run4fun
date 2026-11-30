import React, { useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ACTIVITY_META } from '../types/workout';
import { Palette } from '../theme';
import { useTheme } from '../context/SettingsContext';
import { getStepProgress, PlannedSession } from '../services/roburforma';
import { sessionsForToday } from '../utils/plannedToday';
import { PlannedSessionsState } from '../hooks/usePlannedSessions';
import { formatDuration } from '../utils/geo';

function dayLabel(date: string): string {
  const today = new Date();
  const key = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (date === key(today)) return 'Idag';
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  if (date === key(tomorrow)) return 'Imorgon';
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('sv-SE', { weekday: 'short', day: 'numeric', month: 'short' });
}

interface PanelProps {
  state: PlannedSessionsState;
  selectedId: string | null;
  onSelect: (session: PlannedSession | null) => void;
}

/** Upcoming RoburformaAI sessions on the Track tab; tap one to run it. */
export function PlannedSessionsPanel({ state, selectedId, onSelect }: PanelProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (!state.connected) return null;
  const today = sessionsForToday(state.sessions);

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Ionicons name="calendar-outline" size={16} color={colors.primary} />
          <Text style={styles.headerTitle}>Dagens pass · RoburformaAI</Text>
        </View>
        <Pressable
          onPress={state.refresh}
          disabled={state.loading}
          accessibilityRole="button"
          accessibilityLabel="Uppdatera planerade pass"
          hitSlop={10}
        >
          {state.loading ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Ionicons name="refresh" size={18} color={colors.textMuted} />
          )}
        </Pressable>
      </View>

      {state.error && <Text style={styles.error}>{state.error}</Text>}
      {!state.error && !state.loading && today.length === 0 && (
        <Text style={styles.empty}>Inget löppass planerat i dag.</Text>
      )}

      {today.map((s) => {
        const meta = ACTIVITY_META[s.activityType];
        const selected = s.id === selectedId;
        return (
          <Pressable
            key={s.id}
            onPress={() => onSelect(selected ? null : s)}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`${dayLabel(s.date)}: ${s.title}, ${s.durationMinutes} minuter`}
            style={[styles.session, selected && { borderColor: meta.color, backgroundColor: `${meta.color}1F` }]}
          >
            <View style={[styles.dot, { backgroundColor: meta.color }]} />
            <View style={{ flex: 1 }}>
              <Text style={styles.sessionTitle} numberOfLines={1}>
                {s.title}
              </Text>
              <Text style={styles.sessionMeta} numberOfLines={1}>
                {dayLabel(s.date)}
                {s.startTime ? ` ${s.startTime}` : ''} · {meta.label} · {s.durationMinutes} min
                {s.intensity ? ` · ${s.intensity}` : ''}
              </Text>
            </View>
            <Ionicons
              name={selected ? 'checkmark-circle' : 'chevron-forward'}
              size={20}
              color={selected ? meta.color : colors.textDim}
            />
          </Pressable>
        );
      })}

      {selectedId &&
        (() => {
          const s = state.sessions.find((x) => x.id === selectedId);
          if (!s) return null;
          return (
            <View style={styles.preview}>
              {s.purpose ? <Text style={styles.purpose}>{s.purpose}</Text> : null}
              {s.steps.map((step, i) => (
                <Text key={`${s.id}-${i}`} style={styles.previewStep}>
                  {formatDuration(step.durationSeconds)} · {step.title}
                </Text>
              ))}
            </View>
          );
        })()}
    </View>
  );
}

interface GuideProps {
  session: PlannedSession;
  elapsedSeconds: number;
}

/** Shows the current step of a running planned session with a countdown. */
export function PlannedSessionGuide({ session, elapsedSeconds }: GuideProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const progress = getStepProgress(session.steps, elapsedSeconds);
  const step = session.steps[progress.index];
  const next = progress.done ? undefined : session.steps[progress.index + 1];
  const isWork = step?.kind === 'work';

  return (
    <View
      style={[styles.card, { borderColor: isWork ? colors.warning : colors.primary }]}
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={
        progress.done
          ? `${session.title} klart`
          : `${step?.title}, ${formatDuration(progress.remainingSeconds)} kvar`
      }
    >
      <Text style={styles.guideLabel}>
        {session.title.toUpperCase()} · STEG {Math.min(progress.index + 1, session.steps.length)}/
        {session.steps.length}
      </Text>
      {progress.done ? (
        <Text style={styles.guideStep}>Passet är klart – bra jobbat! 🎉</Text>
      ) : (
        <>
          <View style={styles.headerRow}>
            <Text style={[styles.guideStep, { flex: 1 }]} numberOfLines={2}>
              {step?.title}
            </Text>
            <Text style={[styles.guideCountdown, { color: isWork ? colors.warning : colors.primary }]}>
              {formatDuration(progress.remainingSeconds)}
            </Text>
          </View>
          {step?.cue ? <Text style={styles.purpose}>{step.cue}</Text> : null}
          {next && (
            <Text style={styles.sessionMeta}>
              Nästa: {next.title} ({formatDuration(next.durationSeconds)})
            </Text>
          )}
        </>
      )}
    </View>
  );
}

const createStyles = (colors: Palette) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 8,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    headerTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
    },
    error: {
      color: colors.warning,
      fontSize: 12,
    },
    empty: {
      color: colors.textMuted,
      fontSize: 12,
    },
    session: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      minHeight: 44,
    },
    dot: {
      width: 10,
      height: 10,
      borderRadius: 5,
    },
    sessionTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
    },
    sessionMeta: {
      color: colors.textMuted,
      fontSize: 12,
    },
    preview: {
      gap: 3,
      paddingTop: 4,
    },
    purpose: {
      color: colors.textMuted,
      fontSize: 12,
      fontStyle: 'italic',
    },
    previewStep: {
      color: colors.text,
      fontSize: 12,
      fontVariant: ['tabular-nums'],
    },
    guideLabel: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 1,
    },
    guideStep: {
      color: colors.text,
      fontSize: 18,
      fontWeight: '800',
    },
    guideCountdown: {
      fontSize: 28,
      fontWeight: '900',
      fontVariant: ['tabular-nums'],
    },
  });
