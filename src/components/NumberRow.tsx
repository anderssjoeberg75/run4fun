import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Palette } from '../theme';
import { useTheme } from '../context/SettingsContext';

/**
 * Numeric text field that saves a parsed, clamped value when editing ends. With `onClear`
 * the field may be left empty (value null), e.g. for an optional max heart rate.
 */
export function NumberRow({
  label,
  helper,
  suffix,
  value,
  min,
  max,
  onCommit,
  onClear,
  editable = true,
}: {
  label: string;
  helper?: string;
  suffix: string;
  value: number | null;
  min: number;
  max: number;
  onCommit: (value: number) => void;
  onClear?: () => void;
  editable?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const trimmed = draft.trim();
    if (trimmed === '' && onClear) {
      onClear();
    } else {
      const parsed = Number(trimmed.replace(',', '.'));
      if (trimmed !== '' && Number.isFinite(parsed)) {
        onCommit(Math.min(max, Math.max(min, Math.round(parsed * 10) / 10)));
      }
    }
    setDraft(null);
  };

  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        {helper ? <Text style={styles.helper}>{helper}</Text> : null}
      </View>
      <View style={styles.numberWrap}>
        <TextInput
          style={[styles.numberInput, !editable && styles.numberInputReadOnly]}
          keyboardType="decimal-pad"
          value={draft ?? (value === null ? '' : String(value))}
          placeholder="–"
          placeholderTextColor={colors.textDim}
          onChangeText={setDraft}
          onEndEditing={commit}
          onBlur={commit}
          editable={editable}
          accessibilityLabel={`${label} i ${suffix}`}
          selectTextOnFocus
        />
        <Text style={styles.suffix}>{suffix}</Text>
      </View>
    </View>
  );
}

const createStyles = (colors: Palette) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      minHeight: 44,
    },
    rowText: {
      flex: 1,
    },
    rowLabel: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },
    helper: {
      color: colors.textDim,
      fontSize: 12,
      marginTop: 2,
    },
    numberWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    numberInput: {
      width: 84,
      textAlign: 'right',
      color: colors.text,
      backgroundColor: colors.surfaceElevated,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 8,
      fontSize: 15,
      fontWeight: '700',
    },
    numberInputReadOnly: {
      backgroundColor: 'transparent',
      borderColor: 'transparent',
      color: colors.textMuted,
    },
    suffix: {
      color: colors.textMuted,
      fontSize: 13,
      minWidth: 30,
    },
  });
