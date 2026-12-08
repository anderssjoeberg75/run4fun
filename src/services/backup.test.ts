import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildBackup, normalizeWorkout, parseBackup } from './backup';
import { Workout } from '../types/workout';

function validWorkout(overrides: Partial<Workout> = {}): Workout {
  return {
    id: 'w_1',
    title: 'Morgonlöpning',
    activityType: 'run',
    startedAt: '2026-12-01T07:00:00.000Z',
    endedAt: '2026-12-01T07:30:00.000Z',
    durationSeconds: 1800,
    distanceMeters: 5000,
    avgPaceSecondsPerKm: 360,
    avgSpeedKmh: 10,
    caloriesEstimate: 375,
    elevationGainMeters: 15,
    route: [
      { latitude: 59.33, longitude: 18.07, timestamp: 1700000000000 },
      { latitude: 59.34, longitude: 18.08, timestamp: 1700000600000 },
    ],
    splits: [{ kilometer: 1, durationSeconds: 360, paceSecondsPerKm: 360 }],
    ...overrides,
  };
}

describe('parseBackup', () => {
  it('accepts a valid backup round-trip', () => {
    const json = JSON.stringify(buildBackup([validWorkout()]));
    const parsed = parseBackup(json);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].id, 'w_1');
  });

  it('rejects unknown activityType', () => {
    const json = JSON.stringify({
      app: 'run4fun',
      workouts: [{ ...validWorkout(), activityType: 'swim' }],
    });
    assert.throws(() => parseBackup(json), /ogiltiga pass/);
  });

  it('rejects route point with string latitude or out-of-range coordinates', () => {
    const badLat = JSON.stringify({
      app: 'run4fun',
      workouts: [{ ...validWorkout(), route: [{ latitude: 'a', longitude: 18, timestamp: 1 }] }],
    });
    assert.throws(() => parseBackup(badLat), /ogiltiga pass/);

    const outOfRange = JSON.stringify({
      app: 'run4fun',
      workouts: [{ ...validWorkout(), route: [{ latitude: 95, longitude: 18, timestamp: 1 }] }],
    });
    assert.throws(() => parseBackup(outOfRange), /ogiltiga pass/);
  });

  it('rejects invalid dates', () => {
    const badStart = JSON.stringify({
      app: 'run4fun',
      workouts: [{ ...validWorkout(), startedAt: 'nope' }],
    });
    assert.throws(() => parseBackup(badStart), /ogiltiga pass/);

    const missingEnd = JSON.stringify({
      app: 'run4fun',
      workouts: [{ ...validWorkout(), endedAt: undefined }],
    });
    assert.throws(() => parseBackup(missingEnd), /ogiltiga pass/);
  });

  it('normalizes missing splits and derived metrics without crashing', () => {
    const raw = validWorkout();
    const { splits: _s, caloriesEstimate: _c, avgSpeedKmh: _sp, ...partial } = raw;
    const json = JSON.stringify({ app: 'run4fun', workouts: [partial] });
    const [imported] = parseBackup(json);
    assert.ok(Array.isArray(imported.splits));
    assert.equal(imported.caloriesEstimate, 0);
    assert.equal(imported.avgSpeedKmh, 10);
  });

  it('normalizeWorkout returns null for corrupt objects', () => {
    assert.equal(normalizeWorkout(null), null);
    assert.equal(normalizeWorkout({ id: '' }), null);
  });
});
