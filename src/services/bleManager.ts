import { PermissionsAndroid, Platform } from 'react-native';
import { BleManager, Device, State } from 'react-native-ble-plx';

// react-native-ble-plx supports a single BleManager per app; the chest strap and the
// glasses share this one.
let manager: BleManager | null = null;
export function getBleManager(): BleManager {
  if (!manager) manager = new BleManager();
  return manager;
}

// ble-plx keeps one scan listener; a second startDeviceScan would silently hijack the first.
let currentScan: { onEnded: () => void } | null = null;

/**
 * Starts a scan, first ending any scan another screen started (it is told via `onEnded`).
 * The returned stop only stops the scan if it is still the current one.
 */
export function startExclusiveScan(
  serviceUUIDs: string[] | null,
  onDevice: (device: Device) => void,
  onError: (message: string) => void,
  onEnded: () => void
): () => void {
  const ble = getBleManager();
  if (currentScan) {
    const previous = currentScan;
    currentScan = null;
    ble.stopDeviceScan().catch(() => undefined);
    previous.onEnded();
  }
  const scan = { onEnded };
  currentScan = scan;
  ble
    .startDeviceScan(serviceUUIDs, null, (error, device) => {
      if (currentScan !== scan) return;
      if (error) onError(error.message);
      else if (device) onDevice(device);
    })
    .catch((err: unknown) => onError(err instanceof Error ? err.message : String(err)));
  return () => {
    if (currentScan !== scan) return;
    currentScan = null;
    ble.stopDeviceScan().catch(() => undefined);
  };
}

/** Asks for the Bluetooth permissions needed to scan and connect. */
export async function requestBluetoothPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  if (Number(Platform.Version) >= 31) {
    const result = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    ]);
    return Object.values(result).every((r) => r === PermissionsAndroid.RESULTS.GRANTED);
  }
  const result = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
  );
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

/** Null when Bluetooth is ready, otherwise a message for the user. */
export async function bluetoothProblem(): Promise<string | null> {
  const state = await getBleManager().state();
  if (state === State.PoweredOn) return null;
  if (state === State.PoweredOff) return 'Bluetooth är avstängt. Slå på det i telefonens inställningar.';
  if (state === State.Unauthorized) return 'Run4fun saknar behörighet att använda Bluetooth.';
  if (state === State.Unsupported) return 'Den här enheten saknar stöd för Bluetooth LE.';
  // Unknown/Resetting: the adapter is still starting; treat it as a transient problem.
  return 'Bluetooth startar…';
}
