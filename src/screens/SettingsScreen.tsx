import React, { useMemo, useState } from 'react';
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
import { AppSettings, DistanceUnit, ThemePreference, Workout } from '../types/workout';
import { Palette } from '../theme';
import { useSettings, useTheme } from '../context/SettingsContext';
import { localWorkoutRepository } from '../storage/workoutRepository';
import { exportBackup, pickBackup } from '../services/backup';
import { HeartRateCard } from '../components/HeartRateCard';
import { HeartRateState } from '../hooks/useHeartRateMonitor';
import { GlassesCard } from '../components/GlassesCard';
import { GlassesState } from '../hooks/useEngoGlasses';
import { Run4funSyncState } from '../hooks/useRun4funSync';
import { run4funApiAvailable } from '../services/run4funApi';
import { RoburformaLoginCard } from '../components/RoburformaLoginCard';

interface SettingsScreenProps {
  workouts: Workout[];
  onWorkoutsImported: () => Promise<void>;
  heartRate: HeartRateState;
  glasses: GlassesState;
  sync: Run4funSyncState;
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.segmented}>
        {options.map((opt) => {
          const selected = opt.value === value;
          return (
            <Pressable
              key={opt.value}
              onPress={() => onChange(opt.value)}
              style={[styles.segment, selected && styles.segmentSelected]}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={`${label}: ${opt.label}`}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function ToggleRow({
  label,
  helper,
  value,
  onChange,
}: {
  label: string;
  helper: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.helper}>{helper}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        accessibilityLabel={label}
        trackColor={{ false: colors.border, true: colors.primaryDark }}
        thumbColor={value ? colors.primary : colors.textMuted}
      />
    </View>
  );
}

export function SettingsScreen({
  workouts,
  onWorkoutsImported,
  heartRate,
  glasses,
  sync,
}: SettingsScreenProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { settings, updateSettings } = useSettings();
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);

  const set = <K extends keyof AppSettings>(key: K) => (value: AppSettings[K]) =>
    updateSettings({ [key]: value } as Partial<AppSettings>);

  const handleExport = async () => {
    if (workouts.length === 0) {
      Alert.alert('Inget att exportera', 'Du har inga sparade pass ännu.');
      return;
    }
    setBusy('export');
    try {
      await exportBackup(workouts);
    } catch (err: unknown) {
      Alert.alert('Export misslyckades', err instanceof Error ? err.message : 'Okänt fel');
    } finally {
      setBusy(null);
    }
  };

  const handleImport = async () => {
    setBusy('import');
    try {
      const imported = await pickBackup();
      if (!imported) return;
      const added = await localWorkoutRepository.importWorkouts(imported);
      await onWorkoutsImported();
      Alert.alert(
        'Backup återställd',
        added > 0
          ? `${added} pass importerades (${imported.length - added} fanns redan).`
          : 'Alla pass i backupen fanns redan.'
      );
    } catch (err: unknown) {
      Alert.alert('Återställning misslyckades', err instanceof Error ? err.message : 'Okänt fel');
    } finally {
      setBusy(null);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title} accessibilityRole="header">
        Inställningar
      </Text>

      <RoburformaLoginCard />

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Visning</Text>
        <Segmented<DistanceUnit>
          label="Enheter"
          value={settings.units}
          options={[
            { value: 'km', label: 'Kilometer' },
            { value: 'mi', label: 'Miles' },
          ]}
          onChange={set('units')}
        />
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Under passet</Text>
        <ToggleRow
          label="Röstcoach"
          helper={`Läser upp tid, distans och tempo varje ${settings.units === 'km' ? 'kilometer' : 'mile'}`}
          value={settings.voiceCoach}
          onChange={set('voiceCoach')}
        />
        <ToggleRow
          label="Auto-paus"
          helper="Pausar automatiskt när du står still, t.ex. vid rödljus"
          value={settings.autoPause}
          onChange={set('autoPause')}
        />
        <ToggleRow
          label="Håll skärmen tänd"
          helper="Skärmen släcks inte medan ett pass pågår"
          value={settings.keepAwake}
          onChange={set('keepAwake')}
        />
        <ToggleRow
          label="Haptisk feedback"
          helper="Vibration vid start, paus och varje avklarad distansenhet"
          value={settings.haptics}
          onChange={set('haptics')}
        />
      </View>

      <HeartRateCard heartRate={heartRate} />

      <GlassesCard glasses={glasses} />

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Utseende</Text>
        <Segmented<ThemePreference>
          label="Tema"
          value={settings.theme}
          options={[
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Ljust' },
            { value: 'dark', label: 'Mörkt' },
          ]}
          onChange={set('theme')}
        />
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Backup</Text>
        <Text style={styles.helper}>
          Exportera alla pass som en JSON-fil, eller återställ från en tidigare backup. Inloggningen
          till RoburformaAI ingår aldrig.
        </Text>
        {run4funApiAvailable && (
          <Text style={styles.helper} accessibilityLiveRegion="polite">
            {sync.pending > 0
              ? `Run4fun-servern: ${sync.pending} ändring${sync.pending === 1 ? '' : 'ar'} väntar – sparas när du är inloggad på RoburformaAI och har nät.`
              : sync.lastSyncedAt
                ? `Run4fun-servern: allt sparat ${new Date(sync.lastSyncedAt).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' })}.`
                : 'Run4fun-servern: passen sparas där när du är inloggad på RoburformaAI.'}
            {sync.rejected > 0
              ? ` (${sync.rejected} pass kunde inte sparas på servern.)`
              : ''}
          </Text>
        )}
        <View style={styles.buttonRow}>
          <Pressable
            style={styles.button}
            onPress={handleExport}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityLabel="Exportera alla pass"
          >
            <Ionicons name="download-outline" size={16} color={colors.accent} />
            <Text style={styles.buttonText}>{busy === 'export' ? 'Exporterar…' : 'Exportera'}</Text>
          </Pressable>
          <Pressable
            style={styles.button}
            onPress={handleImport}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityLabel="Återställ pass från backup"
          >
            <Ionicons name="cloud-upload-outline" size={16} color={colors.accent} />
            <Text style={styles.buttonText}>{busy === 'import' ? 'Läser…' : 'Återställ'}</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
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
      fontWeight: '800',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      minHeight: 44,
    },
    rowText: {
      flex: 1,
    },
    rowLabel: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },
    helper: {
      color: colors.textDim,
      fontSize: 12,
      marginTop: 2,
    },
    segmented: {
      flexDirection: 'row',
      backgroundColor: colors.surfaceElevated,
      borderRadius: 10,
      padding: 3,
    },
    segment: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      minHeight: 36,
      justifyContent: 'center',
    },
    segmentSelected: {
      backgroundColor: colors.primary,
    },
    segmentText: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
    },
    segmentTextSelected: {
      color: colors.primaryInk,
    },
    buttonRow: {
      flexDirection: 'row',
      gap: 10,
    },
    button: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceElevated,
      minHeight: 44,
    },
    buttonText: {
      color: colors.accent,
      fontSize: 14,
      fontWeight: '700',
    },
  });
