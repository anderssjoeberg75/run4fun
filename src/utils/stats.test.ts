import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeSummaryStats } from './stats';
import { Workout } from '../types/workout';

describe('stats utils', () => {
  it('handles empty workouts gracefully', () => {
    const stats = computeSummaryStats([]);
    assert.equal(stats.totalWorkouts, 0);
    assert.equal(stats.totalDistanceKm, 0);
    assert.equal(stats.totalDurationSeconds, 0);
    assert.equal(stats.totalCalories, 0);
    assert.equal(stats.avgPaceSecondsPerKm, null);
    assert.equal(stats.longestRunKm, 0);
    assert.equal(stats.fastestPaceSecondsPerKm, null);
    assert.equal(stats.last7Days.length, 7);
  });

  it('aggregates multiple workouts across activities and metrics', () => {
    const now = new Date();
    const mockWorkouts: Workout[] = [
      {
        id: 'w1',
        title: 'Löpning',
        activityType: 'run',
        startedAt: now.toISOString(),
        endedAt: new Date(now.getTime() + 1800000).toISOString(),
        durationSeconds: 1800,
        distanceMeters: 5000,
        avgPaceSecondsPerKm: 360,
        avgSpeedKmh: 10,
        caloriesEstimate: 350,
        elevationGainMeters: 20,
        splits: [],
        route: [],
      },
      {
        id: 'w2',
        title: 'Cykling',
        activityType: 'cycle',
        startedAt: now.toISOString(),
        endedAt: new Date(now.getTime() + 3600000).toISOString(),
        durationSeconds: 3600,
        distanceMeters: 20000,
        avgPaceSecondsPerKm: 180,
        avgSpeedKmh: 20,
        caloriesEstimate: 600,
        elevationGainMeters: 50,
        splits: [],
        route: [],
      },
    ];

    const stats = computeSummaryStats(mockWorkouts);
    assert.equal(stats.totalWorkouts, 2);
    assert.equal(stats.totalDistanceKm, 25);
    assert.equal(stats.totalDurationSeconds, 5400);
    assert.equal(stats.totalCalories, 950);
    // Pace/longest metrics ignore cycling so a ride never becomes the "fastest run"
    assert.equal(stats.longestRunKm, 5);
    assert.equal(stats.fastestPaceSecondsPerKm, 360);
    assert.equal(stats.avgPaceSecondsPerKm, 360);
    assert.equal(stats.byActivity.run.count, 1);
    assert.equal(stats.byActivity.run.distanceKm, 5);
    assert.equal(stats.byActivity.cycle.count, 1);
    assert.equal(stats.byActivity.cycle.distanceKm, 20);
    assert.equal(stats.byActivity.walk.count, 0);

    // Check last 7 days includes today's data
    const todayBucket = stats.last7Days[stats.last7Days.length - 1];
    assert.equal(todayBucket.workoutsCount, 2);
    assert.equal(todayBucket.distanceKm, 25);
  });
});
