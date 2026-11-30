import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  diffWorkouts,
  enqueue,
  flushQueue,
  isStaleDelete,
  queueForNewAccount,
  SyncJob,
  workoutSignature,
} from './syncQueue';
import { Workout } from '../types/workout';

const w = (id: string, extra: Partial<Workout> = {}): Workout => ({
  id,
  title: 'Pass',
  activityType: 'run',
  startedAt: '2026-11-30T08:00:00.000Z',
  endedAt: '2026-11-30T08:30:00.000Z',
  durationSeconds: 1800,
  distanceMeters: 5000,
  avgPaceSecondsPerKm: 360,
  avgSpeedKmh: 10,
  caloriesEstimate: 400,
  elevationGainMeters: 0,
  route: [],
  splits: [],
  ...extra,
});

describe('enqueue', () => {
  it('keeps only the latest job per workout id', () => {
    let q: SyncJob[] = [];
    q = enqueue(q, { kind: 'workout', id: 'a' });
    q = enqueue(q, { kind: 'deleteWorkout', id: 'a' });
    q = enqueue(q, { kind: 'workout', id: 'b' });
    q = enqueue(q, { kind: 'workout', id: 'a' });
    assert.deepEqual(q, [
      { kind: 'workout', id: 'b' },
      { kind: 'workout', id: 'a' },
    ]);
  });

  it('keeps a single settings job', () => {
    let q: SyncJob[] = [{ kind: 'settings' }];
    q = enqueue(q, { kind: 'workout', id: 'a' });
    q = enqueue(q, { kind: 'settings' });
    assert.deepEqual(q, [{ kind: 'workout', id: 'a' }, { kind: 'settings' }]);
  });
});

describe('flushQueue', () => {
  const jobs: SyncJob[] = [
    { kind: 'workout', id: 'a' },
    { kind: 'workout', id: 'b' },
    { kind: 'settings' },
  ];

  it('empties the queue when every job succeeds', async () => {
    const sent: SyncJob[] = [];
    const left = await flushQueue(jobs, async (job) => {
      sent.push(job);
      return 'ok';
    });
    assert.deepEqual(left, []);
    assert.deepEqual(sent, jobs);
  });

  it('stops at the first retry and keeps the rest in order', async () => {
    const left = await flushQueue(jobs, async (job) =>
      job.kind === 'workout' && job.id === 'b' ? 'retry' : 'ok'
    );
    assert.deepEqual(left, jobs.slice(1));
  });

  it('keeps everything when the key is rejected', async () => {
    let calls = 0;
    const left = await flushQueue(jobs, async () => {
      calls += 1;
      return 'unauthorized';
    });
    assert.equal(calls, 1);
    assert.deepEqual(left, jobs);
  });

  it('treats a thrown error as retry', async () => {
    const left = await flushQueue(jobs, async () => {
      throw new Error('network');
    });
    assert.deepEqual(left, jobs);
  });
});

describe('isStaleDelete', () => {
  it('is true for a delete whose workout is still on the phone', () => {
    assert.equal(isStaleDelete({ kind: 'deleteWorkout', id: 'a' }, [w('a')]), true);
    assert.equal(isStaleDelete({ kind: 'deleteWorkout', id: 'a' }, [w('b')]), false);
    assert.equal(isStaleDelete({ kind: 'workout', id: 'a' }, [w('a')]), false);
  });
});

describe('queueForNewAccount', () => {
  it('uploads everything and the settings, and deletes nothing, for a different account', () => {
    assert.deepEqual(queueForNewAccount([w('a'), w('demo-run-1'), w('b')]), [
      { kind: 'workout', id: 'a' },
      { kind: 'workout', id: 'b' },
      { kind: 'settings' },
    ]);
  });
});

describe('diffWorkouts', () => {
  it('uploads every local workout the first time, except demo workouts', () => {
    const jobs = diffWorkouts({}, [w('a'), w('demo-run-1'), w('b')]);
    assert.deepEqual(jobs, [
      { kind: 'workout', id: 'a' },
      { kind: 'workout', id: 'b' },
    ]);
  });

  it('uploads only changed workouts and deletes removed ones', () => {
    const synced = { a: workoutSignature(w('a')), b: workoutSignature(w('b')), c: 'x' };
    const jobs = diffWorkouts(synced, [w('a'), w('b', { title: 'Ändrad' })]);
    assert.deepEqual(jobs, [
      { kind: 'workout', id: 'b' },
      { kind: 'deleteWorkout', id: 'c' },
    ]);
  });

  it('never deletes anything while the local list has not loaded yet', () => {
    const synced = { a: workoutSignature(w('a')), b: workoutSignature(w('b')) };
    assert.deepEqual(diffWorkouts(synced, [], { loaded: false }), []);
  });

  it('notices edits to notes, activity and RoburformaAI logging', () => {
    const base = workoutSignature(w('a'));
    assert.notEqual(workoutSignature(w('a', { notes: 'ny' })), base);
    assert.notEqual(workoutSignature(w('a', { activityType: 'trail' })), base);
    assert.notEqual(workoutSignature(w('a', { roburformaSyncedAt: '2026-11-30T09:00:00.000Z' })), base);
  });
});
