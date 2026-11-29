/**
 * RoburformaAI / HealthChat Design System Colors
 * Matches healthchat/static/styles.css and theme-athletic.css
 */
export const darkColors = {
  // Main background (dark precision charcoal)
  bg: '#0B0F14',

  // Cards and surfaces (slate dark)
  surface: '#131A22',

  // Elevated cards, modal backgrounds, hover states
  surfaceElevated: '#17202A',

  // Subtle borders and dividers
  border: '#1F2833',

  // Signature athletic frame accent / highlight
  borderAccent: '#2DD4BF',
  teal: '#2DD4BF',

  // Typography
  text: '#E8EDF2',
  textMuted: '#C2CCD6',
  textDim: '#8E9AB0',

  // HealthChat Brand Primary (Electric Blue)
  primary: '#3B82F6',
  primaryDark: '#2563EB',
  primaryLight: '#60A5FA',
  primaryInk: '#FFFFFF',

  // Health / Endurance Accents
  emerald: '#10B981',      // HealthChat --accent-emerald (success / zone 3)
  accent: '#38BDF8',       // HealthChat --accent-cyan (sky blue)
  warning: '#F5A524',      // HealthChat --accent-amber (amber / zone 4)
  danger: '#EF4444',       // HealthChat --accent-rose / danger (zone 5)
  purple: '#A78BFA',       // HealthChat --accent-purple / violet
};

export type Palette = { [K in keyof typeof darkColors]: string };

/** Light variant of the same design system, tuned for WCAG AA contrast on white. */
export const lightColors: Palette = {
  bg: '#F3F6F9',
  surface: '#FFFFFF',
  surfaceElevated: '#E9EEF3',
  border: '#D5DDE5',
  borderAccent: '#0D9488',
  teal: '#0F766E',
  text: '#0F172A',
  textMuted: '#334155',
  textDim: '#5B6B80',
  primary: '#2563EB',
  primaryDark: '#1D4ED8',
  primaryLight: '#3B82F6',
  primaryInk: '#FFFFFF',
  emerald: '#047857',
  accent: '#0369A1',
  warning: '#B45309',
  danger: '#DC2626',
  purple: '#6D28D9',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 14,
  lg: 20,
  xl: 28,
};

export const radius = {
  sm: 8,
  md: 14,
  lg: 20,
  full: 999,
};
