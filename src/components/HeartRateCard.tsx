import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { HeartRateDevice } from '../types/workout';
import { Palette } from '../theme';
import { useSettings, useTheme } from '../context/SettingsContext';
import { HeartRateState } from '../hooks/useHeartRateMonitor';
import {
  bluetoothProblem,
  heartRateSupported,
  requestBluetoothPermissions,
  scanHeartRateStraps,
} from '../services/heartRateMonitor';

const SCAN_MS = 15_000;

/** Pair, show and forget the Bluetooth chest strap. */
export function HeartRateCard({ heartRate }: { heartRate: HeartRateState }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { settings, updateSettings } = useSettings();
  const paired = settings.heartRateDevice;
  const [scanning, setScanning] = useState(false);
  const [found, setFound] = useState<HeartRateDevice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopScan = () => {
    stopRef.current?.();
    stopRef.current = null;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    setScanning(false);
  };

  useEffect(() => stopScan, []);

  const startScan = async () => {
    setError(null);
    setFound([]);
    if (!(await requestBluetoothPermissions())) {
      setError('Run4fun saknar behörighet att använda Bluetooth.');
      return;
    }
    const problem = await bluetoothProblem();
    if (problem) {
      setError(problem);
      return;
    }
    setScanning(true);
    stopRef.current = scanHeartRateStraps(
      (device) => setFound((prev) => [...prev, device]),
      (message) => {
        setError(message);
        stopScan();
      },
      // Another card started its own scan; ours has already been stopped.
      stopScan
    );
    timerRef.current = setTimeout(stopScan, SCAN_MS);
  };

  const pair = (device: HeartRateDevice) => {
    stopScan();
    setFound([]);
    updateSettings({ heartRateDevice: device });
  };

  const statusText = !paired
    ? 'Inget pulsband parat'
    : heartRate.status === 'connected'
      ? `Ansluten${heartRate.bpm !== null ? ` · ${heartRate.bpm} bpm` : ''}`
      : (heartRate.problem ?? 'Söker pulsbandet…');

  return (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>Pulsband</Text>
      {!heartRateSupported ? (
        <Text style={styles.helper}>Pulsband via Bluetooth stöds bara i mobilappen.</Text>
      ) : (
        <>
          <Text style={styles.helper}>
            Fungerar med pulsband som följer Bluetooth-standarden för puls, t.ex. Polar, Garmin och
            Wahoo. Fukta bandet och ta på det innan du söker.
          </Text>

          {paired && (
            <View style={styles.pairedRow} accessibilityLiveRegion="polite">
              <Ionicons
                name="heart"
                size={20}
                color={heartRate.status === 'connected' ? colors.danger : colors.textDim}
              />
              <View style={styles.pairedText}>
                <Text style={styles.rowLabel}>{paired.name}</Text>
                <Text style={styles.helper}>{statusText}</Text>
              </View>
              <Pressable
                onPress={() => updateSettings({ heartRateDevice: null })}
                style={styles.smallButton}
                accessibilityRole="button"
                accessibilityLabel={`Glöm ${paired.name}`}
              >
                <Text style={styles.smallButtonText}>Glöm</Text>
              </Pressable>
            </View>
          )}

          <Pressable
            style={styles.button}
            onPress={scanning ? stopScan : startScan}
            accessibilityRole="button"
            accessibilityLabel={scanning ? 'Sluta söka efter pulsband' : 'Sök efter pulsband'}
          >
            <Ionicons name={scanning ? 'stop-circle-outline' : 'bluetooth'} size={16} color={colors.accent} />
            <Text style={styles.buttonText}>
              {scanning ? 'Söker… (tryck för att sluta)' : paired ? 'Byt pulsband' : 'Sök pulsband'}
            </Text>
          </Pressable>

          {found.map((device) => (
            <Pressable
              key={device.id}
              style={styles.foundRow}
              onPress={() => pair(device)}
              accessibilityRole="button"
              accessibilityLabel={`Para ${device.name}`}
            >
              <Ionicons name="heart-outline" size={18} color={colors.danger} />
              <Text style={[styles.rowLabel, styles.pairedText]}>{device.name}</Text>
              <Text style={styles.smallButtonText}>Para</Text>
            </Pressable>
          ))}

          {scanning && found.length === 0 && (
            <Text style={styles.helper}>Letar efter pulsband i närheten…</Text>
          )}
          {error && <Text style={styles.error}>{error}</Text>}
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
    error: {
      color: colors.warning,
      fontSize: 13,
    },
    pairedRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minHeight: 44,
    },
    pairedText: {
      flex: 1,
    },
    foundRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minHeight: 44,
      paddingHorizontal: 12,
      borderRadius: 12,
      backgroundColor: colors.surfaceElevated,
    },
    smallButton: {
      paddingHorizontal: 14,
      minHeight: 44,
      justifyContent: 'center',
    },
    smallButtonText: {
      color: colors.accent,
      fontSize: 14,
      fontWeight: '700',
    },
    button: {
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
