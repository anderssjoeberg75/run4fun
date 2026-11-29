import React from 'react';
import { Switch, Text, View } from 'react-native';
import { IntegrationConfig } from '../../types/workout';
import { useIntegrationStyles } from './styles';

interface AutoSyncCardProps {
  config: IntegrationConfig;
  persistConfig: (mutator: (current: IntegrationConfig) => IntegrationConfig) => Promise<void>;
}

export function AutoSyncCard({ config, persistConfig }: AutoSyncCardProps) {
  const { colors, styles } = useIntegrationStyles();
  return (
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
  );
}
