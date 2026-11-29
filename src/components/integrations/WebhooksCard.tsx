import React, { useState } from 'react';
import { Alert, Pressable, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { WebhookEndpoint } from '../../types/workout';
import { useIntegrationStyles } from './styles';

interface WebhooksCardProps {
  webhooks: WebhookEndpoint[];
  testingId: string | null;
  onAdd: (hook: WebhookEndpoint) => Promise<void>;
  onToggle: (id: string, enabled: boolean) => void;
  onTest: (hook: WebhookEndpoint) => void;
  onRemove: (id: string) => void;
}

export function WebhooksCard({ webhooks, testingId, onAdd, onToggle, onTest, onRemove }: WebhooksCardProps) {
  const { colors, styles } = useIntegrationStyles();
  const [newHookName, setNewHookName] = useState('');
  const [newHookUrl, setNewHookUrl] = useState('');
  const [newHookSecret, setNewHookSecret] = useState('');

  const handleAdd = async () => {
    if (!/^https?:\/\//.test(newHookUrl.trim())) {
      Alert.alert('Ogiltig URL', 'Ange en giltig http:// eller https:// URL för din webhook.');
      return;
    }
    await onAdd({
      id: `wh_${Date.now()}`,
      name: newHookName.trim() || 'Externt system',
      url: newHookUrl.trim(),
      secret: newHookSecret.trim() || undefined,
      enabled: true,
      events: ['workout.completed', 'workout.deleted'],
    });
    setNewHookName('');
    setNewHookUrl('');
    setNewHookSecret('');
  };

  return (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>Webhooks</Text>
      <Text style={styles.helperText}>
        Prenumererar på workout.completed & workout.deleted med headers X-Run4fun-Event och X-Run4fun-Signature (HMAC-SHA256 med tidsstämpel, signerad med din hemlighet). Misslyckade utskick försöks igen automatiskt.
      </Text>

      {webhooks.map((wh) => (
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
              onValueChange={(v) => onToggle(wh.id, v)}
              accessibilityLabel={`Aktivera webhook ${wh.name}`}
              trackColor={{ false: colors.border, true: colors.primaryDark }}
              thumbColor={wh.enabled ? colors.primary : colors.textMuted}
            />
          </View>
          <View style={styles.hookActions}>
            <Pressable
              style={styles.smallBtn}
              onPress={() => onTest(wh)}
                accessibilityRole="button"
                accessibilityLabel={`Skicka test-ping till ${wh.name}`}
              disabled={testingId === wh.id}
            >
              <Text style={styles.smallBtnText}>
                {testingId === wh.id ? 'Testar…' : 'Skicka test-ping'}
              </Text>
            </Pressable>
            <Pressable
              style={[styles.smallBtn, styles.smallDangerBtn]}
              onPress={() => onRemove(wh.id)}
                accessibilityRole="button"
                accessibilityLabel={`Ta bort webhook ${wh.name}`}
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
          accessibilityLabel="Webhookens namn"
          placeholderTextColor={colors.textDim}
          value={newHookName}
          onChangeText={setNewHookName}
        />
        <TextInput
          style={styles.input}
          placeholder="https://ditt-system.se/webhooks/run4fun"
          accessibilityLabel="Webhookens URL"
          placeholderTextColor={colors.textDim}
          autoCapitalize="none"
          autoCorrect={false}
          value={newHookUrl}
          onChangeText={setNewHookUrl}
        />
        <TextInput
          style={styles.input}
          placeholder="Webhook Secret (valfri)"
          accessibilityLabel="Webhookens hemlighet"
          secureTextEntry
          placeholderTextColor={colors.textDim}
          autoCapitalize="none"
          autoCorrect={false}
          value={newHookSecret}
          onChangeText={setNewHookSecret}
        />
        <Pressable style={styles.primaryBtn} onPress={handleAdd} accessibilityRole="button">
          <Ionicons name="add-circle-outline" size={18} color={colors.bg} />
          <Text style={styles.primaryBtnText}>Lägg till webhook</Text>
        </Pressable>
      </View>
    </View>
  );
}
