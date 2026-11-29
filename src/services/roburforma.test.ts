import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActivityPayload,
  extractSessionId,
  getStepProgress,
  normalizeRoburformaUrl,
  parsePlannedSessions,
  signInToRoburforma,
} from './roburforma';
import { Workout } from '../types/workout';

describe('normalizeRoburformaUrl', () => {
  it('defaults to the hosted app and strips trailing slashes', () => {
    assert.equal(normalizeRoburformaUrl(''), 'https://app.roburformaai.app');
    assert.equal(normalizeRoburformaUrl('https://app.roburformaai.app/'), 'https://app.roburformaai.app');
    assert.equal(normalizeRoburformaUrl('app.roburformaai.app'), 'https://app.roburformaai.app');
  });

  it('rejects plain http except for local addresses', () => {
    assert.equal(normalizeRoburformaUrl('http://evil.example.com'), null);
    assert.equal(normalizeRoburformaUrl('http://192.168.1.10:8000'), 'http://192.168.1.10:8000');
    assert.equal(normalizeRoburformaUrl('http://localhost:8000/'), 'http://localhost:8000');
    assert.equal(normalizeRoburformaUrl('ftp://x'), null);
  });
});

describe('parsePlannedSessions', () => {
  const response = {
    status: 'success',
    planned_sessions: [
      {
        uuid: 'a',
        date: '2026-12-01',
        start_time: '07:00',
        sport: 'running',
        session_type: 'intervals',
        title: 'Intervaller',
        purpose: 'Fart',
        target_duration_minutes: 40,
        status: 'planned',
        steps: [
          { kind: 'warmup', title: 'Uppvärmning', duration_min: 10 },
          { kind: 'interval', title: '4 × 3 min', duration_min: 16, repeats: 4, work_min: 3, rest_min: 1 },
          { kind: 'cooldown', title: 'Nedvarvning', duration_min: 10 },
        ],
      },
      { uuid: 'b', date: '2026-12-02', sport: 'rest', session_type: 'rest', title: 'Vila', purpose: '', target_duration_minutes: 0, steps: [] },
      { uuid: 'c', date: '2026-12-03', sport: 'strength', session_type: 'strength', title: 'Styrka', purpose: '', target_duration_minutes: 30, steps: [] },
      { uuid: 'd', date: '2026-11-30', sport: 'cycling', session_type: 'easy', title: 'Lugn cykel', purpose: 'Bas', target_duration_minutes: 45, steps: [], status: 'done' },
      { uuid: 'e', date: '2026-11-30', sport: 'walking', session_type: 'easy', title: 'Promenad', purpose: '', target_duration_minutes: 30, steps: [] },
      'garbage',
    ],
  };

  it('keeps only runnable, not-yet-done sessions, sorted by date', () => {
    const sessions = parsePlannedSessions(response);
    assert.deepEqual(sessions.map((s) => s.id), ['e', 'a']);
    assert.equal(sessions[1].activityType, 'run');
    assert.equal(sessions[0].activityType, 'walk');
  });

  it('expands interval repeats into work/rest steps', () => {
    const [, intervals] = parsePlannedSessions(response);
    assert.deepEqual(
      intervals.steps.map((s) => [s.kind, s.durationSeconds]),
      [
        ['warmup', 600],
        ['work', 180], ['rest', 60],
        ['work', 180], ['rest', 60],
        ['work', 180], ['rest', 60],
        ['work', 180],
        ['cooldown', 600],
      ]
    );
  });

  it('falls back to one step for the whole duration when no steps are given', () => {
    const [walk] = parsePlannedSessions(response);
    assert.equal(walk.steps.length, 1);
    assert.equal(walk.steps[0].durationSeconds, 1800);
  });

  it('returns an empty list for malformed responses', () => {
    assert.deepEqual(parsePlannedSessions(null), []);
    assert.deepEqual(parsePlannedSessions({ planned_sessions: 'x' }), []);
  });
});

