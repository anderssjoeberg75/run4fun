import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RoburformaAccount, Workout } from '../types/workout';
import { Palette } from '../theme';
import { useSettings, useTheme } from '../context/SettingsContext';
import { NumberRow } from '../components/NumberRow';
import { loadRoburformaAccount } from '../storage/workoutRepository';
import { syncRoburformaProfile } from '../services/roburformaProfileSync';
import { effectiveHeartRateProfile } from '../utils/heartRateZones';
import { METERS_PER_UNIT } from '../utils/units';
import { calibrateStrideLength, MAX_STRIDE_LENGTH_M, MIN_STRIDE_LENGTH_M } from '../utils/stride';

const ZONE_NAMES = ['Återhämtning', 'Lugn distans', 'Aerob', 'Tröskel', 'Max'];

const MAX_SOURCE_TEXT: Record<string, string> = {
  user: 'angiven',
  measured: 'uppmätt i dina pass',
  formula: 'uppskattad från ålder',
};

export function ProfileScreen({ workouts }: { workouts: Workout[] }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { settings, updateSettings } = useSettings();
  // undefined while loading; null when not signed in to RoburformaAI
  const [account, setAccount] = useState<RoburformaAccount | null | undefined>(undefined);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [roburformaHasZones, setRoburformaHasZones] = useState(true);

  const syncZones = useCallback(
    async (acc: RoburformaAccount) => {
      setSyncing(true);
      setSyncError(null);
      const res = await syncRoburformaProfile(acc, updateSettings);
      setSyncing(false);
      if (!res.success) {
        setSyncError(res.message ?? 'Kunde inte hämta från RoburformaAI.');
        return;
      }
      setRoburformaHasZones(res.hasZones);
    },
    [updateSettings]
  );

  useEffect(() => {
    let cancelled = false;
    loadRoburformaAccount()
      .then((acc) => {
        if (cancelled) return;
        setAccount(acc);
        if (acc) syncZones(acc).catch(() => undefined);
      })
      .catch(() => {
        if (!cancelled) setAccount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [syncZones]);

  const signedIn = Boolean(account);
  const hr = effectiveHeartRateProfile(settings, signedIn);
  // Weight and age RoburformaAI has are read from there and cannot be changed here.
  const weightFromRoburforma = signedIn && settings.roburformaBody?.weightKg != null;
  const ageFromRoburforma = signedIn && settings.roburformaBody?.age != null;
  const fromRoburforma = hr?.source === 'roburforma';
  const maxHelper = !hr
    ? undefined
    : fromRoburforma
      ? hr.maxSource && hr.maxSource !== 'user'
        ? MAX_SOURCE_TEXT[hr.maxSource]
        : undefined
      : hr.maxSource === 'formula'
        ? `Uppskattad till ${hr.maxHr} från din ålder`
        : undefined;
  const calibrated = useMemo(() => calibrateStrideLength(workouts), [workouts]);
  const manualStride = settings.manualStrideLengthM;
  const strideHelper =
    manualStride !== null
      ? calibrated
        ? `Ditt eget värde används. Uppmätt: ${Math.round(calibrated.strideLengthM * 100)} cm – töm fältet för att använda det.`
        : 'Ditt eget värde används. Töm fältet för att räkna fram den från dina löppass.'
      : calibrated
        ? `Uppmätt från ${calibrated.runs} löppass (distans / steg).`
        : 'Räknas fram automatiskt efter ett löppass utomhus med GPS. 100 cm används tills dess.';
  const goalInUnit =
    Math.round((settings.weeklyGoalKm * 1000 * 10) / METERS_PER_UNIT[settings.units]) / 10;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title} accessibilityRole="header">
        Profil
      </Text>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Om dig</Text>
        <NumberRow
          label="Vikt"
          helper={
            weightFromRoburforma
              ? 'Hämtas från RoburformaAI – ändra den där'
              : 'Används för kaloriberäkning'
          }
          suffix="kg"
          value={settings.weightKg}
          min={30}
          max={250}
          editable={!weightFromRoburforma}
          onCommit={(v) => updateSettings({ weightKg: v })}
        />
        <NumberRow
          label="Ålder"
          helper={
            ageFromRoburforma
              ? 'Hämtas från RoburformaAI – ändra den där'
              : 'Uppskattar maxpuls om du inte anger den'
          }
          suffix="år"
          value={settings.age}
          min={10}
          max={100}
          editable={!ageFromRoburforma}
          onCommit={(v) => updateSettings({ age: Math.round(v) })}
          onClear={() => updateSettings({ age: null })}
        />
        <NumberRow
          label="Veckomål"
          suffix={settings.units}
          value={goalInUnit}
          min={0}
          max={1000}
          onCommit={(v) =>
            updateSettings({ weeklyGoalKm: (v * METERS_PER_UNIT[settings.units]) / 1000 })
          }
        />
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Steglängd</Text>
        <Text style={styles.helper}>
          Används på löpband, där distansen räknas som antal steg × steglängd.
        </Text>
        <NumberRow
          label="Steglängd"
          helper={strideHelper}
          suffix="cm"
          value={
            manualStride !== null
              ? Math.round(manualStride * 100)
              : calibrated
                ? Math.round(calibrated.strideLengthM * 100)
                : null
          }
          min={MIN_STRIDE_LENGTH_M * 100}
          max={MAX_STRIDE_LENGTH_M * 100}
          onCommit={(v) => updateSettings({ manualStrideLengthM: Math.round(v) / 100 })}
          onClear={() => updateSettings({ manualStrideLengthM: null })}
        />
      </View>

      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.sectionTitle}>Puls</Text>
          {signedIn && (
            <Pressable
              onPress={() => account && syncZones(account)}
              disabled={syncing}
              style={styles.syncButton}
              accessibilityRole="button"
              accessibilityLabel="Hämta vikt, ålder, puls och pulszoner från RoburformaAI igen"
            >
              {syncing ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <Ionicons name="refresh" size={18} color={colors.accent} />
              )}
            </Pressable>
          )}
        </View>

        {fromRoburforma ? (
          <Text style={styles.helper}>
            Hämtas från RoburformaAI – samma zoner som din träningsplan. Ändra dem i RoburformaAI.
          </Text>
        ) : signedIn && !roburformaHasZones ? (
          <Text style={styles.helper}>
            RoburformaAI saknar ålder och maxpuls i din profil. Fyll i dem där, eller här nedan.
          </Text>
        ) : (
          <Text style={styles.helper}>
            Logga in på RoburformaAI under Inställningar för att hämta dina pulszoner automatiskt.
          </Text>
        )}
        {syncError && <Text style={styles.error}>{syncError}</Text>}

        <NumberRow
          label="Maxpuls"
          helper={maxHelper}
          suffix="bpm"
          value={fromRoburforma ? hr.maxHr : settings.maxHeartRate}
          min={120}
          max={225}
          editable={!fromRoburforma}
          onCommit={(v) => updateSettings({ maxHeartRate: Math.round(v) })}
          onClear={() => updateSettings({ maxHeartRate: null })}
        />
        <NumberRow
          label="Vilopuls"
          helper={
            !fromRoburforma && settings.restingHeartRate === null
              ? '60 används om du inte anger den'
              : undefined
          }
          suffix="bpm"
          value={fromRoburforma ? hr.restingHr : settings.restingHeartRate}
          min={30}
          max={110}
          editable={!fromRoburforma}
          onCommit={(v) => updateSettings({ restingHeartRate: Math.round(v) })}
          onClear={() => updateSettings({ restingHeartRate: null })}
        />
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Pulszoner</Text>
        {hr ? (
          <>
            {hr.zones.map((z) => (
              <View
                key={z.zone}
                style={styles.zoneRow}
                accessible
                accessibilityLabel={`Zon ${z.zone}, ${ZONE_NAMES[z.zone - 1] ?? ''}, ${z.bpmLow} till ${z.bpmHigh} slag per minut`}
              >
                <View style={[styles.zoneBadge, { backgroundColor: zoneColor(colors, z.zone) }]}>
                  <Text style={styles.zoneBadgeText}>{z.zone}</Text>
                </View>
                <Text style={styles.zoneName}>{ZONE_NAMES[z.zone - 1] ?? `Zon ${z.zone}`}</Text>
                <Text style={styles.zoneRange}>
                  {z.bpmLow}–{z.bpmHigh} bpm
                </Text>
              </View>
            ))}
            <Text style={styles.helper}>
              {hr.model === 'lthr'
                ? 'Tröskelzoner från RoburformaAI.'
                : `Karvonen (pulsreserv) från maxpuls ${hr.maxHr} och vilopuls ${hr.restingHr}.`}
            </Text>
          </>
        ) : (
          <Text style={styles.helper}>Ange maxpuls eller ålder för att räkna ut dina pulszoner.</Text>
        )}
      </View>
    </ScrollView>
  );
}

function zoneColor(colors: Palette, zone: number): string {
  return [colors.primary, colors.emerald, colors.warning, colors.danger, colors.purple][zone - 1] ?? colors.primary;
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
    cardHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    sectionTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '800',
    },
    helper: {
      color: colors.textDim,
      fontSize: 12,
    },
    error: {
      color: colors.warning,
      fontSize: 13,
    },
    syncButton: {
      minWidth: 44,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    zoneRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 36,
    },
    zoneBadge: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    zoneBadgeText: {
      color: colors.primaryInk,
      fontSize: 13,
      fontWeight: '800',
    },
    zoneName: {
      flex: 1,
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },
    zoneRange: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
  });
