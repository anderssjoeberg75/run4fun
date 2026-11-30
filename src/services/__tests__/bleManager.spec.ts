import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockNative = {
  startDeviceScan: jest.fn(async () => undefined),
  stopDeviceScan: jest.fn(async () => undefined),
};

jest.mock('react-native-ble-plx', () => ({
  BleManager: jest.fn(() => mockNative),
  State: {},
}));

// eslint-disable-next-line import/first
import { startExclusiveScan } from '../bleManager';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('startExclusiveScan', () => {
  it('stops and notifies the previous scan before starting a new one', () => {
    const endedA = jest.fn();
    startExclusiveScan(null, jest.fn(), jest.fn(), endedA);
    startExclusiveScan(null, jest.fn(), jest.fn(), jest.fn());
    expect(endedA).toHaveBeenCalledTimes(1);
    expect(mockNative.stopDeviceScan).toHaveBeenCalledTimes(1);
    expect(mockNative.startDeviceScan).toHaveBeenCalledTimes(2);
  });

  it('lets a superseded scan stop without stopping the current one', () => {
    const stopA = startExclusiveScan(null, jest.fn(), jest.fn(), jest.fn());
    const stopB = startExclusiveScan(null, jest.fn(), jest.fn(), jest.fn());
    mockNative.stopDeviceScan.mockClear();
    stopA();
    expect(mockNative.stopDeviceScan).not.toHaveBeenCalled();
    stopB();
    expect(mockNative.stopDeviceScan).toHaveBeenCalledTimes(1);
  });
});
