import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Rect, Text as SvgText } from 'react-native-svg';
import { WeeklyBucket } from '../utils/stats';
import { Palette } from '../theme';
import { useSettings, useTheme } from '../context/SettingsContext';
import { METERS_PER_UNIT } from '../utils/units';

interface WeeklyBarChartProps {
  buckets: WeeklyBucket[];
}

export function WeeklyBarChart({ buckets }: WeeklyBarChartProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const width = 320;
  const height = 150;
  const chartTop = 20;
  const chartBottom = 120;
  const chartHeight = chartBottom - chartTop;

  const { units } = useSettings().settings;
  const kmToUnit = 1000 / METERS_PER_UNIT[units];
  const values = buckets.map((b) => b.distanceKm * kmToUnit);
  const maxValue = Math.max(5, ...values);
  const barSlot = width / Math.max(1, buckets.length);
  const barWidth = Math.min(28, barSlot * 0.55);

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Senaste 7 dagarna</Text>
        <Text style={styles.subtitle}>Distans ({units})</Text>
      </View>

 <Svg
        accessibilityLabel={`Distans per dag senaste veckan: ${buckets
          .map((b, i) => `${b.label} ${values[i].toFixed(1)} ${units}`)
          .join(', ')}`}
        width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        {buckets.map((b, idx) => {
          const value = values[idx];
          const barH = Math.max(4, (value / maxValue) * chartHeight);
          const x = idx * barSlot + (barSlot - barWidth) / 2;
          const y = chartBottom - barH;
          const isActive = b.distanceKm > 0;

          return (
            <React.Fragment key={b.dateKey}>
              <Rect
                x={x}
                y={y}
                width={barWidth}
                height={barH}
                rx={6}
                fill={isActive ? colors.primary : colors.surfaceElevated}
              />
              {isActive && (
                <SvgText
                  x={x + barWidth / 2}
                  y={y - 6}
                  fill={colors.text}
                  fontSize={10}
                  fontWeight="600"
                  textAnchor="middle"
                >
                  {value.toFixed(1)}
                </SvgText>
              )}
              <SvgText
                x={x + barWidth / 2}
                y={height - 8}
                fill={colors.textMuted}
                fontSize={11}
                textAnchor="middle"
              >
                {b.label}
              </SvgText>
            </React.Fragment>
          );
        })}
      </Svg>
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
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  title: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 12,
  },
});
