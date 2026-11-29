import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { GeoPoint } from '../types/workout';
import { Palette } from '../theme';
import { useTheme } from '../context/SettingsContext';

interface RoutePreviewSvgProps {
  route: GeoPoint[];
  color?: string;
  size?: number;
}

/**
 * Lightweight vector route thumbnail for workout history cards.
 */
export function RoutePreviewSvg({
  route,
  color: colorProp,
  size = 64,
}: RoutePreviewSvgProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const color = colorProp ?? colors.primary;
  const pad = 8;

  if (route.length < 2) {
    return (
      <View style={[styles.box, { width: size, height: size }]}>
        <Svg width={size} height={size}>
          <Circle cx={size / 2} cy={size / 2} r={5} fill={color} opacity={0.5} />
        </Svg>
      </View>
    );
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;

  for (const p of route) {
    if (p.latitude < minLat) minLat = p.latitude;
    if (p.latitude > maxLat) maxLat = p.latitude;
    if (p.longitude < minLon) minLon = p.longitude;
    if (p.longitude > maxLon) maxLon = p.longitude;
  }

  const latSpan = Math.max(maxLat - minLat, 0.0002);
  const lonSpan = Math.max(maxLon - minLon, 0.0002);

  // Downsample for fast rendering on long routes
  const step = Math.max(1, Math.floor(route.length / 60));
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < route.length; i += step) {
    const p = route[i];
    pts.push({
      x: pad + ((p.longitude - minLon) / lonSpan) * (size - pad * 2),
      y: size - pad - ((p.latitude - minLat) / latSpan) * (size - pad * 2),
    });
  }

  const pointsAttr = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <View style={[styles.box, { width: size, height: size }]}>
      <Svg width={size} height={size}>
        <Polyline
          points={pointsAttr}
          fill="none"
          stroke={color}
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Circle cx={pts[0].x} cy={pts[0].y} r={3} fill={colors.text} />
      </Svg>
    </View>
  );
}

const createStyles = (colors: Palette) =>
  StyleSheet.create({
  box: {
    borderRadius: 12,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
});
