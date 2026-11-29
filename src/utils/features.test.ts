import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { GeoPoint, Workout } from '../types/workout';
import { formatDistance, formatPaceForUnit, paceForUnit, speedForUnit } from './units';
import { buildSplitAnnouncement, completedUnits, spokenDuration } from './coach';
import { bestEffortSeconds, computeSummaryStats, startOfWeek } from './stats';
import { isMoving } from './geo';
import { buildBackup, parseBackup } from '../services/backup';
import { isRetryableStatus, signWebhookBody } from '../services/integrations';
import { deliveryBackoffMs } from '../storage/workoutRepository';

const LAT_PER_10M = 0.0000899;
const at = (meters: number, seconds: number, extra: Partial<GeoPoint> = {}): GeoPoint => ({
  latitude: 59 + (meters / 10) * LAT_PER_10M,
  longitude: 18,
  timestamp: seconds * 1000,
  ...extra,
});

function workout(overrides: Partial<Workout>): Workout {
  return {
    id: 'w',
    title: 'Pass',
    activityType: 'run',
    startedAt: '2026-11-23T08:00:00.000Z',
    endedAt: '2026-11-23T09:00:00.000Z',
    durationSeconds: 3600,
    distanceMeters: 10000,
    avgPaceSecondsPerKm: 360,
    avgSpeedKmh: 10,
    caloriesEstimate: 700,
    elevationGainMeters: 0,
    route: [],
    splits: [],
    ...overrides,
  };
}

describe('units', () => {
  it('formats distance and pace in km and miles', () => {
    assert.equal(formatDistance(1609.344, 'mi'), '1.00');
    assert.equal(formatDistance(5000, 'km'), '5.00');
    assert.equal(formatPaceForUnit(300, 'km'), '5:00');
    assert.equal(Math.round(paceForUnit(300, 'mi')!), 483); // 5:00/km ≈ 8:03/mi
    assert.equal(formatPaceForUnit(null, 'mi'), '--:--');
    assert.ok(Math.abs(speedForUnit(16.09344, 'mi') - 10) < 1e-9);
  });
});

describe('voice coach', () => {
  it('speaks durations in Swedish', () => {
    assert.equal(spokenDuration(0), '0 sekunder');
    assert.equal(spokenDuration(61), '1 minut 1 sekund');
    assert.equal(spokenDuration(3725), '1 timme 2 minuter 5 sekunder');
  });

  it('builds a split announcement', () => {
    const text = buildSplitAnnouncement(2, 'km', 632, 316);
    assert.equal(text, '2 kilometer. Tid 10 minuter 32 sekunder. Snittempo 5 minuter 16 sekunder per kilometer.');
    assert.ok(buildSplitAnnouncement(1, 'mi', 500, null).startsWith('1 mile.'));
    assert.equal(completedUnits(2999, 1000), 2);
  });
});

describe('personal records and weekly goal', () => {
  it('finds the fastest window inside a run, ignoring pauses', () => {
    // 1 km slow (6 min), then 1 km fast (4 min)
    const route = [at(0, 0), at(500, 180), at(1000, 360), at(1500, 480), at(2000, 600)];
    assert.equal(bestEffortSeconds(route, 1000), 240);
    assert.equal(bestEffortSeconds(route, 5000), null);

    // A 10-minute pause must not be counted
    const paused = [at(0, 0), at(500, 150), at(500, 750, { segmentStart: true }), at(1010, 903)];
    const pausedBest = bestEffortSeconds(paused, 1000)!;
    assert.ok(Math.abs(pausedBest - 300) <= 2, `expected ~300, got ${pausedBest}`);
  });

  it('computes records for running only and this week distance', () => {
    const now = new Date('2026-11-25T12:00:00'); // Wednesday
    const run = workout({
      id: 'r1',
      startedAt: new Date('2026-11-24T08:00:00').toISOString(),
      route: [at(0, 0), at(1000, 300), at(5010, 1503)],
      distanceMeters: 5010,
    });
    const ride = workout({
      id: 'c1',
      activityType: 'cycle',
      startedAt: new Date('2026-11-20T08:00:00').toISOString(), // last week
      route: [at(0, 0), at(5000, 600)],
      distanceMeters: 5000,
    });
    const stats = computeSummaryStats([run, ride], now);
    assert.equal(stats.thisWeekDistanceKm, 5.01);
    const fiveK = stats.personalRecords.find((r) => r.meters === 5000)!;
    assert.ok(Math.abs(fiveK.seconds! - 1500) <= 2, `expected ~1500, got ${fiveK.seconds}`);
    assert.equal(fiveK.workoutId, 'r1');
    assert.equal(stats.personalRecords.find((r) => r.meters === 10000)!.seconds, null);
  });

  it('weeks start on Monday', () => {
    assert.equal(startOfWeek(new Date('2026-11-29T10:00:00')).getDay(), 1); // Sunday → Monday
    assert.equal(startOfWeek(new Date('2026-11-23T00:30:00')).getDate(), 23);
  });
});

describe('auto-pause movement detection', () => {
  it('uses reported speed, or distance over time', () => {
    assert.equal(isMoving(at(0, 0), at(0, 1, { speed: 0.2 })), false);
    assert.equal(isMoving(at(0, 0), at(0, 1, { speed: 2.5 })), true);
    assert.equal(isMoving(at(0, 0), at(30, 10)), true); // 3 m/s
    assert.equal(isMoving(at(0, 0), at(3, 10)), false); // 0.3 m/s
  });
});

describe('backup', () => {
  it('round-trips workouts and rejects invalid files', () => {
    const w = workout({ id: 'b1' });
    const json = JSON.stringify(buildBackup([w], new Date('2026-11-29T00:00:00Z')));
    assert.deepEqual(parseBackup(json), [w]);
    assert.throws(() => parseBackup('not json'), /giltig JSON/);
    assert.throws(() => parseBackup('{"app":"other","workouts":[]}'), /Run4fun-backup/);
    assert.throws(
      () => parseBackup(JSON.stringify({ app: 'run4fun', version: 1, workouts: [{ id: 1 }] })),
      /ogiltiga pass/
    );
  });
});

describe('delivery reliability', () => {
  it('signs with a timestamp so receivers can reject replays', () => {
    const header = signWebhookBody('s3cret', '{"a":1}', 1700000000);
    const expected = createHmac('sha256', 's3cret').update('1700000000.{"a":1}').digest('hex');
    assert.equal(header, `t=1700000000,sha256=${expected}`);
  });

  it('retries only temporary failures with capped exponential backoff', () => {
    assert.equal(isRetryableStatus(null), true);
    assert.equal(isRetryableStatus(503), true);
    assert.equal(isRetryableStatus(429), true);
    assert.equal(isRetryableStatus(400), false);
    assert.equal(isRetryableStatus(401), false);
    assert.equal(deliveryBackoffMs(0), 30_000);
    assert.equal(deliveryBackoffMs(1), 60_000);
    assert.equal(deliveryBackoffMs(20), 6 * 60 * 60 * 1000);
  });
});
