import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Rect, Text as SvgText } from 'react-native-svg';
import { WeeklyBucket } from '../utils/stats';
import { colors } from '../theme';

interface WeeklyBarChartProps {
  buckets: WeeklyBucket[];
}

export function WeeklyBarChart({ buckets }: WeeklyBarChartProps) {
  const width = 320;
  const height = 150;
  const chartTop = 20;
  const chartBottom = 120;
  const chartHeight = chartBottom - chartTop;

  const maxKm = Math.max(5, ...buckets.map((b) => b.distanceKm));
  const barSlot = width / Math.max(1, buckets.length);
  const barWidth = Math.min(28, barSlot * 0.55);

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Senaste 7 dagarna</Text>
        <Text style={styles.subtitle}>Distans (km)</Text>
      </View>

      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        {buckets.map((b, idx) => {
          const barH = Math.max(4, (b.distanceKm / maxKm) * chartHeight);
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
                  {b.distanceKm.toFixed(1)}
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

const styles = StyleSheet.create({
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
