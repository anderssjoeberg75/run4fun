import { DistanceUnit } from '../types/workout';
import { formatDuration } from './geo';
import { formatDistance, formatPaceForUnit } from './units';

/**
 * ActiveLook BLE protocol (used by Engo smart glasses). Only the handful of commands
 * Run4fun needs: clear, text and hold/flush to draw a whole screen at once.
 * Reference: github.com/ActiveLook/Activelook-API-Documentation
 */
export const ACTIVELOOK_SERVICE_UUID = '0783b03e-8535-b5a0-7140-a304d2495cb7';
export const ACTIVELOOK_RX_UUID = '0783b03e-8535-b5a0-7140-a304d2495cba';
export const ACTIVELOOK_FLOW_UUID = '0783b03e-8535-b5a0-7140-a304d2495cb9';

const CMD_CLEAR = 0x01;
const CMD_TXT = 0x37;
const CMD_HOLD_FLUSH = 0x39;

/** Text orientation from the documentation example; calibrate on real glasses. */
export const GLASSES_ROTATION = 4;
const WHITE = 15;

/** Frame: FF | cmd | format | length (1 or 2 bytes, whole frame) | data | AA. */
export function encodeFrame(cmd: number, data: number[] = []): Uint8Array {
  const shortTotal = data.length + 5;
  if (shortTotal <= 0xff) return Uint8Array.from([0xff, cmd, 0x00, shortTotal, ...data, 0xaa]);
  const total = data.length + 6;
  return Uint8Array.from([0xff, cmd, 0x10, total >> 8, total & 0xff, ...data, 0xaa]);
}

export const clearFrame = () => encodeFrame(CMD_CLEAR);
export const holdFrame = () => encodeFrame(CMD_HOLD_FLUSH, [0]);
export const flushFrame = () => encodeFrame(CMD_HOLD_FLUSH, [1]);
/** Clears every stacked hold, so a screen aborted mid-way cannot freeze the display. */
export const resetHoldFrame = () => encodeFrame(CMD_HOLD_FLUSH, [0xff]);

const s16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];

/** The glasses only render ASCII; anything else becomes '?'. */
function asciiBytes(text: string): number[] {
  return Array.from(text, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 0x80 ? code : 0x3f;
  });
}

export function textFrame(
  x: number,
  y: number,
  rotation: number,
  font: number,
  grey: number,
  text: string
): Uint8Array {
  return encodeFrame(CMD_TXT, [...s16(x), ...s16(y), rotation, font, grey, ...asciiBytes(text), 0x00]);
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Encodes bytes as base64, the value format react-native-ble-plx writes. */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += BASE64_ALPHABET[(n >> 18) & 63] + BASE64_ALPHABET[(n >> 12) & 63];
    out += i + 1 < bytes.length ? BASE64_ALPHABET[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? BASE64_ALPHABET[n & 63] : '=';
  }
  return out;
}

/** Splits a frame into writes that fit the negotiated MTU (3 bytes go to the ATT header). */
export function chunkFrame(frame: Uint8Array, mtu: number): Uint8Array[] {
  const size = Math.max(1, mtu - 3);
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < frame.length; i += size) chunks.push(frame.slice(i, i + size));
  return chunks;
}

export interface GlassesMetrics {
  elapsedSeconds: number;
  distanceMeters: number;
  currentPaceSecondsPerKm: number | null;
  avgPaceSecondsPerKm: number | null;
  units: DistanceUnit;
  /** Undefined when no strap is paired (pulse rows are left out); null when there is no reading. */
  heartRate?: number | null;
  avgHeartRate?: number | null;
}

const line = (y: number, font: number, text: string) =>
  textFrame(20, y, GLASSES_ROTATION, font, WHITE, text);

/** All frames for one full screen: reset leftovers, then draw atomically between hold and flush. */
export function buildGlassesScreen(metrics: GlassesMetrics | null): Uint8Array[] {
  const body: Uint8Array[] = [];
  if (!metrics) {
    body.push(line(110, 2, 'Run4fun - redo'));
  } else {
    const { units } = metrics;
    body.push(
      line(8, 3, formatDuration(metrics.elapsedSeconds)),
      line(70, 2, `DIST ${formatDistance(metrics.distanceMeters, units)} ${units}`),
      line(110, 2, `TEMPO ${formatPaceForUnit(metrics.currentPaceSecondsPerKm, units)}`),
      line(150, 2, `SNITT ${formatPaceForUnit(metrics.avgPaceSecondsPerKm, units)}`)
    );
    if (metrics.heartRate !== undefined) {
      body.push(
        line(190, 2, `PULS ${metrics.heartRate ?? '--'}`),
        line(228, 1, `SNITTPULS ${metrics.avgHeartRate ?? '--'}`)
      );
    }
  }
  return [resetHoldFrame(), holdFrame(), clearFrame(), ...body, flushFrame()];
}
