import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapActivityTypeToStrava,
  buildStravaDescription,
  uploadWorkoutToStrava,
} from './strava';
import { Workout } from '../types/workout';

describe('strava service', () => {
  it('maps Run4fun activities to correct Strava types', () => {
    assert.deepEqual(mapActivityTypeToStrava('run'), { type: 'Run', sport_type: 'Run' });
    assert.deepEqual(mapActivityTypeToStrava('trail'), { type: 'Run', sport_type: 'TrailRun' });
    assert.deepEqual(mapActivityTypeToStrava('walk'), { type: 'Walk', sport_type: 'Walk' });
    assert.deepEqual(mapActivityTypeToStrava('cycle'), { type: 'Ride', sport_type: 'Ride' });
  });

  it('buildStravaDescription formats metrics cleanly', () => {
    const workout: Workout = {
      id: 'w-123',
      title: 'Morgonlöpning Djurgården',
      activityType: 'run',
      startedAt: '2026-11-28T08:00:00.000Z',
      endedAt: '2026-11-28T08:30:00.000Z',
      durationSeconds: 1800,
      distanceMeters: 5000,
      avgPaceSecondsPerKm: 360,
      avgSpeedKmh: 10,
      caloriesEstimate: 420,
      elevationGainMeters: 35,
      route: [],
      splits: [],
      notes: 'Härlig morgonrunda',
    };

    const desc = buildStravaDescription(workout);
    assert.ok(desc.includes('Distans: 5.00 km'));
    assert.ok(desc.includes('Tid: 30:00'));
    assert.ok(desc.includes('Snittempo: 6:00 /km'));
    assert.ok(desc.includes('Höjdskillnad: +35 m'));
    assert.ok(desc.includes('Kalorier: 420 kcal'));
    assert.ok(desc.includes('Anteckningar: Härlig morgonrunda'));
    assert.ok(desc.includes('Registrerad med Run4fun'));
  });

  it('uploadWorkoutToStrava rejects when config is disabled or token empty', async () => {
    const workout: Workout = {
      id: 'w-test',
      title: 'Test',
      activityType: 'run',
      startedAt: '2026-11-28T08:00:00.000Z',
      endedAt: '2026-11-28T08:15:00.000Z',
      durationSeconds: 900,
      distanceMeters: 2000,
      avgPaceSecondsPerKm: 450,
      avgSpeedKmh: 8,
      caloriesEstimate: 150,
      elevationGainMeters: 5,
      route: [],
      splits: [],
    };

    const resDisabled = await uploadWorkoutToStrava(workout, {
      enabled: false,
      accessToken: 'sample-token',
      autoSync: false,
    });
    assert.equal(resDisabled.success, false);

    const resNoToken = await uploadWorkoutToStrava(workout, {
      enabled: true,
      accessToken: '',
      autoSync: false,
    });
    assert.equal(resNoToken.success, false);
  });
});