describe('getStepProgress', () => {
  const steps = [
    { kind: 'warmup' as const, title: 'A', durationSeconds: 60 },
    { kind: 'work' as const, title: 'B', durationSeconds: 30 },
  ];

  it('finds the current step and time left in it', () => {
    assert.deepEqual(getStepProgress(steps, 0), { index: 0, remainingSeconds: 60, done: false });
    assert.deepEqual(getStepProgress(steps, 75), { index: 1, remainingSeconds: 15, done: false });
  });

  it('reports done after the last step', () => {
    assert.deepEqual(getStepProgress(steps, 90), { index: 1, remainingSeconds: 0, done: true });
    assert.deepEqual(getStepProgress([], 10), { index: 0, remainingSeconds: 0, done: true });
  });
});

describe('extractSessionId', () => {
  it('reads the session id from a Set-Cookie header', () => {
    assert.equal(
      extractSessionId('healthchat_session=abc-123; HttpOnly; Path=/, hc_device=x; HttpOnly'),
      'abc-123'
    );
    assert.equal(extractSessionId(null), null);
    assert.equal(extractSessionId('other=1'), null);
  });
});

describe('signInToRoburforma', () => {
  type Call = { url: string; init: RequestInit };
  const realFetch = globalThis.fetch;

  function mockFetch(responses: { status: number; body: unknown; headers?: Record<string, string> }[]) {
    const calls: Call[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const r = responses.shift() ?? { status: 500, body: {} };
      return new Response(JSON.stringify(r.body), { status: r.status, headers: r.headers });
    }) as typeof fetch;
    return calls;
  }

  it('logs in, mints a read/write API key, logs out and never returns the password', async () => {
    const calls = mockFetch([
      { status: 200, body: { status: 'success' }, headers: { 'set-cookie': 'healthchat_session=sess1; HttpOnly' } },
      { status: 200, body: { api_key: 'hck_new', expires_at: '2027-11-29T10:00:00' } },
      { status: 200, body: {} },
    ]);
    try {
      const res = await signInToRoburforma({ baseUrl: '', email: 'a@b.se', password: 'pw' });
      assert.equal(res.success, true);
      assert.equal(res.apiKey, 'hck_new');
      assert.equal(res.expiresAt, '2027-11-29T10:00:00');
      assert.deepEqual(
        calls.map((c) => c.url),
        [
          'https://app.roburformaai.app/api/auth/login',
          'https://app.roburformaai.app/api/v1/external/keys',
          'https://app.roburformaai.app/api/auth/logout',
        ]
      );
      const headers = calls[1].init.headers as Record<string, string>;
      assert.equal(headers.Origin, 'https://app.roburformaai.app');
      assert.equal(headers.Authorization, 'Bearer sess1');
      const body = JSON.parse(String(calls[1].init.body));
      assert.deepEqual(body.scopes, ['read', 'write']);
      assert.equal(body.current_password, 'pw');
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('asks for a two-factor code when the account has MFA', async () => {
    mockFetch([{ status: 200, body: { status: 'mfa_required', mfa_challenge_id: 'ch1' } }]);
    try {
      const res = await signInToRoburforma({ baseUrl: '', email: 'a@b.se', password: 'pw' });
      assert.equal(res.success, false);
      assert.equal(res.needsMfa, true);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('reports wrong credentials with the server message', async () => {
    mockFetch([{ status: 401, body: { detail: 'Fel e-postadress eller lösenord.' } }]);
    try {
      const res = await signInToRoburforma({ baseUrl: '', email: 'a@b.se', password: 'x' });
      assert.equal(res.success, false);
      assert.equal(res.message, 'Fel e-postadress eller lösenord.');
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('buildActivityPayload', () => {
  it('maps a workout to the RoburformaAI manual activity schema', () => {
    const workout = {
      id: 'w1',
      title: 'Intervaller',
      activityType: 'run',
      startedAt: new Date(2026, 11, 1, 7, 5).toISOString(),
      endedAt: new Date(2026, 11, 1, 7, 45).toISOString(),
      durationSeconds: 2400,
      distanceMeters: 6543,
      caloriesEstimate: 480.6,
      plannedSessionId: 'a',
    } as Workout;
    const payload = buildActivityPayload(workout);
    assert.equal(payload.date, '2026-12-01');
    assert.equal(payload.start_time, '07:05');
    assert.equal(payload.duration_minutes, 40);
    assert.equal(payload.activity_type, 'running');
    assert.equal(payload.activity_name, 'Intervaller');
    assert.equal(payload.distance_km, 6.54);
    assert.equal(payload.calories, 481);
    assert.match(payload.notes ?? '', /Run4fun/);
  });
});
