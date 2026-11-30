import { Subscription } from 'react-native-ble-plx';
import { HeartRateDevice } from '../types/workout';
import {
  ACTIVELOOK_FLOW_UUID,
  ACTIVELOOK_RX_UUID,
  ACTIVELOOK_SERVICE_UUID,
  bytesToBase64,
  chunkFrame,
} from '../utils/activelook';
import { base64ToBytes } from '../utils/heartRate';
import { getBleManager, startExclusiveScan } from './bleManager';

/** Engo / ActiveLook smart glasses over Bluetooth LE. Needs a native build. */
export const glassesSupported = true;

const CONNECT_TIMEOUT_MS = 10_000;
const PREFERRED_MTU = 247;
const DEFAULT_MTU = 23;
/** Longest we wait for the glasses to drain their buffer before writing anyway. */
const FLOW_WAIT_MS = 2_000;
const FLOW_CAN_SEND = 0x01;
const FLOW_BUFFER_FULL = 0x02;

const GLASSES_NAME = /^(a\.look|engo)/i;

/**
 * Scans for nearby Engo/ActiveLook glasses. Returns a function that stops the scan;
 * `onEnded` fires if another scan (e.g. for a chest strap) takes over.
 */
export function scanGlasses(
  onFound: (device: HeartRateDevice) => void,
  onError: (message: string) => void,
  onEnded: () => void
): () => void {
  const seen = new Set<string>();
  return startExclusiveScan(
    null,
    (device) => {
      const name = device.name ?? device.localName ?? null;
      const isGlasses =
        (name !== null && GLASSES_NAME.test(name)) ||
        (device.serviceUUIDs ?? []).some((u) => u.toLowerCase() === ACTIVELOOK_SERVICE_UUID);
      if (!isGlasses || seen.has(device.id)) return;
      seen.add(device.id);
      onFound({ id: device.id, name: name?.trim() || 'Engo-glasögon' });
    },
    onError,
    onEnded
  );
}

export interface GlassesConnection {
  /** Writes every frame in order, honouring the glasses' flow control. */
  sendScreen(frames: Uint8Array[]): Promise<void>;
  close(): void;
}

/** Connects to the glasses. Rejects if they cannot be reached (off, out of range). */
export async function connectGlasses(
  deviceId: string,
  handlers: { onDisconnected: () => void }
): Promise<GlassesConnection> {
  const ble = getBleManager();
  await ble.connectToDevice(deviceId, { timeout: CONNECT_TIMEOUT_MS });
  try {
    return await setUpConnection(deviceId, handlers);
  } catch (err) {
    // Never leave a half-open link: Android would refuse the next connect attempt.
    ble.cancelDeviceConnection(deviceId).catch(() => undefined);
    throw err;
  }
}

async function setUpConnection(
  deviceId: string,
  handlers: { onDisconnected: () => void }
): Promise<GlassesConnection> {
  const ble = getBleManager();
  await ble.discoverAllServicesAndCharacteristicsForDevice(deviceId);
  let mtu = DEFAULT_MTU;
  try {
    mtu = (await ble.requestMTUForDevice(deviceId, PREFERRED_MTU)).mtu || DEFAULT_MTU;
  } catch {
    // Some stacks refuse MTU negotiation; small chunks still work.
  }

  let closed = false;
  let bufferFull = false;
  let resume: (() => void) | null = null;
  const subs: Subscription[] = [];
  const close = () => {
    if (closed) return;
    closed = true;
    subs.forEach((s) => s.remove());
    resume?.();
  };

  subs.push(
    ble.onDeviceDisconnected(deviceId, () => {
      if (closed) return;
      close();
      handlers.onDisconnected();
    }),
    ble.monitorCharacteristicForDevice(
      deviceId,
      ACTIVELOOK_SERVICE_UUID,
      ACTIVELOOK_FLOW_UUID,
      (error, characteristic) => {
        if (error || !characteristic?.value) return;
        const value = base64ToBytes(characteristic.value)[0];
        if (value === FLOW_BUFFER_FULL) bufferFull = true;
        if (value === FLOW_CAN_SEND) {
          bufferFull = false;
          resume?.();
        }
      }
    )
  );

  // The link may have dropped before the disconnect listener existed; that event is gone.
  if (!(await ble.isDeviceConnected(deviceId))) {
    close();
    throw new Error('Glasögonen kopplades från under anslutningen.');
  }

  // Waits for 0x01, but gives up after FLOW_WAIT_MS and assumes the buffer drained,
  // so a missed notification costs one pause instead of throttling every later write.
  const waitForBuffer = () =>
    new Promise<void>((done) => {
      const finish = () => {
        clearTimeout(timer);
        if (resume === finish) resume = null;
        bufferFull = false;
        done();
      };
      const timer = setTimeout(finish, FLOW_WAIT_MS);
      resume = finish;
    });

  return {
    async sendScreen(frames) {
      for (const frame of frames) {
        for (const chunk of chunkFrame(frame, mtu)) {
          if (closed) return;
          if (bufferFull) await waitForBuffer();
          try {
            await ble.writeCharacteristicWithResponseForDevice(
              deviceId,
              ACTIVELOOK_SERVICE_UUID,
              ACTIVELOOK_RX_UUID,
              bytesToBase64(chunk)
            );
          } catch (err) {
            // Treat a failed write as a lost link so the hook reconnects instead of
            // showing "connected" while nothing reaches the glasses.
            if (!closed) {
              close();
              ble.cancelDeviceConnection(deviceId).catch(() => undefined);
              handlers.onDisconnected();
            }
            throw err;
          }
        }
      }
    },
    close() {
      close();
      ble.cancelDeviceConnection(deviceId).catch(() => undefined);
    },
  };
}
