import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCadence,
  CADENCE_STALE_MS,
  getLatestCadence,
  pruneStepSamples,
  recordCadence,
  StepSample,
  summarizeCadence,
} from './cadence';
import { workoutToGpx } from './geo';
import { GeoPoint, Workout } from '../types/workout';

/** One sample per second at a steady cadence, starting at t=0. */
const steady = (spm: number, seconds: number): StepSample[] =>
  Array.from({ length: seconds + 1 }, (_, i) => ({ at: i * 1000, steps: Math.round((spm * i) / 60) }));

describe('calculateCadence', () => {
  it('measures a steady cadence over the window', () => {
    const samples = steady(172, 30);
    assert.equal(calculateCadence(samples, 30_000), 172);
  });

  it('only uses the last 15 seconds', () => {
    // 20 s at 150 spm, then 15 s at 180 spm
    const slow = steady(150, 20);
    const base = slow[slow.length - 1];
    const fast = steady(180, 15)
      .slice(1)
      .map((s) => ({ at: base.at + s.at, steps: base.steps + s.steps }));
    assert.equal(calculateCadence([...slow, ...fast], 35_000), 180);
  });

  it('needs at least 5 seconds of data', () => {
    assert.equal(calculateCadence(steady(170, 3), 3_000), null);
  });

  it('returns null when the runner has stopped', () => {
    const samples = steady(170, 20);
    assert.equal(calculateCadence(samples, 20_000 + CADENCE_STALE_MS + 1), null);
  });

  it('rejects implausible values', () => {
    assert.equal(calculateCadence(steady(400, 20), 20_000), null);
  });
});

describe('pruneStepSamples', () => {
  it('keeps one baseline sample before the window', () => {
    const pruned = pruneStepSamples(steady(180, 60), 60_000);
    assert.equal(pruned[0].at, 44_000);
    assert.equal(calculateCadence(pruned, 60_000), 180);
  });

  it('keeps the newest sample when all are old', () => {
    assert.deepEqual(pruneStepSamples(steady(170, 5), 100_000), [{ at: 5000, steps: 14 }]);
  });
});

describe('latest cadence', () => {
  beforeEach(() => recordCadence(null));

  it('is available while fresh', () => {
    recordCadence(168, 1000);
    assert.equal(getLatestCadence(1000 + CADENCE_STALE_MS), 168);
    assert.equal(getLatestCadence(1001 + CADENCE_STALE_MS), null);
    recordCadence(null);
    assert.equal(getLatestCadence(1000), null);
  });
});

const pt = (cadence?: number): GeoPoint => ({
  latitude: 59.3,
  longitude: 18.1,
  timestamp: 1_700_000_000_000,
  cadence,
});

describe('summarizeCadence', () => {
  it('averages points that have a cadence', () => {
    assert.deepEqual(summarizeCadence([pt(160), pt(), pt(171)]), { avgCadence: 166 });
    assert.equal(summarizeCadence([pt()]), null);
  });
});

describe('workoutToGpx cadence', () => {
  it('writes cadence as strides per minute (half the steps), like Garmin', () => {
    const workout: Workout = {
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
      route: [{ ...pt(170), heartRate: 150 }, pt()],
      splits: [],
    };
    const gpx = workoutToGpx(workout);
    assert.match(
      gpx,
      /<gpxtpx:TrackPointExtension><gpxtpx:hr>150<\/gpxtpx:hr><gpxtpx:cad>85<\/gpxtpx:cad><\/gpxtpx:TrackPointExtension>/
    );
    assert.equal((gpx.match(/<extensions>/g) ?? []).length, 1);
  });
});
