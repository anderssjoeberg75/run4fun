import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import * as AuthSession from 'expo-auth-session';
import {
  IntegrationConfig,
  IntegrationDeliveryLog,
  WebhookEndpoint,
} from '../types/workout';
import { colors } from '../theme';
import {
  clearIntegrationLogs,
  DEFAULT_INTEGRATION_CONFIG,
  DEFAULT_STRAVA_CONFIG,
  loadIntegrationConfig,
  loadIntegrationLogs,
  updateIntegrationConfig,
} from '../storage/workoutRepository';
import { sendTestPing } from '../services/integrations';
import {
  exchangeStravaAuthCode,
  getStravaAuthorizeUrl,
  testStravaConnection,
} from '../services/strava';

WebBrowser.maybeCompleteAuthSession();

export function IntegrationsScreen() {
  const [config, setConfig] = useState<IntegrationConfig>(DEFAULT_INTEGRATION_CONFIG);
  const [logs, setLogs] = useState<IntegrationDeliveryLog[]>([]);
  const [newHookName, setNewHookName] = useState('');
  const [newHookUrl, setNewHookUrl] = useState('');
  const [newHookSecret, setNewHookSecret] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [showAdvancedStrava, setShowAdvancedStrava] = useState(false);

  const refresh = async () => {
    const [loadedConfig, loadedLogs] = await Promise.all([
      loadIntegrationConfig(),
      loadIntegrationLogs(),
    ]);
    setConfig(loadedConfig);
    setLogs(loadedLogs);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [loadedConfig, loadedLogs] = await Promise.all([
        loadIntegrationConfig(),
        loadIntegrationLogs(),
      ]);
      if (!cancelled) {
        setConfig(loadedConfig);
        setLogs(loadedLogs);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Applies a field-level change to local state and to the latest stored config,
   * so it never overwrites changes made elsewhere (e.g. a Strava token refresh).
   */
  const persistConfig = async (mutator: (current: IntegrationConfig) => IntegrationConfig) => {
    setConfig((prev) => mutator(prev));
    await updateIntegrationConfig(mutator);
  };

  const handleAddWebhook = async () => {
    if (!newHookUrl.trim().startsWith('http')) {
      Alert.alert('Ogiltig URL', 'Ange en giltig http:// eller https:// URL för din webhook.');
      return;
    }

    const hook: WebhookEndpoint = {
      id: `wh_${Date.now()}`,
      name: newHookName.trim() || 'Externt system',
      url: newHookUrl.trim(),
      secret: newHookSecret.trim() || undefined,
      enabled: true,
      events: ['workout.completed', 'workout.deleted'],
    };

    await persistConfig((c) => ({
      ...c,
      webhooks: [...c.webhooks, hook],
    }));
    setNewHookName('');
    setNewHookUrl('');
    setNewHookSecret('');
  };

  const handleToggleWebhook = async (id: string, enabled: boolean) => {
    await persistConfig((c) => ({
      ...c,
      webhooks: c.webhooks.map((w) => (w.id === id ? { ...w, enabled } : w)),
    }));
  };

  const handleRemoveWebhook = async (id: string) => {
    await persistConfig((c) => ({
      ...c,
      webhooks: c.webhooks.filter((w) => w.id !== id),
    }));
  };

  const handleTestWebhook = async (wh: WebhookEndpoint) => {
    setTestingId(wh.id);
    try {
      const log = await sendTestPing(wh.name, wh.url, wh.secret, 'webhook');
      await refresh();
      Alert.alert(log.success ? 'Webhook svarade!' : 'Webhook misslyckades', log.message);
    } finally {
      setTestingId(null);
    }
  };

  const handleTestRestApi = async () => {
    if (!config.restApiBaseUrl.trim().startsWith('http')) {
      Alert.alert('Ange URL', 'Fyll i en giltig REST API Base URL först.');
      return;
    }
    setTestingId('rest');
    try {
      const targetUrl = `${config.restApiBaseUrl.trim().replace(/\/+$/, '')}/workouts`;
      const log = await sendTestPing('REST API', targetUrl, config.restApiKey, 'rest');
      await refresh();
      Alert.alert(log.success ? 'REST API svarade!' : 'REST API misslyckades', log.message);
    } finally {
      setTestingId(null);
    }
  };

  const handleConnectWithStravaOAuth = async () => {
    const stravaConfig = config.strava || DEFAULT_STRAVA_CONFIG;
    setTestingId('strava_oauth');
    try {
      const redirectUri = AuthSession.makeRedirectUri({ scheme: 'run4fun' });
      const clientId = stravaConfig.clientId?.trim() || '';

      if (!clientId) {
        // If no custom Client ID is configured yet, open prompt to paste token or expand settings
        setShowAdvancedStrava(true);
        Alert.alert(
          'Anslut till Strava',
          'För att koppla ihop Run4fun med Strava, klistra in din Strava-token nedan eller ange din Strava Client ID & Secret.'
        );
        return;
      }

      const clientSecret = stravaConfig.clientSecret?.trim() || '';
      if (!clientSecret) {
        setShowAdvancedStrava(true);
        Alert.alert('Client Secret saknas', 'Ange din Strava Client Secret för att slutföra OAuth-anslutningen.');
        return;
      }

      const authUrl = getStravaAuthorizeUrl(clientId, redirectUri);
      const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri);

      if (result.type !== 'success' || !result.url) {
        if (result.type !== 'cancel' && result.type !== 'dismiss') {
          Alert.alert('Strava-anslutning misslyckades', 'Inloggningen hos Strava slutfördes inte. Försök igen.');
        }
        return;
      }

      const parsed = new URL(result.url);
      const code = parsed.searchParams.get('code');
      if (!code) {
        const stravaError = parsed.searchParams.get('error');
        Alert.alert(
          'Strava-anslutning nekades',
          stravaError === 'access_denied'
            ? 'Du nekade Run4fun åtkomst till Strava.'
            : 'Strava returnerade ingen auktoriseringskod.'
        );
        return;
      }

      const exchangeRes = await exchangeStravaAuthCode(code, clientId, clientSecret);
      if (!exchangeRes.success || !exchangeRes.accessToken) {
        Alert.alert('Strava-fel', exchangeRes.message);
        return;
      }

      const accessToken = exchangeRes.accessToken;
      const athleteName = exchangeRes.athlete
        ? `${exchangeRes.athlete.firstname || ''} ${exchangeRes.athlete.lastname || ''}`.trim()
        : undefined;
      await persistConfig((c) => ({
        ...c,
        strava: {
          ...(c.strava ?? DEFAULT_STRAVA_CONFIG),
          enabled: true,
          autoSync: true,
          accessToken,
          refreshToken: exchangeRes.refreshToken,
          expiresAt: exchangeRes.expiresAt,
          athleteName,
          athleteId: exchangeRes.athlete?.id,
        },
      }));
      await refresh();
      Alert.alert('Strava ansluten! 🎉', `Välkommen, ${athleteName || 'löpare'}!`);
    } catch (err: unknown) {
      console.warn('Strava OAuth session error:', err);
      Alert.alert(
        'Strava-anslutning misslyckades',
        err instanceof Error ? err.message : 'Okänt fel vid anslutning till Strava.'
      );
    } finally {
      setTestingId(null);
    }
  };

  const handleTestStrava = async () => {
    const stravaConfig = config.strava || DEFAULT_STRAVA_CONFIG;
    if (!stravaConfig.accessToken.trim()) {
      Alert.alert('Ange token', 'Klistra in din Strava Access Token först.');
      return;
    }
    setTestingId('strava');
    try {
      const res = await testStravaConnection(stravaConfig.accessToken);
      const athlete = res.success ? res.athlete : undefined;
      if (athlete) {
        const athleteName = `${athlete.firstname || ''} ${athlete.lastname || ''}`.trim() || `ID: ${athlete.id}`;
        await persistConfig((c) => ({
          ...c,
          strava: {
            ...(c.strava ?? DEFAULT_STRAVA_CONFIG),
            enabled: true,
            athleteName,
            athleteId: athlete.id,
          },
        }));
      }
      await refresh();
      Alert.alert(res.success ? 'Strava ansluten! 🎉' : 'Strava-fel', res.message);
    } finally {
      setTestingId(null);
    }
  };

  const handleDisconnectStrava = async () => {
    await persistConfig((c) => ({
      ...c,
      strava: {
        ...DEFAULT_STRAVA_CONFIG,
      },
    }));
    await refresh();
    Alert.alert('Frånkopplad', 'Strava-anslutningen har tagits bort.');
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Integrationer</Text>
      <Text style={styles.subtitle}>
        Koppla Run4fun mot Strava, dina egna system via REST API och webhooks
      </Text>

      {/* Strava section */}
      {(() => {
        const stravaConfig = config.strava || DEFAULT_STRAVA_CONFIG;
        const isConnected = Boolean(stravaConfig.accessToken.trim());

        return (
          <View style={[styles.card, styles.stravaCard]}>
            <View style={styles.rowBetween}>
              <View style={styles.stravaHeaderLeft}>
                <View style={styles.stravaIconCircle}>
                  <Ionicons name="flame" size={20} color="#FFFFFF" />
                </View>
                <View>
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
                  onPress={handleConnectWithStravaOAuth}
                  disabled={testingId === 'strava_oauth'}
                >
                  <Ionicons name="flame" size={20} color="#FFFFFF" />
                  <Text style={styles.connectStravaBtnText}>
                    {testingId === 'strava_oauth' ? 'Ansluter till Strava…' : 'Koppla till Strava'}
                  </Text>
                </Pressable>

                <Pressable
                  style={styles.toggleAdvancedBtn}
                  onPress={() => setShowAdvancedStrava((prev) => !prev)}
                >
                  <Ionicons
                    name={showAdvancedStrava ? 'chevron-up-outline' : 'settings-outline'}
                    size={14}
                    color={colors.textMuted}
                  />
                  <Text style={styles.toggleAdvancedText}>
                    {showAdvancedStrava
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
                  <Pressable style={styles.disconnectPill} onPress={handleDisconnectStrava}>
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
                    onPress={handleTestStrava}
                    disabled={testingId === 'strava'}
                  >
                    <Ionicons name="checkmark-circle-outline" size={16} color="#FFFFFF" />
                    <Text style={styles.verifyBtnText}>
                      {testingId === 'strava' ? 'Verifierar…' : 'Testa anslutning'}
                    </Text>
                  </Pressable>

                  <Pressable
                    style={styles.toggleAdvancedBtn}
                    onPress={() => setShowAdvancedStrava((prev) => !prev)}
                  >
                    <Ionicons
                      name={showAdvancedStrava ? 'chevron-up-outline' : 'construct-outline'}
                      size={14}
                      color={colors.textMuted}
                    />
                    <Text style={styles.toggleAdvancedText}>
                      {showAdvancedStrava ? 'Dölj API-inställningar' : 'API & Token'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}

            {showAdvancedStrava && (
              <View style={styles.advancedStravaBox}>
                <Text style={styles.advancedSectionTitle}>Avancerad konfiguration</Text>

                <Text style={styles.inputLabel}>Strava Personal Access Token</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Klistra in Access Token (activity:write)"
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
                    onPress={handleTestStrava}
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
      })()}

      {/* Auto-sync toggle */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.sectionTitle}>Automatisk synk</Text>
            <Text style={styles.helperText}>
              Skicka event automatiskt när ett träningspass avslutas
            </Text>
          </View>
          <Switch
            value={config.autoSyncOnComplete}
            onValueChange={(v) => persistConfig((c) => ({ ...c, autoSyncOnComplete: v }))}
            trackColor={{ false: colors.border, true: colors.primaryDark }}
            thumbColor={config.autoSyncOnComplete ? colors.primary : colors.textMuted}
          />
        </View>
      </View>

      {/* REST API section */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>REST API (POST /workouts)</Text>
        <Text style={styles.helperText}>
          Skickar varje slutfört pass som JSON till din egen server med valfri Bearer-token.
        </Text>

        <TextInput
          style={styles.input}
          placeholder="https://api.dittsystem.se/v1"
          placeholderTextColor={colors.textDim}
          autoCapitalize="none"
          autoCorrect={false}
          value={config.restApiBaseUrl}
          onChangeText={(text) => persistConfig((c) => ({ ...c, restApiBaseUrl: text }))}
        />

        <TextInput
          style={styles.input}
          placeholder="API-nyckel / Bearer token (valfri)"
          placeholderTextColor={colors.textDim}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          value={config.restApiKey}
          onChangeText={(text) => persistConfig((c) => ({ ...c, restApiKey: text }))}
        />

        <Pressable
          style={styles.secondaryBtn}
          onPress={handleTestRestApi}
          disabled={testingId === 'rest'}
        >
          <Ionicons name="pulse-outline" size={16} color={colors.accent} />
          <Text style={styles.secondaryBtnText}>
            {testingId === 'rest' ? 'Skickar ping…' : 'Testa REST API (ping)'}
          </Text>
        </Pressable>
      </View>

      {/* Webhooks section */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Webhooks</Text>
        <Text style={styles.helperText}>
          Prenumererar på workout.completed & workout.deleted med headers X-Run4fun-Event och X-Run4fun-Signature (HMAC-SHA256 av body med din hemlighet).
        </Text>

        {config.webhooks.map((wh) => (
          <View key={wh.id} style={styles.hookItem}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.hookName}>{wh.name}</Text>
                <Text style={styles.hookUrl} numberOfLines={1}>
                  {wh.url}
                </Text>
              </View>
              <Switch
                value={wh.enabled}
                onValueChange={(v) => handleToggleWebhook(wh.id, v)}
                trackColor={{ false: colors.border, true: colors.primaryDark }}
                thumbColor={wh.enabled ? colors.primary : colors.textMuted}
              />
            </View>
            <View style={styles.hookActions}>
              <Pressable
                style={styles.smallBtn}
                onPress={() => handleTestWebhook(wh)}
                disabled={testingId === wh.id}
              >
                <Text style={styles.smallBtnText}>
                  {testingId === wh.id ? 'Testar…' : 'Skicka test-ping'}
                </Text>
              </Pressable>
              <Pressable
                style={[styles.smallBtn, styles.smallDangerBtn]}
                onPress={() => handleRemoveWebhook(wh.id)}
              >
                <Text style={styles.smallDangerText}>Ta bort</Text>
              </Pressable>
            </View>
          </View>
        ))}

        <View style={styles.addHookBox}>
          <Text style={styles.subLabel}>Lägg till ny webhook</Text>
          <TextInput
            style={styles.input}
            placeholder="Namn (t.ex. Mitt CRM / Home Assistant)"
            placeholderTextColor={colors.textDim}
            value={newHookName}
            onChangeText={setNewHookName}
          />
          <TextInput
            style={styles.input}
            placeholder="https://ditt-system.se/webhooks/run4fun"
            placeholderTextColor={colors.textDim}
            autoCapitalize="none"
            autoCorrect={false}
            value={newHookUrl}
            onChangeText={setNewHookUrl}
          />
          <TextInput
            style={styles.input}
            placeholder="Webhook Secret (valfri)"
            placeholderTextColor={colors.textDim}
            autoCapitalize="none"
            autoCorrect={false}
            value={newHookSecret}
            onChangeText={setNewHookSecret}
          />
          <Pressable style={styles.primaryBtn} onPress={handleAddWebhook}>
            <Ionicons name="add-circle-outline" size={18} color={colors.bg} />
            <Text style={styles.primaryBtnText}>Lägg till webhook</Text>
          </Pressable>
        </View>
      </View>

      {/* Delivery logs */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>Leveranslogg ({logs.length})</Text>
          {logs.length > 0 && (
            <Pressable
              onPress={async () => {
                await clearIntegrationLogs();
                setLogs([]);
              }}
            >
              <Text style={styles.clearLink}>Rensa</Text>
            </Pressable>
          )}
        </View>

        {logs.length === 0 ? (
          <Text style={styles.helperText}>Inga utskick loggade ännu.</Text>
        ) : (
          logs.slice(0, 12).map((log) => (
            <View key={log.id} style={styles.logRow}>
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: log.success ? colors.primary : colors.danger },
                ]}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.logTitle}>
                  {log.targetName} • {log.event}
                </Text>
                <Text style={styles.logSub} numberOfLines={1}>
                  {log.message}
                </Text>
              </View>
              <Text style={styles.logTime}>
                {new Date(log.timestamp).toLocaleTimeString('sv-SE', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </Text>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 18,
    gap: 14,
    paddingBottom: 36,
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
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  subLabel: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  helperText: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: colors.text,
    fontSize: 14,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: 12,
  },
  primaryBtnText: {
    color: colors.bg,
    fontWeight: '800',
    fontSize: 14,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 11,
    borderRadius: 12,
  },
  secondaryBtnText: {
    color: colors.accent,
    fontWeight: '700',
    fontSize: 13,
  },
  hookItem: {
    backgroundColor: colors.bg,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  hookName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  hookUrl: {
    color: colors.textMuted,
    fontSize: 12,
  },
  hookActions: {
    flexDirection: 'row',
    gap: 8,
  },
  smallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: colors.surfaceElevated,
  },
  smallBtnText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '600',
  },
  smallDangerBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
  },
  smallDangerText: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: '600',
  },
  addHookBox: {
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  clearLink: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  logTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  logSub: {
    color: colors.textMuted,
    fontSize: 11,
  },
  logTime: {
    color: colors.textDim,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  stravaCard: {
    borderLeftWidth: 4,
    borderLeftColor: '#FC4C02',
  },
  stravaHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  stravaIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FC4C02',
    justifyContent: 'center',
    alignItems: 'center',
  },
  stravaTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  partnerBadge: {
    backgroundColor: 'rgba(252, 76, 2, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(252, 76, 2, 0.4)',
  },
  partnerBadgeText: {
    color: '#FC4C02',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  stravaSubtitle: {
    color: colors.textMuted,
    fontSize: 12,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusBadgeConnected: {
    backgroundColor: 'rgba(45, 212, 191, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(45, 212, 191, 0.3)',
  },
  statusBadgeDisconnected: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  statusDotSmall: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  stravaDisconnectedBox: {
    marginTop: 14,
    gap: 10,
    alignItems: 'center',
  },
  connectStravaBtn: {
    backgroundColor: '#FC4C02',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    width: '100%',
    paddingVertical: 14,
    borderRadius: 12,
    shadowColor: '#FC4C02',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  connectStravaBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  toggleAdvancedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  toggleAdvancedText: {
    color: colors.textMuted,
    fontSize: 12,
    textDecorationLine: 'underline',
  },
  stravaConnectedBox: {
    marginTop: 14,
    gap: 12,
  },
  athleteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    borderRadius: 12,
  },
  athleteAvatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FC4C02',
    alignItems: 'center',
    justifyContent: 'center',
  },
  athleteAvatarText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 16,
  },
  athleteName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  athleteMeta: {
    color: colors.textMuted,
    fontSize: 12,
  },
  disconnectPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
  },
  disconnectPillText: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: '600',
  },
  preferenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  stravaOptionLabel: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  stravaOptionHelper: {
    color: colors.textMuted,
    fontSize: 12,
  },
  connectedActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  verifyBtn: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  verifyBtnText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  advancedStravaBox: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 8,
  },
  advancedSectionTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 4,
  },
  inputLabel: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },
  stravaHint: {
    color: colors.textDim,
    fontSize: 12,
    lineHeight: 18,
  },
  actionBtnSmall: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  stravaActionBtn: {
    backgroundColor: '#FC4C02',
  },
  stravaActionBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
});
