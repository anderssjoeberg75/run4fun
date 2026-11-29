import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, Text } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as AuthSession from 'expo-auth-session';
import {
  IntegrationConfig,
  IntegrationDeliveryLog,
  WebhookEndpoint,
} from '../types/workout';
import { useIntegrationStyles } from '../components/integrations/styles';
import { StravaCard } from '../components/integrations/StravaCard';
import { RoburformaCard } from '../components/integrations/RoburformaCard';
import { AutoSyncCard } from '../components/integrations/AutoSyncCard';
import { RestApiCard } from '../components/integrations/RestApiCard';
import { WebhooksCard } from '../components/integrations/WebhooksCard';
import { DeliveryLogCard } from '../components/integrations/DeliveryLogCard';
import {
  clearIntegrationLogs,
  DEFAULT_INTEGRATION_CONFIG,
  DEFAULT_STRAVA_CONFIG,
  loadIntegrationConfig,
  loadIntegrationLogs,
  loadPendingDeliveries,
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
  const { styles } = useIntegrationStyles();
  const [config, setConfig] = useState<IntegrationConfig>(DEFAULT_INTEGRATION_CONFIG);
  const [logs, setLogs] = useState<IntegrationDeliveryLog[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [showAdvancedStrava, setShowAdvancedStrava] = useState(false);

  const refresh = async () => {
    const [loadedConfig, loadedLogs, pending] = await Promise.all([
      loadIntegrationConfig(),
      loadIntegrationLogs(),
      loadPendingDeliveries(),
    ]);
    setConfig(loadedConfig);
    setLogs(loadedLogs);
    setPendingCount(pending.length);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [loadedConfig, loadedLogs, pending] = await Promise.all([
        loadIntegrationConfig(),
        loadIntegrationLogs(),
        loadPendingDeliveries(),
      ]);
      if (!cancelled) {
        setConfig(loadedConfig);
        setLogs(loadedLogs);
        setPendingCount(pending.length);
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

  const handleAddWebhook = async (hook: WebhookEndpoint) => {
    await persistConfig((c) => ({
      ...c,
      webhooks: [...c.webhooks, hook],
    }));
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

  const stravaConfig = config.strava || DEFAULT_STRAVA_CONFIG;

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Text style={styles.title} accessibilityRole="header">
        Integrationer
      </Text>
      <Text style={styles.subtitle}>
        Koppla Run4fun mot RoburformaAI, Strava, dina egna system via REST API och webhooks
      </Text>

      <RoburformaCard config={config} persistConfig={persistConfig} />

      <StravaCard
        stravaConfig={stravaConfig}
        testingId={testingId}
        showAdvanced={showAdvancedStrava}
        onToggleAdvanced={() => setShowAdvancedStrava((prev) => !prev)}
        onConnectOAuth={handleConnectWithStravaOAuth}
        onTest={handleTestStrava}
        onDisconnect={handleDisconnectStrava}
        persistConfig={persistConfig}
      />

      <AutoSyncCard config={config} persistConfig={persistConfig} />

      <RestApiCard
        config={config}
        testingId={testingId}
        onTest={handleTestRestApi}
        persistConfig={persistConfig}
      />

      <WebhooksCard
        webhooks={config.webhooks}
        testingId={testingId}
        onAdd={handleAddWebhook}
        onToggle={handleToggleWebhook}
        onTest={handleTestWebhook}
        onRemove={handleRemoveWebhook}
      />

      <DeliveryLogCard
        logs={logs}
        pendingCount={pendingCount}
        onClear={async () => {
          await clearIntegrationLogs();
          setLogs([]);
        }}
      />
    </ScrollView>
  );
}
