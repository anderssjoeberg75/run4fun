import { HeartRateDevice } from '../types/workout';

/** Web build: Bluetooth heart rate straps are only supported in the native app. */
export const heartRateSupported = false;

const UNSUPPORTED = 'Pulsband stöds bara i mobilappen.';

export async function requestBluetoothPermissions(): Promise<boolean> {
  return false;
}

export async function bluetoothProblem(): Promise<string | null> {
  return UNSUPPORTED;
}

export function scanHeartRateStraps(
  _onFound: (device: HeartRateDevice) => void,
  onError: (message: string) => void,
  _onEnded?: () => void
): () => void {
  onError(UNSUPPORTED);
  return () => undefined;
}

export async function connectHeartRateStrap(
  _deviceId: string,
  _handlers: { onHeartRate: (bpm: number) => void; onDisconnected: () => void }
): Promise<() => void> {
  throw new Error(UNSUPPORTED);
}
