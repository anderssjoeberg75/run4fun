import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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

const DEFAULT_CENTER: [number, number] = [59.3293, 18.0686]; // Stockholm

// Helper to ensure Leaflet CSS and JS are loaded in the browser
function ensureLeafletLoaded(): Promise<any> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window not available'));
  }

  const win = window as any;
  if (win.L) {
    return Promise.resolve(win.L);
  }

  return new Promise((resolve, reject) => {
    // Add CSS if not present
    if (!document.getElementById('leaflet-css')) {
      const link = document.createElement('link');
      link.id = 'leaflet-css';
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }

    // Add Script if not present
    const existingScript = document.getElementById('leaflet-js') as HTMLScriptElement | null;
    if (existingScript) {
      existingScript.addEventListener('load', () => resolve((window as any).L));
      existingScript.addEventListener('error', (err) => reject(err));
      return;
    }

    const script = document.createElement('script');
    script.id = 'leaflet-js';
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.async = true;
    script.onload = () => resolve((window as any).L);
    script.onerror = (err) => reject(err);
    document.head.appendChild(script);
  });
}

/**
 * Interactive Web RouteMap using OpenStreetMap & Leaflet with dark street tiles.
 */
export function RouteMap({
  route,
  currentLocation,
  followUser = false,
  strokeColor: strokeColorProp,
  height = 280,
}: RouteMapProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const strokeColor = strokeColorProp ?? colors.primary;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const polylineRef = useRef<any>(null);
  const startMarkerRef = useRef<any>(null);
  const currentMarkerRef = useRef<any>(null);
  // Set when the user drags the map; auto-follow pauses until they tap "center".
  const userPannedRef = useRef(false);
  const fittedRouteLengthRef = useRef(0);

  const [mapReady, setMapReady] = useState(false);
  const mapElementId = useId();

  // Initialize Leaflet map
  useEffect(() => {
    let isCancelled = false;

    ensureLeafletLoaded()
      .then((L) => {
        if (isCancelled || !containerRef.current) return;

        // Clean up previous instance if any
        if (mapInstanceRef.current) {
          mapInstanceRef.current.remove();
          mapInstanceRef.current = null;
        }

        const initialLat = currentLocation?.latitude ?? (route[0]?.latitude || DEFAULT_CENTER[0]);
        const initialLng = currentLocation?.longitude ?? (route[0]?.longitude || DEFAULT_CENTER[1]);

        const map = L.map(containerRef.current, {
          center: [initialLat, initialLng],
          zoom: 15,
          zoomControl: false,
          attributionControl: false,
        });

        // Map tiles: Public OpenStreetMap with dark street styling, fallback to Esri
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          subdomains: ['a', 'b', 'c'],
          className: 'r4f-dark-tiles',
        }).addTo(map);

        // Inject dark filter style for OpenStreetMap tiles
        if (!document.getElementById('r4f-map-styles')) {
          const style = document.createElement('style');
          style.id = 'r4f-map-styles';
          style.innerHTML = `
            .r4f-dark-tiles {
              filter: brightness(0.7) invert(1) contrast(2.5) hue-rotate(190deg) saturate(0.4) !important;
            }
            .leaflet-container {
              background: ${colors.bg} !important;
            }
          `;
          document.head.appendChild(style);
        }

        // Add subtle zoom control at bottom right
        L.control.zoom({ position: 'bottomright' }).addTo(map);

        mapInstanceRef.current = map;
        map.on('dragstart', () => {
          userPannedRef.current = true;
        });
        setMapReady(true);

        // Invalidate size once rendered in DOM
        setTimeout(() => {
          if (!isCancelled && mapInstanceRef.current) {
            mapInstanceRef.current.invalidateSize();
          }
        }, 150);
      })
      .catch((err) => {
        console.warn('Could not load Leaflet map:', err);
      });

    return () => {
      isCancelled = true;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
    // Initialize map container once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update polyline and markers when route or currentLocation changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    const win = typeof window !== 'undefined' ? (window as any) : null;
    const L = win?.L;

    if (!map || !L || !mapReady) return;

    const latlngs: [number, number][] = route.map((pt) => [pt.latitude, pt.longitude]);

    // 1. Update / Create Polyline
    if (polylineRef.current) {
      polylineRef.current.setLatLngs(latlngs);
      polylineRef.current.setStyle({ color: strokeColor });
    } else if (latlngs.length >= 2) {
      polylineRef.current = L.polyline(latlngs, {
        color: strokeColor,
        weight: 5,
        opacity: 0.9,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(map);
    }

    // 2. Start Marker
    if (latlngs.length > 0) {
      const startCoord = latlngs[0];
      if (!startMarkerRef.current) {
        const startIcon = L.divIcon({
          className: 'r4f-start-marker',
          html: `<div style="background-color: ${colors.emerald}; width: 14px; height: 14px; border-radius: 50%; border: 3px solid #FFFFFF; box-shadow: 0 0 10px ${colors.emerald};"></div>`,
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        });
        startMarkerRef.current = L.marker(startCoord, { icon: startIcon }).addTo(map);
      } else {
        startMarkerRef.current.setLatLng(startCoord);
      }
    }

    // 3. Current / User Location Marker
    if (currentLocation) {
      const currentCoord: [number, number] = [currentLocation.latitude, currentLocation.longitude];
      if (!currentMarkerRef.current) {
        const curIcon = L.divIcon({
          className: 'r4f-cur-marker',
          html: `<div style="background-color: ${colors.teal}; width: 16px; height: 16px; border-radius: 50%; border: 3px solid #FFFFFF; box-shadow: 0 0 12px ${colors.teal};"></div>`,
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        });
        currentMarkerRef.current = L.marker(currentCoord, { icon: curIcon }).addTo(map);
      } else {
        currentMarkerRef.current.setLatLng(currentCoord);
      }

      // Always follow user if followUser is true OR if we haven't started recording a route yet
      if ((followUser || latlngs.length === 0) && !userPannedRef.current) {
        map.panTo(currentCoord, { animate: true, duration: 0.5 });
      }
    }

    // 4. If not following user and we have points, fit route to view
    // (only when the route changed, so re-renders don't undo the user's zoom/pan)
    if (!followUser && latlngs.length >= 2 && fittedRouteLengthRef.current !== latlngs.length) {
      fittedRouteLengthRef.current = latlngs.length;
      const bounds = L.latLngBounds(latlngs);
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 17 });
    }
  }, [route, currentLocation, followUser, strokeColor, mapReady, colors.emerald, colors.teal]);

  const handleCenterOnLocation = () => {
    userPannedRef.current = false;
    const map = mapInstanceRef.current;
    if (map && currentLocation) {
      map.setView([currentLocation.latitude, currentLocation.longitude], 16, {
        animate: true,
      });
    }
  };

  return (
    <View style={[styles.container, { height }]}>
      {/* Real Interactive Leaflet Map Div */}
      <div
        id={mapElementId}
        ref={containerRef}
        style={{
          width: '100%',
          height: '100%',
          position: 'absolute',
          top: 0,
          left: 0,
          backgroundColor: colors.bg,
        }}
      />

      {/* Re-center / Locate Button */}
      {currentLocation && (
        <Pressable
          style={styles.locateBtn}
          onPress={handleCenterOnLocation}
          accessibilityLabel="Centrera på min position"
        >
          <Ionicons name="locate" size={20} color={colors.teal} />
        </Pressable>
      )}

      {/* Coordinate & Status Badge */}
      <View style={styles.badge}>
        <Text style={styles.badgeText}>
          {currentLocation
            ? `${currentLocation.latitude.toFixed(4)}, ${currentLocation.longitude.toFixed(4)}`
            : route.length > 0
              ? `${route[route.length - 1].latitude.toFixed(4)}, ${route[route.length - 1].longitude.toFixed(4)}`
              : 'Väntar på GPS-signal…'}
        </Text>
      </View>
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
  badge: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    backgroundColor: 'rgba(19, 26, 34, 0.85)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    zIndex: 1000,
    pointerEvents: 'none',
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
  badgeText: {
    color: colors.textDim,
    fontSize: 11,
    fontFamily: 'monospace',
    fontWeight: '600',
  },
});
