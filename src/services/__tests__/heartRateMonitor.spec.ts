import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';

type Monitor = (error: unknown, characteristic: { value: string } | null) => void;

const mockBle = {
  monitor: null as Monitor | null,
  disconnected: null as (() => void) | null,
  connected: true,
  discoverFails: false,
  connectToDevice: jest.fn(async () => undefined),
  discoverAllServicesAndCharacteristicsForDevice: jest.fn(async () => {
    if (mockBle.discoverFails) throw new Error('GATT 133');
  }),
  isDeviceConnected: jest.fn(async () => mockBle.connected),
  cancelDeviceConnection: jest.fn(async (_id: string) => undefined),
  onDeviceDisconnected: jest.fn((_id: string, cb: () => void) => {
    mockBle.disconnected = cb;
    return { remove: jest.fn() };
  }),
  monitorCharacteristicForDevice: jest.fn((_id: string, _s: string, _c: string, cb: Monitor) => {
    mockBle.monitor = cb;
    return { remove: jest.fn() };
  }),
};

jest.mock('../bleManager', () => ({
  getBleManager: () => mockBle,
  bluetoothProblem: jest.fn(async () => null),
  requestBluetoothPermissions: jest.fn(async () => true),
  startExclusiveScan: jest.fn(() => () => undefined),
}));

// eslint-disable-next-line import/first
import { connectHeartRateStrap } from '../heartRateMonitor';
// eslint-disable-next-line import/first
import { useHeartRateMonitor } from '../../hooks/useHeartRateMonitor';
// eslint-disable-next-line import/first
import { clearHeartRate, HEART_RATE_STALE_MS } from '../../utils/heartRate';

// Standard 8-bit HR measurement packet: flags=0x00, bpm=150 (0x96) -> base64 "AJY="
const HR_150_B64 = 'AJY=';

beforeEach(() => {
  mockBle.monitor = null;
  mockBle.disconnected = null;
  mockBle.connected = true;
  mockBle.discoverFails = false;
  clearHeartRate();
  jest.clearAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('connectHeartRateStrap', () => {
  it('cancels the half-open BLE connection when service discovery throws', async () => {
    mockBle.discoverFails = true;
    await expect(
      connectHeartRateStrap('hr-1', { onHeartRate: jest.fn(), onDisconnected: jest.fn() })
    ).rejects.toThrow('GATT 133');
    expect(mockBle.cancelDeviceConnection).toHaveBeenCalledWith('hr-1');
  });

  it('rejects and cancels connection if the strap disconnected before discovery finished', async () => {
    mockBle.connected = false;
    await expect(
      connectHeartRateStrap('hr-1', { onHeartRate: jest.fn(), onDisconnected: jest.fn() })
    ).rejects.toThrow();
    expect(mockBle.cancelDeviceConnection).toHaveBeenCalledWith('hr-1');
  });
});

describe('useHeartRateMonitor stale BPM clearing', () => {
  it('clears live bpm back to null after HEART_RATE_STALE_MS without new pulses', async () => {
    jest.useFakeTimers();
    const { result, unmount } = await renderHook(() =>
      useHeartRateMonitor({ id: 'hr-1', name: 'Polar H10' })
    );

    await act(async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve();
    });

    await act(async () => {
      mockBle.monitor?.(null, { value: HR_150_B64 });
    });
    expect(result.current.status).toBe('connected');
    expect(result.current.bpm).toBe(150);

    await act(async () => {
      jest.advanceTimersByTime(HEART_RATE_STALE_MS + 1500);
    });

    expect(result.current.bpm).toBeNull();
    await unmount();
  });
});
