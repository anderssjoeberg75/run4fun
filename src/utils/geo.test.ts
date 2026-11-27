import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateElevationGain,
  calculatePaceSecondsPerKm,
  calculateSpeedKmh,
  calculateSplits,
  calculateTotalDistance,
  estimateCalories,
  generateSimulatedPoint,
  haversineMeters,
} from './geo';
import { GeoPoint } from '../types/workout';

describe('geo utils', () => {
  it('haversineMeters computes distance accurately', () => {
    const ptA = { latitude: 59.3293, longitude: 18.0686 }; // Stockholm central
    const ptB = { latitude: 59.3293, longitude: 18.0686 };
    assert.equal(haversineMeters(ptA, ptB), 0);

    const ptC = { latitude: 59.3200, longitude: 18.0700 }; // ~1km south
    const dist = haversineMeters(ptA, ptC);
    assert.ok(dist > 900 && dist < 1200, `Expected ~1000m, got ${dist}`);
  });

  it('calculateTotalDistance sums all segments', () => {
    assert.equal(calculateTotalDistance([]), 0);
    assert.equal(calculateTotalDistance([{ latitude: 59, longitude: 18, timestamp: 1 }]), 0);

    const points: GeoPoint[] = [
      { latitude: 59.329, longitude: 18.068, timestamp: 1000 },
      { latitude: 59.330, longitude: 18.068, timestamp: 2000 },
      { latitude: 59.331, longitude: 18.068, timestamp: 3000 },
    ];
    const total = calculateTotalDistance(points);
    assert.ok(total > 200 && total < 300, `Expected ~222m, got ${total}`);
  });

  it('calculateElevationGain counts positive gains > 0.5m', () => {
    const points: GeoPoint[] = [
      { latitude: 59, longitude: 18, altitude: 10, timestamp: 1000 },
      { latitude: 59, longitude: 18, altitude: 12.5, timestamp: 2000 }, // +2.5m
      { latitude: 59, longitude: 18, altitude: 11.0, timestamp: 3000 }, // downhill
      { latitude: 59, longitude: 18, altitude: 11.2, timestamp: 4000 }, // +0.2m (ignored <= 0.5)
      { latitude: 59, longitude: 18, altitude: 15.0, timestamp: 5000 }, // +3.8m
    ];
    assert.equal(calculateElevationGain(points), 6); // 2.5 + 3.8 = 6.3 rounded to 6
  });

  it('calculatePaceSecondsPerKm handles valid and edge cases', () => {
    assert.equal(calculatePaceSecondsPerKm(5, 100), null); // < 10m
    assert.equal(calculatePaceSecondsPerKm(1000, 0), null); // duration <= 0
    // 5000m in 1500s (25 min) = 300 s/km (5:00 min/km)
    assert.equal(calculatePaceSecondsPerKm(5000, 1500), 300);
  });

  it('calculateSpeedKmh calculates km/h correctly', () => {
    assert.equal(calculateSpeedKmh(0, 3600), 0);
    // 10 000m in 3600s = 10 km/h
    assert.equal(calculateSpeedKmh(10000, 3600), 10);
  });

  it('estimateCalories estimates MET burn', () => {
    // 1 hour run at 75kg: MET 9.8 * 75 * 1 = ~735
    const cal = estimateCalories('run', 3600, 75);
    assert.equal(cal, 735);
  });

  it('calculateSplits creates kilometer splits', () => {
    const points: GeoPoint[] = [];
    const baseLat = 59.3293;
    const baseLon = 18.0686;
    let currentLat = baseLat;
    let t = 100000;

    // 2.2 km route
    points.push({ latitude: currentLat, longitude: baseLon, timestamp: t });
    for (let i = 0; i < 22; i++) {
      currentLat += 0.0009; // ~100m per step
      t += 30000; // 30 sec per 100m = 300 sec/km
      points.push({ latitude: currentLat, longitude: baseLon, timestamp: t });
    }

    const splits = calculateSplits(points);
    assert.ok(splits.length >= 2, `Expected at least 2 splits, got ${splits.length}`);
    assert.equal(splits[0].kilometer, 1);
    assert.equal(splits[1].kilometer, 2);
    assert.ok(splits[0].durationSeconds > 0);
  });

  it('generateSimulatedPoint produces valid coordinate bounds', () => {
    const pt = generateSimulatedPoint(5, Date.now());
    assert.ok(pt.latitude > 50 && pt.latitude < 65);
    assert.ok(pt.longitude > 10 && pt.longitude < 25);
    assert.ok(typeof pt.altitude === 'number');
    assert.ok(pt.timestamp > 0);
  });
});
