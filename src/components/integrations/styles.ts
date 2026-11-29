import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { Palette } from '../../theme';
import { useTheme } from '../../context/SettingsContext';

/** Shared styles for the integration cards. */
export function useIntegrationStyles() {
  const { colors } = useTheme();
  const styles = useMemo(() => createIntegrationStyles(colors), [colors]);
  return { colors, styles };
}

export const createIntegrationStyles = (colors: Palette) =>
  StyleSheet.create({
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
    flex: 1,
    flexShrink: 1,
    marginRight: 8,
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
