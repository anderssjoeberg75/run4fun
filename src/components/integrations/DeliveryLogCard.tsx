import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { IntegrationDeliveryLog } from '../../types/workout';
import { useIntegrationStyles } from './styles';

interface DeliveryLogCardProps {
  logs: IntegrationDeliveryLog[];
  pendingCount: number;
  onClear: () => void;
}

export function DeliveryLogCard({ logs, pendingCount, onClear }: DeliveryLogCardProps) {
  const { colors, styles } = useIntegrationStyles();
  return (
    <View style={styles.card}>
      <View style={styles.rowBetween}>
        <Text style={styles.sectionTitle}>Leveranslogg ({logs.length})</Text>
        {logs.length > 0 && (
          <Pressable
            onPress={onClear}
            accessibilityRole="button"
            accessibilityLabel="Rensa leveransloggen"
          >
            <Text style={styles.clearLink}>Rensa</Text>
          </Pressable>
        )}
      </View>

      {pendingCount > 0 && (
        <Text style={styles.helperText} accessibilityLiveRegion="polite">
          ⏳ {pendingCount} {pendingCount === 1 ? 'leverans väntar' : 'leveranser väntar'} på automatiskt omförsök.
        </Text>
      )}

      {logs.length === 0 ? (
        <Text style={styles.helperText}>Inga utskick loggade ännu.</Text>
      ) : (
        logs.slice(0, 12).map((log) => (
          <View
            key={log.id}
            style={styles.logRow}
            accessible
            accessibilityLabel={`${log.success ? 'Lyckades' : 'Misslyckades'}: ${log.targetName}, ${log.event}, ${log.message}`}
          >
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
  );
}
