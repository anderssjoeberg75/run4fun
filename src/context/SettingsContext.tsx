import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { AppSettings } from '../types/workout';
import { darkColors, lightColors, Palette } from '../theme';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  updateSettings as persistSettings,
} from '../storage/workoutRepository';

interface SettingsContextValue {
  settings: AppSettings;
  updateSettings: (changes: Partial<AppSettings>) => Promise<void>;
  colors: Palette;
  isDark: boolean;
}

const SettingsContext = createContext<SettingsContextValue>({
  settings: DEFAULT_SETTINGS,
  updateSettings: async () => undefined,
  colors: darkColors,
  isDark: true,
});

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const systemScheme = useColorScheme();

  useEffect(() => {
    let cancelled = false;
    loadSettings().then((loaded) => {
      if (!cancelled) setSettings(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const updateSettings = useCallback(async (changes: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...changes }));
    await persistSettings((current) => ({ ...current, ...changes }));
  }, []);

  const isDark = settings.theme === 'system' ? systemScheme !== 'light' : settings.theme === 'dark';

  const value = useMemo(
    () => ({ settings, updateSettings, colors: isDark ? darkColors : lightColors, isDark }),
    [settings, updateSettings, isDark]
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  return useContext(SettingsContext);
}

/** Current colour palette, following the user's theme preference. */
export function useTheme(): { colors: Palette; isDark: boolean } {
  const { colors, isDark } = useContext(SettingsContext);
  return { colors, isDark };
}
