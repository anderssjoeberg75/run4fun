import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RoburformaAccount } from '../types/workout';
import { Palette } from '../theme';
import { useTheme } from '../context/SettingsContext';
import {
  clearRoburformaAccount,
  loadRoburformaAccount,
  loadRun4funSyncToken,
  saveRoburformaAccount,
  updateRoburformaAccount,
} from '../storage/workoutRepository';
import {
  DEFAULT_ROBURFORMA_URL,
  revokeRoburformaKey,
  signInToRoburforma,
} from '../services/roburforma';
import { revokeSessionToken } from '../services/run4funApi';

/**
 * Sign in to RoburformaAI with e-mail and password. The password is only used to
 * create a personal API key for this phone; it is never stored.
 */
export function RoburformaLoginCard() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [account, setAccount] = useState<RoburformaAccount | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [needsMfa, setNeedsMfa] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadRoburformaAccount()
      .then((a) => {
        if (!cancelled) setAccount(a);
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogin = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await signInToRoburforma({
        baseUrl: DEFAULT_ROBURFORMA_URL,
        email,
        password,
        mfaCode: needsMfa ? mfaCode : undefined,
      });
      if (res.needsMfa) setNeedsMfa(true);
      if (!res.success || !res.apiKey || !res.baseUrl) {
        setError(res.message);
        return;
      }
      const next: RoburformaAccount = {
        email: email.trim(),
        baseUrl: res.baseUrl,
        apiKey: res.apiKey,
        keyId: res.keyId,
        keyName: res.keyName,
        expiresAt: res.expiresAt,
        autoLog: true,
      };
      await saveRoburformaAccount(next);
      setAccount(next);
      setPassword('');
      setMfaCode('');
      setNeedsMfa(false);
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = () => {
    Alert.alert('Logga ut från RoburformaAI?', 'Planerade pass visas inte längre i Run4fun.', [
      { text: 'Avbryt', style: 'cancel' },
      {
        text: 'Logga ut',
        style: 'destructive',
        onPress: async () => {
          const current = account;
          const [revoked, syncToken] = await Promise.all([
            current ? revokeRoburformaKey(current).catch(() => false) : Promise.resolve(true),
            loadRun4funSyncToken().catch(() => null),
          ]);
          if (syncToken) {
            await revokeSessionToken(syncToken).catch(() => undefined);
          }
          await clearRoburformaAccount();
          setAccount(null);
          if (!revoked) {
            Alert.alert(
              'Utloggad lokalt',
              `Nyckeln kunde inte återkallas automatiskt. Ta bort "${current?.keyName ?? 'Run4fun'}" under API-nycklar i RoburformaAI.`
            );
          }
        },
      },
    ]);
  };

  const toggleAutoLog = async (autoLog: boolean) => {
    const updated = await updateRoburformaAccount({ autoLog });
    if (updated) setAccount(updated);
  };

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.icon}>
          <Ionicons name="calendar" size={18} color={colors.primaryInk} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>RoburformaAI</Text>
          <Text style={styles.subtitle}>Kör dina planerade pass i Run4fun</Text>
        </View>
      </View>

      {!loaded ? (
        <ActivityIndicator color={colors.primary} />
      ) : account ? (
        <>
          <View style={styles.accountRow}>
            <Ionicons name="checkmark-circle" size={18} color={colors.teal} />
            <Text style={styles.accountText} numberOfLines={1}>
              Inloggad som {account.email}
            </Text>
          </View>
          <View style={styles.toggleRow}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.label}>Logga pass i RoburformaAI</Text>
              <Text style={styles.helper}>Skickar varje avslutat pass till din coach</Text>
            </View>
            <Switch
              value={account.autoLog}
              onValueChange={toggleAutoLog}
              accessibilityLabel="Logga pass i RoburformaAI"
              trackColor={{ false: colors.border, true: colors.primaryDark }}
              thumbColor={account.autoLog ? colors.primary : colors.textMuted}
            />
          </View>
          <Pressable style={styles.secondaryBtn} onPress={handleLogout} accessibilityRole="button">
            <Text style={styles.secondaryBtnText}>Logga ut</Text>
          </Pressable>
        </>
      ) : (
        <>
          <TextInput
            style={styles.input}
            placeholder="E-post"
            accessibilityLabel="E-post för RoburformaAI"
            placeholderTextColor={colors.textDim}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="username"
            value={email}
            onChangeText={setEmail}
          />
          <TextInput
            style={styles.input}
            placeholder="Lösenord"
            accessibilityLabel="Lösenord för RoburformaAI"
            placeholderTextColor={colors.textDim}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="password"
            textContentType="password"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
            onSubmitEditing={needsMfa ? undefined : handleLogin}
          />
          {needsMfa && (
            <TextInput
              style={styles.input}
              placeholder="Tvåfaktorskod"
              accessibilityLabel="Tvåfaktorskod"
              placeholderTextColor={colors.textDim}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              value={mfaCode}
              onChangeText={setMfaCode}
              onSubmitEditing={handleLogin}
            />
          )}
          {error && <Text style={styles.error}>{error}</Text>}
          <Pressable
            style={[styles.primaryBtn, (busy || !email || !password) && styles.disabled]}
            onPress={handleLogin}
            disabled={busy || !email || !password}
            accessibilityRole="button"
            accessibilityState={{ busy }}
          >
            {busy ? (
              <ActivityIndicator color={colors.primaryInk} />
            ) : (
              <Text style={styles.primaryBtnText}>Logga in</Text>
            )}
          </Pressable>
          <Text style={styles.helper}>
            Använd samma konto som på app.roburformaai.app. Lösenordet sparas inte i telefonen.
          </Text>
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
      gap: 10,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    icon: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '800',
    },
    subtitle: {
      color: colors.textMuted,
      fontSize: 12,
    },
    input: {
      backgroundColor: colors.bg,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 11,
      color: colors.text,
      fontSize: 15,
    },
    error: {
      color: colors.danger,
      fontSize: 13,
    },
    primaryBtn: {
      backgroundColor: colors.primary,
      borderRadius: 12,
      paddingVertical: 13,
      minHeight: 46,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryBtnText: {
      color: colors.primaryInk,
      fontSize: 15,
      fontWeight: '800',
    },
    disabled: {
      opacity: 0.5,
    },
    secondaryBtn: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingVertical: 11,
      alignItems: 'center',
    },
    secondaryBtnText: {
      color: colors.danger,
      fontSize: 14,
      fontWeight: '700',
    },
    helper: {
      color: colors.textMuted,
      fontSize: 12,
    },
    label: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },
    accountRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    accountText: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
      flex: 1,
    },
    toggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
  });
