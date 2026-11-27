import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildEventEnvelope, buildWorkoutPayload } from './integrations';
import { Workout } from '../types/workout';

describe('integrations service', () => {
  it('buildEventEnvelope constructs standard webhook envelope', () => {
    const envelope = buildEventEnvelope('workout.completed', { foo: 'bar' });
    assert.ok(envelope.id.startsWith('evt_'));
    assert.equal(envelope.event, 'workout.completed');
    assert.equal(envelope.source, 'run4fun');
    assert.equal(envelope.version, '1.0');
    assert.ok(envelope.timestamp);
    assert.deepEqual(envelope.data, { foo: 'bar' });
  });

  it('buildWorkoutPayload formats workout without circular references', () => {
    const workout: Workout = {
      id: 'w-test-1',
      title: 'Morgonpass',
      activityType: 'trail',
      startedAt: '2026-11-27T08:00:00.000Z',
      endedAt: '2026-11-27T08:45:00.000Z',
      durationSeconds: 2700,
      distanceMeters: 6245.8,
      avgPaceSecondsPerKm: 432.2,
      avgSpeedKmh: 8.328,
      caloriesEstimate: 512,
      elevationGainMeters: 85,
      splits: [{ kilometer: 1, durationSeconds: 430, paceSecondsPerKm: 430 }],
      route: [
        { latitude: 59.3, longitude: 18.1, altitude: 22, timestamp: 1000 },
        { latitude: 59.31, longitude: 18.11, altitude: 25, timestamp: 2000 },
      ],
      notes: 'Härlig skogsstig',
    };

    const payload = buildWorkoutPayload(workout);
    assert.equal(payload.id, 'w-test-1');
    assert.equal(payload.activityType, 'trail');
    assert.equal(payload.distanceMeters, 6246);
    assert.equal(payload.distanceKm, 6.246);
    assert.equal(payload.avgPaceSecondsPerKm, 432);
    assert.equal(payload.avgSpeedKmh, 8.33);
    assert.equal(payload.routePointsCount, 2);
    assert.equal(payload.route[0].lat, 59.3);
    assert.equal(payload.route[0].lng, 18.1);
    assert.equal(payload.notes, 'Härlig skogsstig');
  });
});
