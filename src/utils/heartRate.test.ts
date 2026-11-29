import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  base64ToBytes,
  clearHeartRate,
  getLatestHeartRate,
  HEART_RATE_STALE_MS,
  parseHeartRateMeasurement,
  recordHeartRate,
  summarizeHeartRate,
} from './heartRate';
import { workoutToGpx } from './geo';
import { GeoPoint, Workout } from '../types/workout';

describe('base64ToBytes', () => {
  it('matches Node Buffer decoding, with and without padding', () => {
    for (const bytes of [[0x00, 0x48], [0x16, 0x8c, 0x01, 0x02], [0x01, 0x2c, 0x01], [255]]) {
      const b64 = Buffer.from(bytes).toString('base64');
      assert.deepEqual(Array.from(base64ToBytes(b64)), bytes);
      assert.deepEqual(Array.from(base64ToBytes(b64.replace(/=+$/, ''))), bytes);
    }
  });
});

describe('parseHeartRateMeasurement', () => {
  it('reads an 8-bit heart rate', () => {
    assert.equal(parseHeartRateMeasurement(Uint8Array.from([0x00, 72])), 72);
  });

  it('reads an 8-bit heart rate followed by RR intervals (Polar H10 style)', () => {
    assert.equal(parseHeartRateMeasurement(Uint8Array.from([0x16, 140, 0x10, 0x03])), 140);
  });

  it('reads a 16-bit little-endian heart rate', () => {
    assert.equal(parseHeartRateMeasurement(Uint8Array.from([0x01, 0xb4, 0x00])), 180);
  });

  it('rejects truncated packets and implausible values', () => {
    assert.equal(parseHeartRateMeasurement(Uint8Array.from([0x00])), null);
    assert.equal(parseHeartRateMeasurement(Uint8Array.from([0x01, 0x50])), null);
    assert.equal(parseHeartRateMeasurement(Uint8Array.from([0x00, 0])), null);
    assert.equal(parseHeartRateMeasurement(Uint8Array.from([0x01, 0x2c, 0x01])), null); // 300
  });
});

describe('latest heart rate', () => {
  beforeEach(() => clearHeartRate());

  it('returns the latest reading while fresh, then null', () => {
    assert.equal(getLatestHeartRate(1000), null);
    recordHeartRate(150, 1000);
    assert.equal(getLatestHeartRate(1000 + HEART_RATE_STALE_MS), 150);
    assert.equal(getLatestHeartRate(1001 + HEART_RATE_STALE_MS), null);
  });
});

const pt = (heartRate?: number): GeoPoint => ({
  latitude: 59.3,
  longitude: 18.1,
  timestamp: 1_700_000_000_000,
  heartRate,
});

describe('summarizeHeartRate', () => {
  it('averages and maxes only the points that have a heart rate', () => {
    assert.deepEqual(summarizeHeartRate([pt(120), pt(), pt(141), pt(150)]), {
      avgHeartRate: 137,
      maxHeartRate: 150,
    });
  });

  it('returns null without heart rate data', () => {
    assert.equal(summarizeHeartRate([pt(), pt()]), null);
  });
});

describe('workoutToGpx heart rate', () => {
  const workout = (route: GeoPoint[]): Workout => ({
    id: 'w1',
    title: 'Test',
    activityType: 'run',
    startedAt: '2026-11-29T08:00:00.000Z',
    endedAt: '2026-11-29T08:30:00.000Z',
    durationSeconds: 1800,
    distanceMeters: 5000,
    avgPaceSecondsPerKm: 360,
    avgSpeedKmh: 10,
    caloriesEstimate: 400,
    elevationGainMeters: 0,
    route,
    splits: [],
  });

  it('writes Garmin TrackPointExtension hr for points with heart rate', () => {
    const gpx = workoutToGpx(workout([pt(132), pt()]));
    assert.match(gpx, /xmlns:gpxtpx="http:\/\/www\.garmin\.com\/xmlschemas\/TrackPointExtension\/v1"/);
    assert.equal((gpx.match(/<gpxtpx:hr>132<\/gpxtpx:hr>/g) ?? []).length, 1);
    assert.equal((gpx.match(/<extensions>/g) ?? []).length, 1);
  });
});
