import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateElevationGain,
  calculateRollingPace,
  calculateSplits,
  calculateTotalDistance,
  shouldAcceptPoint,
  workoutToGpx,
} from './geo';
import { GeoPoint, Workout } from '../types/workout';

// ~0.00009° latitude ≈ 10 m
const LAT_PER_10M = 0.0000899;

function pointAt(meters: number, seconds: number, extra: Partial<GeoPoint> = {}): GeoPoint {
  return {
    latitude: 59 + (meters / 10) * LAT_PER_10M,
    longitude: 18,
    timestamp: seconds * 1000,
    ...extra,
  };
}

describe('GPS point filter', () => {
  it('rejects jitter and teleports', () => {
    const a = pointAt(0, 0);
    assert.equal(shouldAcceptPoint(a, pointAt(1, 1)), false); // < 2 m jitter
    assert.equal(shouldAcceptPoint(a, pointAt(200, 1)), false); // 200 m/s
    assert.equal(shouldAcceptPoint(a, pointAt(4, 1)), true);
  });

  it('accepts the first fix after a long GPS gap instead of getting stuck', () => {
    // 600 m after 3 minutes without signal (e.g. a tunnel) = 3.3 m/s, a normal run
    assert.equal(shouldAcceptPoint(pointAt(0, 0), pointAt(600, 180)), true);
  });
});

describe('pause segments', () => {
  const route: GeoPoint[] = [
    pointAt(0, 0),
    pointAt(500, 150),
    pointAt(1000, 300), // 1 km in 5 min
    // pause: moved 300 m and 10 minutes passed
    pointAt(1300, 900, { segmentStart: true, altitude: 50 }),
    pointAt(1800, 1050, { altitude: 50 }),
    pointAt(2300, 1200, { altitude: 50 }),
    pointAt(2400, 1230, { altitude: 50 }),
  ];

  it('excludes distance moved during a pause', () => {
    assert.ok(Math.abs(calculateTotalDistance(route) - 2100) < 5);
  });

  it('excludes paused time from splits', () => {
    const splits = calculateSplits(route);
    assert.equal(splits.length, 2);
    assert.ok(Math.abs(splits[0].durationSeconds - 300) <= 1);
    assert.ok(Math.abs(splits[1].durationSeconds - 300) <= 1);
  });

  it('does not count elevation across a pause', () => {
    const withAlt = route.map((p, i) => ({ ...p, altitude: i < 3 ? 0 : 50 }));
    assert.equal(calculateElevationGain(withAlt), 0);
  });

  it('rolling pace never spans a pause', () => {
    const pace = calculateRollingPace(route.concat(pointAt(2700, 1320)));
    assert.ok(pace !== null && Math.abs(pace - 300) < 5);
  });

  it('writes one GPX trkseg per segment', () => {
    const workout = { title: 'T', activityType: 'run', startedAt: 'x', route } as unknown as Workout;
    assert.equal(workoutToGpx(workout).match(/<trkseg>/g)?.length, 2);
  });
});
