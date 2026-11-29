import React from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { IntegrationConfig } from '../../types/workout';
import { useIntegrationStyles } from './styles';

interface RestApiCardProps {
  config: IntegrationConfig;
  testingId: string | null;
  onTest: () => void;
  persistConfig: (mutator: (current: IntegrationConfig) => IntegrationConfig) => Promise<void>;
}

export function RestApiCard({ config, testingId, onTest, persistConfig }: RestApiCardProps) {
  const { colors, styles } = useIntegrationStyles();
  return (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>REST API (POST /workouts)</Text>
      <Text style={styles.helperText}>
        Skickar varje slutfört pass som JSON till din egen server med valfri Bearer-token. Varje anrop har en Idempotency-Key så att omförsök inte skapar dubbletter.
      </Text>

      <TextInput
        style={styles.input}
        placeholder="https://api.dittsystem.se/v1"
        accessibilityLabel="REST API Base URL"
        placeholderTextColor={colors.textDim}
        autoCapitalize="none"
        autoCorrect={false}
        value={config.restApiBaseUrl}
        onChangeText={(text) => persistConfig((c) => ({ ...c, restApiBaseUrl: text }))}
      />

      <TextInput
        style={styles.input}
        placeholder="API-nyckel / Bearer token (valfri)"
        accessibilityLabel="REST API-nyckel"
        placeholderTextColor={colors.textDim}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
        value={config.restApiKey}
        onChangeText={(text) => persistConfig((c) => ({ ...c, restApiKey: text }))}
      />

      <Pressable
        style={styles.secondaryBtn}
        onPress={onTest}
        accessibilityRole="button"
        disabled={testingId === 'rest'}
      >
        <Ionicons name="pulse-outline" size={16} color={colors.accent} />
        <Text style={styles.secondaryBtnText}>
          {testingId === 'rest' ? 'Skickar ping…' : 'Testa REST API (ping)'}
        </Text>
      </Pressable>
    </View>
  );
}
