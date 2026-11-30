import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import MapView, { Marker, Polyline, Region } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { GeoPoint } from '../types/workout';
import { Palette } from '../theme';
import { useTheme } from '../context/SettingsContext';

interface RouteMapProps {
  route: GeoPoint[];
  currentLocation?: GeoPoint | null;
  followUser?: boolean;
  strokeColor?: string;
  height?: number;
}

const DEFAULT_REGION: Region = {
  latitude: 59.3293,
  longitude: 18.0686,
  latitudeDelta: 0.015,
  longitudeDelta: 0.015,
};

// Google Maps on Android crashes the whole app when no API key is configured
// (see app.config.js), so fall back to a placeholder instead of rendering MapView.
const mapsAvailable =
  Platform.OS !== 'android' ||
  Boolean(Constants.expoConfig?.android?.config?.googleMaps?.apiKey);

export function RouteMap(props: RouteMapProps) {
  return mapsAvailable ? <NativeRouteMap {...props} /> : <MapUnavailable {...props} />;
}

function MapUnavailable({ route, height = 280 }: RouteMapProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View
      style={[styles.container, styles.unavailable, { height }]}
      accessibilityLabel={`Karta ej tillgänglig, rutt med ${route.length} punkter`}
    >
      <Ionicons name="map-outline" size={28} color={colors.textDim} />
      <Text style={styles.unavailableText}>Karta ej tillgänglig i denna version</Text>
    </View>
  );
}

function NativeRouteMap({
  route,
  currentLocation,
  followUser = false,
  strokeColor: strokeColorProp,
  height = 280,
}: RouteMapProps) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const strokeColor = strokeColorProp ?? colors.primary;
  const mapRef = useRef<MapView | null>(null);

  // Set when the user pans the map; auto-follow pauses until they tap "center".
  const [userPanned, setUserPanned] = useState(false);

  const coordinates = useMemo(
    () =>
      route.map((pt) => ({
        latitude: pt.latitude,
        longitude: pt.longitude,
      })),
    [route]
  );

  const animateTo = (loc: GeoPoint) => {
    mapRef.current?.animateToRegion(
      {
        latitude: loc.latitude,
        longitude: loc.longitude,
        latitudeDelta: 0.006,
        longitudeDelta: 0.006,
      },
      350
    );
  };

  // Follow the user while tracking (unless they panned away), or centre on them
  // before any route exists.
  useEffect(() => {
    if (!currentLocation || userPanned) return;
    if (followUser || route.length === 0) animateTo(currentLocation);
  }, [currentLocation, followUser, route.length, userPanned]);

  // Fit the whole route once for static (non-follow) maps such as workout details.
  useEffect(() => {
    if (!followUser && coordinates.length >= 2) {
      mapRef.current?.fitToCoordinates(coordinates, {
        edgePadding: { top: 36, right: 36, bottom: 36, left: 36 },
        animated: false,
      });
    }
  }, [coordinates, followUser]);

  const handleCenterOnLocation = () => {
    setUserPanned(false);
    if (currentLocation) animateTo(currentLocation);
  };

  const initialRegion: Region = currentLocation
    ? {
        latitude: currentLocation.latitude,
        longitude: currentLocation.longitude,
        latitudeDelta: 0.008,
        longitudeDelta: 0.008,
      }
    : coordinates.length > 0
      ? {
          latitude: coordinates[0].latitude,
          longitude: coordinates[0].longitude,
          latitudeDelta: 0.01,
          longitudeDelta: 0.01,
        }
      : DEFAULT_REGION;

  return (
    <View style={[styles.container, { height }]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={initialRegion}
        showsUserLocation={false}
        showsCompass
        userInterfaceStyle={isDark ? 'dark' : 'light'}
        accessibilityLabel={`Karta med rutt, ${route.length} punkter`}
        onPanDrag={() => setUserPanned(true)}
      >
        {coordinates.length >= 2 && (
          <Polyline
            coordinates={coordinates}
            strokeColor={strokeColor}
            strokeWidth={5}
          />
        )}
        {coordinates.length > 0 && (
          <Marker
            coordinate={coordinates[0]}
            title="Start"
            pinColor={colors.emerald}
          />
        )}
        {!followUser && coordinates.length > 1 && (
          <Marker
            coordinate={coordinates[coordinates.length - 1]}
            title="Mål"
            pinColor={colors.danger}
          />
        )}
        {currentLocation && (
          <Marker
            coordinate={{
              latitude: currentLocation.latitude,
              longitude: currentLocation.longitude,
            }}
            title="Din position"
            pinColor={colors.teal}
          />
        )}
      </MapView>

      {/* Locate button */}
      {currentLocation && (
        <Pressable
          style={styles.locateBtn}
          onPress={handleCenterOnLocation}
          accessibilityRole="button"
          accessibilityLabel="Centrera på min position"
        >
          <Ionicons name="locate" size={20} color={colors.teal} />
        </Pressable>
      )}
    </View>
  );
}

const createStyles = (colors: Palette) =>
  StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    position: 'relative',
  },
  unavailable: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  unavailableText: {
    color: colors.textDim,
    fontSize: 13,
  },
  locateBtn: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(19, 26, 34, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    zIndex: 1000,
  },
});
