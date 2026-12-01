import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Workout } from '../types/workout';
import {
  calibrateStrideLength,
  calibrationStride,
  DEFAULT_STRIDE_LENGTH_M,
  distanceFromSteps,
  effectiveStrideLength,
  paceFromCadence,
  strideLength,
} from './stride';
import { addSteps, getStepCount, resetStepCount } from './cadence';

let day = 1;
function run(overrides: Partial<Workout>): Workout {
  return {
    id: `w${day}`,
    title: 'Löpning',
    activityType: 'run',
    startedAt: new Date(2026, 10, day++, 7, 0).toISOString(),
    durationSeconds: 1800,
    distanceMeters: 5000,
    totalSteps: 5000,
    route: [],
    splits: [],
    ...overrides,
  } as Workout;
}

describe('strideLength', () => {
  it('is distance divided by steps', () => {
    assert.equal(strideLength(5000, 4000), 1.25);
  });

  it('rejects missing or implausible data', () => {
    assert.equal(strideLength(5000, 0), null);
    assert.equal(strideLength(5000, null), null);
    assert.equal(strideLength(0, 4000), null);
    assert.equal(strideLength(5000, 50), null); // 100 m per step
    assert.equal(strideLength(500, 5000), null); // 10 cm per step
  });
});

describe('calibrationStride', () => {
  it('uses outdoor GPS runs with enough steps and distance', () => {
    assert.equal(calibrationStride(run({ distanceMeters: 4500, totalSteps: 4000 })), 1.125);
  });

  it('skips walks, short runs and runs without steps', () => {
    assert.equal(calibrationStride(run({ activityType: 'walk' })), null);
    assert.equal(calibrationStride(run({ activityType: 'cycle' })), null);
    assert.equal(calibrationStride(run({ totalSteps: 200, distanceMeters: 250 })), null);
    assert.equal(calibrationStride(run({ distanceMeters: 500, totalSteps: 400 })), null);
    assert.equal(calibrationStride(run({ totalSteps: undefined })), null);
  });

  it('only uses treadmill runs whose distance was corrected by hand', () => {
    assert.equal(calibrationStride(run({ treadmill: true })), null);
    assert.equal(calibrationStride(run({ treadmill: true, distanceCorrected: true })), 1);
  });
});

describe('calibrateStrideLength', () => {
  it('returns null without qualifying runs', () => {
    assert.equal(calibrateStrideLength([]), null);
    assert.equal(calibrateStrideLength([run({ activityType: 'walk' })]), null);
  });

  it('takes the median of the latest five runs so one bad GPS track does not skew it', () => {
    const workouts = [
      run({ distanceMeters: 9000, totalSteps: 5000 }), // oldest, outside the five
      run({ distanceMeters: 5000, totalSteps: 5000 }), // 1.0
      run({ distanceMeters: 5500, totalSteps: 5000 }), // 1.1
      run({ distanceMeters: 11000, totalSteps: 5000 }), // 2.2 outlier
      run({ distanceMeters: 5250, totalSteps: 5000 }), // 1.05
      run({ distanceMeters: 5100, totalSteps: 5000 }), // 1.02
    ];
    assert.deepEqual(calibrateStrideLength(workouts), { strideLengthM: 1.05, runs: 5 });
  });

  it('averages the middle two for an even number of runs', () => {
    const workouts = [run({ distanceMeters: 5000 }), run({ distanceMeters: 6000 })];
    assert.deepEqual(calibrateStrideLength(workouts), { strideLengthM: 1.1, runs: 2 });
  });
});

describe('effectiveStrideLength', () => {
  const workouts = [run({ distanceMeters: 6000 })];

  it('prefers the value the runner entered', () => {
    assert.deepEqual(effectiveStrideLength(0.95, workouts), {
      strideLengthM: 0.95,
      source: 'manual',
      runs: 0,
    });
  });

  it('falls back to the calibrated value, then the default', () => {
    assert.deepEqual(effectiveStrideLength(null, workouts), {
      strideLengthM: 1.2,
      source: 'calibrated',
      runs: 1,
    });
    assert.deepEqual(effectiveStrideLength(null, []), {
      strideLengthM: DEFAULT_STRIDE_LENGTH_M,
      source: 'default',
      runs: 0,
    });
  });
});

describe('treadmill distance and pace', () => {
  it('distance is steps times stride length', () => {
    assert.equal(distanceFromSteps(4000, 1.2), 4800);
    assert.equal(distanceFromSteps(0, 1.2), 0);
  });

  it('pace follows cadence and stride length', () => {
    // 180 spm × 1.0 m = 3 m/s → 333 s/km (5:33 /km)
    assert.equal(paceFromCadence(180, 1.0), 333);
    assert.equal(paceFromCadence(null, 1.0), null);
    assert.equal(paceFromCadence(0, 1.0), null);
  });
});

describe('workout step count', () => {
  it('adds steps, ignores invalid deltas and resets for a new workout', () => {
    resetStepCount();
    addSteps(12);
    addSteps(-5);
    addSteps(Number.NaN);
    addSteps(3);
    assert.equal(getStepCount(), 15);
    resetStepCount();
    assert.equal(getStepCount(), 0);
  });
});
