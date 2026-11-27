import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { GeoPoint } from '../types/workout';
import { colors } from '../theme';

interface RouteMapProps {
  route: GeoPoint[];
  currentLocation?: GeoPoint | null;
  followUser?: boolean;
  strokeColor?: string;
  height?: number;
}

/**
 * Web fallback for RouteMap (since react-native-maps is native-only).
 * Renders a crisp dark GPS radar canvas with the live/recorded route polyline.
 */
export function RouteMap({
  route,
  currentLocation,
  strokeColor = colors.primary,
  height = 280,
}: RouteMapProps) {
  const width = 360;
  const pad = 28;

  const allPoints = currentLocation ? [...route, currentLocation] : route;

  let polylineStr = '';
  let startPt: { x: number; y: number } | null = null;
  let endPt: { x: number; y: number } | null = null;

  if (allPoints.length > 0) {
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;

    for (const p of allPoints) {
      if (p.latitude < minLat) minLat = p.latitude;
      if (p.latitude > maxLat) maxLat = p.latitude;
      if (p.longitude < minLon) minLon = p.longitude;
      if (p.longitude > maxLon) maxLon = p.longitude;
    }

    const latSpan = Math.max(maxLat - minLat, 0.0005);
    const lonSpan = Math.max(maxLon - minLon, 0.0005);

    const project = (p: GeoPoint) => {
      const x = pad + ((p.longitude - minLon) / lonSpan) * (width - pad * 2);
      const y = height - pad - ((p.latitude - minLat) / latSpan) * (height - pad * 2);
      return { x, y };
    };

    const projected = route.map(project);
    polylineStr = projected.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    if (projected.length > 0) {
      startPt = projected[0];
      endPt = projected[projected.length - 1];
    } else if (currentLocation) {
      endPt = project(currentLocation);
    }
  }

  return (
    <View style={[styles.container, { height }]}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        {/* Subtle map grid */}
        {[0.25, 0.5, 0.75].map((ratio) => (
          <React.Fragment key={ratio}>
            <Line
              x1={0}
              y1={height * ratio}
              x2={width}
              y2={height * ratio}
              stroke={colors.border}
              strokeWidth={1}
              strokeDasharray="4,4"
            />
            <Line
              x1={width * ratio}
              y1={0}
              x2={width * ratio}
              y2={height}
              stroke={colors.border}
              strokeWidth={1}
              strokeDasharray="4,4"
            />
          </React.Fragment>
        ))}

        {polylineStr.length > 0 && (
          <Polyline
            points={polylineStr}
            fill="none"
            stroke={strokeColor}
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {startPt && (
          <Circle
            cx={startPt.x}
            cy={startPt.y}
            r={6}
            fill={colors.primary}
            stroke={colors.bg}
            strokeWidth={2}
          />
        )}

        {endPt && (
          <Circle
            cx={endPt.x}
            cy={endPt.y}
            r={7}
            fill={colors.accent}
            stroke={colors.bg}
            strokeWidth={2}
          />
        )}
      </Svg>

      <View style={styles.badge}>
        <Text style={styles.badgeText}>
          {currentLocation
            ? `${currentLocation.latitude.toFixed(4)}, ${currentLocation.longitude.toFixed(4)}`
            : 'Väntar på GPS-signal…'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badge: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    backgroundColor: 'rgba(11, 15, 23, 0.85)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  badgeText: {
    color: colors.textMuted,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
});
