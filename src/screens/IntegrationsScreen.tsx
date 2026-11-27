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
import {
  IntegrationConfig,
  IntegrationDeliveryLog,
  WebhookEndpoint,
} from '../types/workout';
import { colors } from '../theme';
import {
  clearIntegrationLogs,
  DEFAULT_INTEGRATION_CONFIG,
  loadIntegrationConfig,
  loadIntegrationLogs,
  saveIntegrationConfig,
} from '../storage/workoutRepository';
import { sendTestPing } from '../services/integrations';

export function IntegrationsScreen() {
  const [config, setConfig] = useState<IntegrationConfig>(DEFAULT_INTEGRATION_CONFIG);
  const [logs, setLogs] = useState<IntegrationDeliveryLog[]>([]);
  const [newHookName, setNewHookName] = useState('');
  const [newHookUrl, setNewHookUrl] = useState('');
  const [newHookSecret, setNewHookSecret] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);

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

  const persistConfig = async (next: IntegrationConfig) => {
    setConfig(next);
    await saveIntegrationConfig(next);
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

    await persistConfig({
      ...config,
      webhooks: [...config.webhooks, hook],
    });
    setNewHookName('');
    setNewHookUrl('');
    setNewHookSecret('');
  };

  const handleToggleWebhook = async (id: string, enabled: boolean) => {
    await persistConfig({
      ...config,
      webhooks: config.webhooks.map((w) => (w.id === id ? { ...w, enabled } : w)),
    });
  };

  const handleRemoveWebhook = async (id: string) => {
    await persistConfig({
      ...config,
      webhooks: config.webhooks.filter((w) => w.id !== id),
    });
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

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Integrationer</Text>
      <Text style={styles.subtitle}>
        Koppla Run4fun mot dina andra system via REST API och webhooks
      </Text>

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
            onValueChange={(v) => persistConfig({ ...config, autoSyncOnComplete: v })}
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
          onChangeText={(text) => persistConfig({ ...config, restApiBaseUrl: text })}
        />

        <TextInput
          style={styles.input}
          placeholder="API-nyckel / Bearer token (valfri)"
          placeholderTextColor={colors.textDim}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          value={config.restApiKey}
          onChangeText={(text) => persistConfig({ ...config, restApiKey: text })}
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
          Prenumererar på workout.completed & workout.deleted med headers X-Run4fun-Event och X-Run4fun-Secret.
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
});
