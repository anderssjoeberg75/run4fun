import { Subscription } from 'react-native-ble-plx';
import { HeartRateDevice } from '../types/workout';
import { getBleManager as getManager, startExclusiveScan } from './bleManager';
import {
  base64ToBytes,
  HEART_RATE_MEASUREMENT_UUID,
  HEART_RATE_SERVICE_UUID,
  parseHeartRateMeasurement,
} from '../utils/heartRate';

/**
 * Bluetooth LE chest strap support (Polar, Garmin, Wahoo, ... — any strap using the
 * standard Heart Rate service). Needs a native build; not available in Expo Go or on web.
 */
export const heartRateSupported = true;

export { bluetoothProblem, requestBluetoothPermissions } from './bleManager';

const CONNECT_TIMEOUT_MS = 10_000;

/**
 * Scans for nearby heart rate straps. Returns a function that stops the scan;
 * `onEnded` fires if another scan (e.g. for glasses) takes over.
 */
export function scanHeartRateStraps(
  onFound: (device: HeartRateDevice) => void,
  onError: (message: string) => void,
  onEnded: () => void
): () => void {
  const seen = new Set<string>();
  return startExclusiveScan(
    [HEART_RATE_SERVICE_UUID],
    (device) => {
      if (seen.has(device.id)) return;
      seen.add(device.id);
      onFound({ id: device.id, name: device.name ?? device.localName ?? 'Pulsband' });
    },
    onError,
    onEnded
  );
}

/**
 * Connects to a strap and streams its heart rate. Rejects if the strap cannot be reached
 * (e.g. not worn). Returns a function that disconnects.
 */
export async function connectHeartRateStrap(
  deviceId: string,
  handlers: { onHeartRate: (bpm: number) => void; onDisconnected: () => void }
): Promise<() => void> {
  const ble = getManager();
  await ble.connectToDevice(deviceId, { timeout: CONNECT_TIMEOUT_MS });

  let closed = false;
  const subs: Subscription[] = [];
  const close = () => {
    if (closed) return;
    closed = true;
    subs.forEach((s) => s.remove());
  };
  const disconnect = () => {
    close();
    ble.cancelDeviceConnection(deviceId).catch(() => undefined);
  };

  try {
    // Register disconnect listener immediately after connect, before discovery.
    subs.push(
      ble.onDeviceDisconnected(deviceId, () => {
        if (closed) return;
        close();
        handlers.onDisconnected();
      })
    );
    await ble.discoverAllServicesAndCharacteristicsForDevice(deviceId);
    subs.push(
      ble.monitorCharacteristicForDevice(
        deviceId,
        HEART_RATE_SERVICE_UUID,
        HEART_RATE_MEASUREMENT_UUID,
        (error, characteristic) => {
          if (error || !characteristic?.value) return;
          const bpm = parseHeartRateMeasurement(base64ToBytes(characteristic.value));
          if (bpm !== null) handlers.onHeartRate(bpm);
        }
      )
    );
    // Catch a drop that occurred between connectToDevice and onDeviceDisconnected.
    if (!(await ble.isDeviceConnected(deviceId))) {
      throw new Error('Pulsbandet kopplades från under anslutningen.');
    }
  } catch (err) {
    disconnect();
    throw err;
  }

  return disconnect;
}
