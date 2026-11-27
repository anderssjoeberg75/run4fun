import React, { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline, Region } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { GeoPoint } from '../types/workout';
import { colors } from '../theme';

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

export function RouteMap({
  route,
  currentLocation,
  followUser = false,
  strokeColor = colors.primary,
  height = 280,
}: RouteMapProps) {
  const mapRef = useRef<MapView | null>(null);

  const coordinates = route.map((pt) => ({
    latitude: pt.latitude,
    longitude: pt.longitude,
  }));

  useEffect(() => {
    if (!mapRef.current) return;

    if ((followUser || coordinates.length === 0) && currentLocation) {
      mapRef.current.animateToRegion(
        {
          latitude: currentLocation.latitude,
          longitude: currentLocation.longitude,
          latitudeDelta: 0.006,
          longitudeDelta: 0.006,
        },
        350
      );
    } else if (!followUser && coordinates.length >= 2) {
      mapRef.current.fitToCoordinates(coordinates, {
        edgePadding: { top: 36, right: 36, bottom: 36, left: 36 },
        animated: false,
      });
    }
  }, [coordinates, currentLocation, followUser]);

  const handleCenterOnLocation = () => {
    if (mapRef.current && currentLocation) {
      mapRef.current.animateToRegion(
        {
          latitude: currentLocation.latitude,
          longitude: currentLocation.longitude,
          latitudeDelta: 0.006,
          longitudeDelta: 0.006,
        },
        350
      );
    }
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
            pinColor={colors.primary}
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
            pinColor={colors.accent}
          />
        )}
      </MapView>

      {/* Locate button */}
      {currentLocation && (
        <Pressable
          style={styles.locateBtn}
          onPress={handleCenterOnLocation}
          accessibilityLabel="Centrera på min position"
        >
          <Ionicons name="locate" size={20} color={colors.accent} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    position: 'relative',
  },
  locateBtn: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    zIndex: 1000,
  },
});
