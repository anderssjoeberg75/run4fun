import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sessionsForToday } from './plannedToday';
import { PlannedSession } from '../services/roburforma';

const s = (id: string, date: string): PlannedSession => ({
  id,
  date,
  startTime: null,
  activityType: 'run',
  sessionType: 'easy',
  title: id,
  purpose: '',
  durationMinutes: 30,
  intensity: null,
  steps: [],
});

describe('sessionsForToday', () => {
  const week = [s('today', '2026-11-30'), s('fri', '2026-12-04'), s('sat', '2026-12-05')];

  it("keeps only the sessions on today's local date", () => {
    const now = new Date(2026, 10, 30, 7, 15); // 30 Nov 2026 07:15 local time
    assert.deepEqual(sessionsForToday(week, now).map((x) => x.id), ['today']);
  });

  it('uses the local calendar day, also late in the evening', () => {
    const lateEvening = new Date(2026, 10, 30, 23, 50);
    assert.deepEqual(sessionsForToday(week, lateEvening).map((x) => x.id), ['today']);
  });

  it('keeps only running sessions (road and trail), not cycling or walking', () => {
    const now = new Date(2026, 10, 30, 8, 0);
    const mixed = [
      s('run', '2026-11-30'),
      { ...s('trail', '2026-11-30'), activityType: 'trail' as const },
      { ...s('cycle', '2026-11-30'), activityType: 'cycle' as const },
      { ...s('walk', '2026-11-30'), activityType: 'walk' as const },
    ];
    assert.deepEqual(sessionsForToday(mixed, now).map((x) => x.id), ['run', 'trail']);
  });

  it('is empty when nothing is planned today', () => {
    assert.deepEqual(sessionsForToday(week, new Date(2026, 11, 1, 9, 0)), []);
  });
});
