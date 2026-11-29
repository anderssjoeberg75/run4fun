import { GeoPoint } from '../types/workout';

/** Standard Bluetooth LE Heart Rate service and measurement characteristic (all chest straps). */
export const HEART_RATE_SERVICE_UUID = '0000180d-0000-1000-8000-00805f9b34fb';
export const HEART_RATE_MEASUREMENT_UUID = '00002a37-0000-1000-8000-00805f9b34fb';

/** A reading older than this is treated as "no heart rate" (strap lost or taken off). */
export const HEART_RATE_STALE_MS = 5_000;

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Decodes base64 (as delivered by react-native-ble-plx) into bytes. */
export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, '');
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    buffer = (buffer << 6) | BASE64_ALPHABET.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

/**
 * Parses a Heart Rate Measurement (0x2A37) value. Bit 0 of the flags byte selects an
 * 8-bit or 16-bit little-endian heart rate. Returns null for malformed or implausible values.
 */
export function parseHeartRateMeasurement(bytes: Uint8Array): number | null {
  if (bytes.length < 2) return null;
  const is16Bit = (bytes[0] & 0x01) === 0x01;
  if (is16Bit && bytes.length < 3) return null;
  const bpm = is16Bit ? bytes[1] | (bytes[2] << 8) : bytes[1];
  return bpm >= 25 && bpm <= 250 ? bpm : null;
}

// Latest reading, shared between the BLE connection and the GPS tracker so every
// recorded route point can be stamped with the heart rate at that moment.
let latest: { bpm: number; at: number } | null = null;

export function recordHeartRate(bpm: number, at: number = Date.now()): void {
  latest = { bpm, at };
}

export function clearHeartRate(): void {
  latest = null;
}

/** Most recent heart rate, or null if there is none or it is stale. */
export function getLatestHeartRate(now: number = Date.now()): number | null {
  if (!latest || now - latest.at > HEART_RATE_STALE_MS) return null;
  return latest.bpm;
}

/** Average and max heart rate over the route points that carry one. */
export function summarizeHeartRate(
  route: GeoPoint[]
): { avgHeartRate: number; maxHeartRate: number } | null {
  let sum = 0;
  let count = 0;
  let max = 0;
  for (const pt of route) {
    if (typeof pt.heartRate !== 'number') continue;
    sum += pt.heartRate;
    count += 1;
    if (pt.heartRate > max) max = pt.heartRate;
  }
  if (count === 0) return null;
  return { avgHeartRate: Math.round(sum / count), maxHeartRate: max };
}
