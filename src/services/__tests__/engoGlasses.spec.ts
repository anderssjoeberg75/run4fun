import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

type Monitor = (error: unknown, characteristic: { value: string } | null) => void;

const mockBle = {
  monitor: null as Monitor | null,
  disconnected: null as (() => void) | null,
  connected: true,
  writes: [] as string[],
  failWrites: false,
  discoverFails: false,
  connectToDevice: jest.fn(async () => undefined),
  discoverAllServicesAndCharacteristicsForDevice: jest.fn(async () => {
    if (mockBle.discoverFails) throw new Error('GATT error');
  }),
  requestMTUForDevice: jest.fn(async () => ({ mtu: 247 })),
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
  writeCharacteristicWithResponseForDevice: jest.fn(
    async (_id: string, _s: string, _c: string, value: string) => {
      if (mockBle.failWrites) throw new Error('write failed');
      mockBle.writes.push(value);
    }
  ),
};

jest.mock('../bleManager', () => ({ getBleManager: () => mockBle }));

// eslint-disable-next-line import/first
import { connectGlasses } from '../engoGlasses';

const FLOW_FULL = 'Ag=='; // 0x02
const frame = () => Uint8Array.from([0xff, 0x01, 0x00, 0x05, 0xaa]);

beforeEach(() => {
  mockBle.monitor = null;
  mockBle.disconnected = null;
  mockBle.connected = true;
  mockBle.writes = [];
  mockBle.failWrites = false;
  mockBle.discoverFails = false;
  jest.clearAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('connectGlasses', () => {
  it('waits once for a full buffer, then keeps writing without waiting again', async () => {
    jest.useFakeTimers();
    const conn = await connectGlasses('g1', { onDisconnected: jest.fn() });
    mockBle.monitor!(null, { value: FLOW_FULL });
    const sending = conn.sendScreen([frame(), frame(), frame()]);
    await jest.advanceTimersByTimeAsync(2_000);
    await sending;
    expect(mockBle.writes).toHaveLength(3);
  });

  it('drops the half-open link when service discovery fails', async () => {
    mockBle.discoverFails = true;
    await expect(connectGlasses('g1', { onDisconnected: jest.fn() })).rejects.toThrow();
    expect(mockBle.cancelDeviceConnection).toHaveBeenCalledWith('g1');
  });

  it('fails the connect when the link dropped before the disconnect listener was attached', async () => {
    mockBle.connected = false;
    await expect(connectGlasses('g1', { onDisconnected: jest.fn() })).rejects.toThrow();
    expect(mockBle.cancelDeviceConnection).toHaveBeenCalledWith('g1');
  });

  it('reports a lost link when a write fails', async () => {
    const onDisconnected = jest.fn();
    const conn = await connectGlasses('g1', { onDisconnected });
    mockBle.failWrites = true;
    await expect(conn.sendScreen([frame()])).rejects.toThrow();
    expect(onDisconnected).toHaveBeenCalledTimes(1);
  });
});
