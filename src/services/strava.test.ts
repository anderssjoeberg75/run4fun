import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapActivityTypeToStrava,
  buildStravaDescription,
  uploadWorkoutToStrava,
  appendGpxFile,
  getStravaAuthorizeUrl,
  isStravaTokenExpired,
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

  it('detects expired tokens with a safety margin', () => {
    const base = { enabled: true, accessToken: 't', autoSync: true };
    const now = 1_700_000_000_000;
    assert.equal(isStravaTokenExpired({ ...base }, now), false); // unknown expiry
    assert.equal(isStravaTokenExpired({ ...base, expiresAt: now / 1000 + 30 }, now), true);
    assert.equal(isStravaTokenExpired({ ...base, expiresAt: now / 1000 + 3600 }, now), false);
  });

  it('requires a real client id for the OAuth URL', () => {
    assert.throws(() => getStravaAuthorizeUrl('  ', 'run4fun://'));
    assert.ok(getStravaAuthorizeUrl('42', 'run4fun://').includes('client_id=42'));
  });

  it('attaches the GPX as a named file part', () => {
    const form = new FormData();
    appendGpxFile(form, '<gpx/>', 'w1.gpx');
    const file = form.get('file');
    assert.ok(file instanceof File);
    assert.equal(file.name, 'w1.gpx');
  });
});

