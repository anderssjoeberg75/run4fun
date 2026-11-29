import React from 'react';
import { Pressable, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { IntegrationConfig, StravaConfig } from '../../types/workout';
import { DEFAULT_STRAVA_CONFIG } from '../../storage/workoutRepository';
import { useIntegrationStyles } from './styles';

interface StravaCardProps {
  stravaConfig: StravaConfig;
  testingId: string | null;
  showAdvanced: boolean;
  onToggleAdvanced: () => void;
  onConnectOAuth: () => void;
  onTest: () => void;
  onDisconnect: () => void;
  persistConfig: (mutator: (current: IntegrationConfig) => IntegrationConfig) => Promise<void>;
}

export function StravaCard({
  stravaConfig,
  testingId,
  showAdvanced,
  onToggleAdvanced,
  onConnectOAuth,
  onTest,
  onDisconnect,
  persistConfig,
}: StravaCardProps) {
  const { colors, styles } = useIntegrationStyles();
  const isConnected = Boolean(stravaConfig.accessToken.trim());

  return (
    <View style={[styles.card, styles.stravaCard]}>
      <View style={styles.rowBetween}>
        <View style={styles.stravaHeaderLeft}>
          <View style={styles.stravaIconCircle}>
            <Ionicons name="flame" size={20} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.stravaTitle}>Strava</Text>
              <View style={styles.partnerBadge}>
                <Text style={styles.partnerBadgeText}>PARTNER</Text>
              </View>
            </View>
            <Text style={styles.stravaSubtitle}>Synkronisera träningspass automatiskt</Text>
          </View>
        </View>

        <View
          style={[
            styles.statusBadge,
            isConnected ? styles.statusBadgeConnected : styles.statusBadgeDisconnected,
          ]}
        >
          <View
            style={[
              styles.statusDotSmall,
              { backgroundColor: isConnected ? colors.teal : colors.textDim },
            ]}
          />
          <Text
            style={[
              styles.statusBadgeText,
              { color: isConnected ? colors.teal : colors.textDim },
            ]}
          >
            {isConnected ? 'Ansluten' : 'Ej ansluten'}
          </Text>
        </View>
      </View>

      <Text style={styles.helperText}>
        Anslut ditt Strava-konto för att sömlöst skicka dina löp- och cykelpass med GPS-spår, tider och höjdmeter direkt till Strava-flödet precis som i Runkeeper.
      </Text>

      {!isConnected ? (
        <View style={styles.stravaDisconnectedBox}>
          <Pressable
            style={styles.connectStravaBtn}
            onPress={onConnectOAuth}
            accessibilityRole="button"
            accessibilityLabel="Koppla till Strava"
            disabled={testingId === 'strava_oauth'}
          >
            <Ionicons name="flame" size={20} color="#FFFFFF" />
            <Text style={styles.connectStravaBtnText}>
              {testingId === 'strava_oauth' ? 'Ansluter till Strava…' : 'Koppla till Strava'}
            </Text>
          </Pressable>

          <Pressable
            style={styles.toggleAdvancedBtn}
            onPress={() => onToggleAdvanced()}
          >
            <Ionicons
              name={showAdvanced ? 'chevron-up-outline' : 'settings-outline'}
              size={14}
              color={colors.textMuted}
            />
            <Text style={styles.toggleAdvancedText}>
              {showAdvanced
                ? 'Dölj avancerade inställningar'
                : 'Koppla med token eller egna API-nycklar'}
            </Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.stravaConnectedBox}>
          {/* Athlete Profile Card */}
          <View style={styles.athleteCard}>
            <View style={styles.athleteAvatarCircle}>
              <Text style={styles.athleteAvatarText}>
                {(stravaConfig.athleteName || 'Löpare')
                  .split(' ')
                  .map((s) => s[0])
                  .join('')
                  .toUpperCase()
                  .slice(0, 2)}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.athleteName}>
                {stravaConfig.athleteName || 'Strava-idrottare'}
              </Text>
              <Text style={styles.athleteMeta}>
                {stravaConfig.athleteId
                  ? `Idrottar-ID: ${stravaConfig.athleteId}`
                  : 'Aktiv anslutning'}
              </Text>
            </View>
            <Pressable
            style={styles.disconnectPill}
            onPress={onDisconnect}
            accessibilityRole="button"
            accessibilityLabel="Koppla från Strava"
          >
              <Text style={styles.disconnectPillText}>Koppla från</Text>
            </Pressable>
          </View>

          {/* Settings rows */}
          <View style={styles.preferenceRow}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.stravaOptionLabel}>Synkronisera automatiskt</Text>
              <Text style={styles.stravaOptionHelper}>
                Ladda upp dina pass till Strava direkt när du slutför dem
              </Text>
            </View>
            <Switch
              value={stravaConfig.autoSync}
              onValueChange={(v) =>
                persistConfig((c) => ({
                  ...c,
                  strava: { ...(c.strava ?? DEFAULT_STRAVA_CONFIG), autoSync: v },
                }))
              }
              trackColor={{ false: colors.border, true: '#FC4C02' }}
              thumbColor={stravaConfig.autoSync ? '#FFFFFF' : colors.textMuted}
            />
          </View>

          <View style={styles.connectedActionsRow}>
            <Pressable
              style={[styles.actionBtnSmall, styles.verifyBtn]}
              onPress={onTest}
            accessibilityRole="button"
              disabled={testingId === 'strava'}
            >
              <Ionicons name="checkmark-circle-outline" size={16} color="#FFFFFF" />
              <Text style={styles.verifyBtnText}>
                {testingId === 'strava' ? 'Verifierar…' : 'Testa anslutning'}
              </Text>
            </Pressable>

            <Pressable
              style={styles.toggleAdvancedBtn}
              onPress={() => onToggleAdvanced()}
            >
              <Ionicons
                name={showAdvanced ? 'chevron-up-outline' : 'construct-outline'}
                size={14}
                color={colors.textMuted}
              />
              <Text style={styles.toggleAdvancedText}>
                {showAdvanced ? 'Dölj API-inställningar' : 'API & Token'}
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      {showAdvanced && (
        <View style={styles.advancedStravaBox}>
          <Text style={styles.advancedSectionTitle}>Avancerad konfiguration</Text>

          <Text style={styles.inputLabel}>Strava Personal Access Token</Text>
          <TextInput
            style={styles.input}
            placeholder="Klistra in Access Token (activity:write)"
            accessibilityLabel="Strava Access Token"
            placeholderTextColor={colors.textDim}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            value={stravaConfig.accessToken}
            onChangeText={(text) =>
              persistConfig((c) => ({
                ...c,
                strava: {
                  ...(c.strava ?? DEFAULT_STRAVA_CONFIG),
                  accessToken: text,
                  // A pasted token's expiry is unknown; refresh happens on a 401 instead.
                  expiresAt: undefined,
                  enabled: Boolean(text.trim()),
                },
              }))
            }
          />

          <Text style={styles.inputLabel}>Client ID (valfritt för OAuth)</Text>
          <TextInput
            style={styles.input}
            placeholder="T.ex. 123456"
            accessibilityLabel="Strava Client ID"
            placeholderTextColor={colors.textDim}
            autoCapitalize="none"
            autoCorrect={false}
            value={stravaConfig.clientId || ''}
            onChangeText={(text) =>
              persistConfig((c) => ({
                ...c,
                strava: { ...(c.strava ?? DEFAULT_STRAVA_CONFIG), clientId: text },
              }))
            }
          />

          <Text style={styles.inputLabel}>Client Secret (valfritt för OAuth)</Text>
          <TextInput
            style={styles.input}
            placeholder="Strava Client Secret"
            accessibilityLabel="Strava Client Secret"
            placeholderTextColor={colors.textDim}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            value={stravaConfig.clientSecret || ''}
            onChangeText={(text) =>
              persistConfig((c) => ({
                ...c,
                strava: { ...(c.strava ?? DEFAULT_STRAVA_CONFIG), clientSecret: text },
              }))
            }
          />

          <Text style={styles.stravaHint}>
            💡 Skapa gratis en API-applikation på{' '}
            <Text style={{ color: '#FC4C02', fontWeight: 'bold' }}>strava.com/settings/api</Text>{' '}
            med Authorization Callback Domain{' '}
            <Text style={{ color: colors.text, fontWeight: 'bold' }}>localhost</Text>.
          </Text>

          {!isConnected && Boolean(stravaConfig.accessToken.trim()) && (
            <Pressable
              style={[
                styles.actionBtnSmall,
                styles.stravaActionBtn,
                { alignSelf: 'flex-start', marginTop: 8 },
              ]}
              onPress={onTest}
            accessibilityRole="button"
              disabled={testingId === 'strava'}
            >
              <Ionicons name="key-outline" size={16} color="#FFFFFF" />
              <Text style={styles.stravaActionBtnText}>
                {testingId === 'strava' ? 'Ansluter…' : 'Anslut med angiven Token'}
              </Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}
