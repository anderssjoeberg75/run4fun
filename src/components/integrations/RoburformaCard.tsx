import React, { useState } from 'react';
import { Alert, Pressable, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { IntegrationConfig, RoburformaConfig } from '../../types/workout';
import { DEFAULT_ROBURFORMA_CONFIG } from '../../storage/workoutRepository';
import { normalizeRoburformaUrl, testRoburformaConnection } from '../../services/roburforma';
import { useIntegrationStyles } from './styles';

interface RoburformaCardProps {
  config: IntegrationConfig;
  persistConfig: (mutator: (current: IntegrationConfig) => IntegrationConfig) => Promise<void>;
}

/** Connects Run4fun to RoburformaAI so planned sessions show up on the Track tab. */
export function RoburformaCard({ config, persistConfig }: RoburformaCardProps) {
  const { colors, styles } = useIntegrationStyles();
  const robur = config.roburforma ?? DEFAULT_ROBURFORMA_CONFIG;
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const update = (patch: Partial<RoburformaConfig>) =>
    persistConfig((c) => ({
      ...c,
      roburforma: { ...DEFAULT_ROBURFORMA_CONFIG, ...c.roburforma, ...patch },
    }));

  const handleConnect = async () => {
    const baseUrl = normalizeRoburformaUrl(robur.baseUrl);
    if (!baseUrl) {
      Alert.alert('Ogiltig adress', 'Använd https:// (http fungerar bara mot lokalt nätverk).');
      return;
    }
    setTesting(true);
    try {
      const res = await testRoburformaConnection({ ...robur, baseUrl });
      setStatus(res.message);
      if (res.success) {
        await update({ baseUrl, enabled: true });
        Alert.alert('RoburformaAI ansluten! 🎉', `${res.message}\nDina planerade pass visas nu under Spåra.`);
      } else {
        Alert.alert('Kunde inte ansluta', res.message);
      }
    } finally {
      setTesting(false);
    }
  };

  const handleDisconnect = async () => {
    await update({ enabled: false, apiKey: '' });
    setStatus(null);
  };

  return (
    <View style={styles.card}>
      <View style={styles.rowBetween}>
        <View style={styles.stravaHeaderLeft}>
          <View style={[styles.stravaIconCircle, { backgroundColor: colors.primary }]}>
            <Ionicons name="calendar" size={18} color={colors.primaryInk} />
          </View>
          <View>
            <Text style={styles.stravaTitle}>RoburformaAI</Text>
            <Text style={styles.stravaSubtitle}>Planerade pass från din AI-coach</Text>
          </View>
        </View>
        <View
          style={[
            styles.statusBadge,
            robur.enabled ? styles.statusBadgeConnected : styles.statusBadgeDisconnected,
          ]}
        >
          <View
            style={[styles.statusDotSmall, { backgroundColor: robur.enabled ? colors.teal : colors.textDim }]}
          />
          <Text style={[styles.statusBadgeText, { color: robur.enabled ? colors.teal : colors.textDim }]}>
            {robur.enabled ? 'Ansluten' : 'Ej ansluten'}
          </Text>
        </View>
      </View>

      <Text style={styles.helperText}>
        Skapa en API-nyckel i RoburformaAI (Inställningar → API-nycklar). Välj läs + skriv om
        genomförda pass ska loggas tillbaka automatiskt.
      </Text>

      <Text style={styles.inputLabel}>Adress</Text>
      <TextInput
        style={styles.input}
        placeholder="https://app.roburformaai.app"
        accessibilityLabel="RoburformaAI-adress"
        placeholderTextColor={colors.textDim}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        value={robur.baseUrl}
        onChangeText={(text) => update({ baseUrl: text })}
      />

      <Text style={styles.inputLabel}>API-nyckel</Text>
      <TextInput
        style={styles.input}
        placeholder="hck_..."
        accessibilityLabel="RoburformaAI API-nyckel"
        placeholderTextColor={colors.textDim}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
        value={robur.apiKey}
        onChangeText={(text) => update({ apiKey: text.trim() })}
      />

      {robur.enabled && (
        <View style={styles.preferenceRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.stravaOptionLabel}>Logga pass i RoburformaAI</Text>
            <Text style={styles.stravaOptionHelper}>Skicka varje avslutat pass tillbaka till coachen</Text>
          </View>
          <Switch
            value={robur.autoLog}
            onValueChange={(v) => update({ autoLog: v })}
            accessibilityLabel="Logga pass i RoburformaAI"
            trackColor={{ false: colors.border, true: colors.primaryDark }}
            thumbColor={robur.autoLog ? colors.primary : colors.textMuted}
          />
        </View>
      )}

      {status && <Text style={styles.stravaHint}>{status}</Text>}

      <View style={styles.connectedActionsRow}>
        <Pressable
          style={[styles.primaryBtn, { flex: 1 }]}
          onPress={handleConnect}
          disabled={testing}
          accessibilityRole="button"
        >
          <Ionicons name="link-outline" size={16} color={colors.primaryInk} />
          <Text style={styles.primaryBtnText}>
            {testing ? 'Ansluter…' : robur.enabled ? 'Testa anslutning' : 'Koppla till RoburformaAI'}
          </Text>
        </Pressable>
      </View>

      {robur.enabled && (
        <Pressable style={styles.disconnectPill} onPress={handleDisconnect} accessibilityRole="button">
          <Text style={styles.disconnectPillText}>Koppla från</Text>
        </Pressable>
      )}
    </View>
  );
}
