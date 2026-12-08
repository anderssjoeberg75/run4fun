import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createRoburformaLogGuard,
  enqueuePendingLog,
  removePendingLog,
  shouldRetryRoburformaLog,
} from './roburformaLogQueue';
import { Workout } from '../types/workout';

const makeWorkout = (id: string, syncedAt: string | null = null): Workout => ({
  id,
  title: 'Pass',
  activityType: 'run',
  startedAt: '2026-12-01T07:00:00.000Z',
  endedAt: '2026-12-01T07:30:00.000Z',
  durationSeconds: 1800,
  distanceMeters: 5000,
  avgPaceSecondsPerKm: 360,
  avgSpeedKmh: 10,
  caloriesEstimate: 375,
  elevationGainMeters: 0,
  route: [],
  splits: [],
  roburformaSyncedAt: syncedAt,
});

describe('roburformaLogQueue helpers', () => {
  it('retries network errors, 408, 429 and 5xx, but drops permanent 4xx', () => {
    assert.equal(shouldRetryRoburformaLog(null), true);
    assert.equal(shouldRetryRoburformaLog(408), true);
    assert.equal(shouldRetryRoburformaLog(429), true);
    assert.equal(shouldRetryRoburformaLog(503), true);
    assert.equal(shouldRetryRoburformaLog(400), false);
    assert.equal(shouldRetryRoburformaLog(422), false);
  });

  it('deduplicates pending ids on enqueue and removes them cleanly', () => {
    let q = enqueuePendingLog([], 'w1');
    q = enqueuePendingLog(q, 'w1');
    q = enqueuePendingLog(q, 'w2');
    assert.deepEqual(q, ['w1', 'w2']);
    assert.deepEqual(removePendingLog(q, 'w1'), ['w2']);
  });
});

describe('createRoburformaLogGuard', () => {
  it('deduplicates two concurrent log attempts for the same workout', async () => {
    const guard = createRoburformaLogGuard();
    let sendCalls = 0;
    let releaseSend!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseSend = resolve;
    });
    const stored = makeWorkout('w1');

    const deps = {
      getLatestWorkout: async () => stored,
      send: async () => {
        sendCalls += 1;
        await gate;
        return { success: true, status: 201, message: 'OK' };
      },
      markSynced: async (_id: string, at: string) => ({ ...stored, roburformaSyncedAt: at }),
    };

    const p1 = guard.logOnce('w1', deps);
    const p2 = guard.logOnce('w1', deps);
    releaseSend();

    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(sendCalls, 1);
    assert.equal(r1.success, true);
    assert.equal(r2.inFlight, true);
  });

  it('skips sending when the latest stored workout is already synced', async () => {
    const guard = createRoburformaLogGuard();
    let sendCalls = 0;
    const res = await guard.logOnce('w1', {
      getLatestWorkout: async () => makeWorkout('w1', '2026-12-01T08:00:00.000Z'),
      send: async () => {
        sendCalls += 1;
        return { success: true, status: 201, message: 'OK' };
      },
      markSynced: async () => null,
    });
    assert.equal(sendCalls, 0);
    assert.equal(res.success, true);
  });
});
