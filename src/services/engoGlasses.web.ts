import { HeartRateDevice } from '../types/workout';
import type { GlassesConnection } from './engoGlasses';

/** Web build: smart glasses are only supported in the native app. */
export const glassesSupported = false;

const UNSUPPORTED = 'Engo-glasögon stöds bara i mobilappen.';

export function scanGlasses(
  _onFound: (device: HeartRateDevice) => void,
  onError: (message: string) => void,
  _onEnded?: () => void
): () => void {
  onError(UNSUPPORTED);
  return () => undefined;
}

export async function connectGlasses(
  _deviceId: string,
  _handlers: { onDisconnected: () => void }
): Promise<GlassesConnection> {
  throw new Error(UNSUPPORTED);
}
