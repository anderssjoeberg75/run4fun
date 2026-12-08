import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActivityPayload,
  extractSessionId,
  getStepProgress,
  logWorkoutToRoburforma,
  normalizeRoburformaUrl,
  parsePlannedSessions,
  revokeRoburformaKey,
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

  it('only treats real private addresses as local, not look-alike host names', () => {
    assert.equal(normalizeRoburformaUrl('http://10.evil.example.com'), null);
    assert.equal(normalizeRoburformaUrl('http://192.168.1.1.nip.io'), null);
    assert.equal(normalizeRoburformaUrl('http://172.32.0.1'), null);
    assert.equal(normalizeRoburformaUrl('http://172.20.0.5:8000'), 'http://172.20.0.5:8000');
    assert.equal(normalizeRoburformaUrl('http://127.0.0.2:8000'), 'http://127.0.0.2:8000');
    assert.equal(normalizeRoburformaUrl('http://[::1]:8000'), 'http://[::1]:8000');
  });

  it('refuses metadata, link-local and unspecified addresses for every scheme', () => {
    for (const bad of [
      'https://169.254.169.254/latest/meta-data/',
      'http://169.254.169.254',
      'https://metadata.google.internal',
      'https://0.0.0.0',
      'https://[fe80::1]',
      'https://[::ffff:169.254.169.254]',
      'https://[::]',
      'https://224.0.0.1',
      // Decimal and hex forms are normalised by URL before the check.
      'https://2852039166',
      'https://0xa9fea9fe',
    ]) {
      assert.equal(normalizeRoburformaUrl(bad), null, bad);
    }
  });

  it('refuses URLs with embedded credentials', () => {
    assert.equal(normalizeRoburformaUrl('https://user:pass@app.roburformaai.app'), null);
    assert.equal(normalizeRoburformaUrl('https://user@app.roburformaai.app'), null);
  });

  it('still accepts an https server on the local network', () => {
    assert.equal(normalizeRoburformaUrl('https://192.168.1.20'), 'https://192.168.1.20');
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
      { status: 200, body: { api_key: 'hck_new', id: 'key_42', expires_at: '2027-11-29T10:00:00' } },
      { status: 200, body: {} },
    ]);
    try {
      const res = await signInToRoburforma({ baseUrl: '', email: 'a@b.se', password: 'pw' });
      assert.equal(res.success, true);
      assert.equal(res.apiKey, 'hck_new');
      assert.equal(res.keyId, 'key_42');
      assert.match(res.keyName ?? '', /^Run4fun – \d{4}-\d{2}-\d{2}$/);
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
      assert.equal(body.expires_in_days, 90);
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
    assert.equal(payload.source, 'Run4fun');
  });
});

describe('logWorkoutToRoburforma', () => {
  const realFetch = globalThis.fetch;
  const workout = {
    id: 'w1',
    title: 'Morgonlöpning',
    activityType: 'run',
    startedAt: new Date(2026, 11, 1, 7, 5).toISOString(),
    durationSeconds: 1800,
    distanceMeters: 5000,
    caloriesEstimate: 400,
  } as Workout;
  const config = { baseUrl: '', apiKey: 'hck_test' };

  function mockFetch(statuses: number[]) {
    const bodies: Record<string, unknown>[] = [];
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response('{}', { status: statuses.shift() ?? 500 });
    }) as typeof fetch;
    return bodies;
  }

  it('sends Run4fun as the source so RoburformaAI does not show external_api', async () => {
    const bodies = mockFetch([201]);
    try {
      const res = await logWorkoutToRoburforma(config, workout);
      assert.equal(res.success, true);
      assert.equal(bodies.length, 1);
      assert.equal(bodies[0].source, 'Run4fun');
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('logs the workout without the source field if the server rejects it', async () => {
    const bodies = mockFetch([422, 201]);
    try {
      const res = await logWorkoutToRoburforma(config, workout);
      assert.equal(res.success, true);
      assert.equal(bodies.length, 2);
      assert.equal('source' in bodies[1], false);
      assert.equal(bodies[1].distance_km, 5);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('does not retry on other errors', async () => {
    const bodies = mockFetch([500]);
    try {
      const res = await logWorkoutToRoburforma(config, workout);
      assert.equal(res.success, false);
      assert.equal(bodies.length, 1);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('revokeRoburformaKey (#36)', () => {
  const realFetch = globalThis.fetch;

  it('calls DELETE /api/v1/external/keys/{keyId} with the Bearer key and returns true on 204/404', async () => {
    const calls: { url: string; method: string; auth: string }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      calls.push({ url, method: init.method ?? 'GET', auth: headers.Authorization });
      return new Response(null, { status: calls.length === 1 ? 204 : 404 });
    }) as typeof fetch;
    try {
      assert.equal(
        await revokeRoburformaKey({ baseUrl: '', apiKey: 'hck_1', keyId: 'key_42' }),
        true
      );
      assert.equal(
        await revokeRoburformaKey({ baseUrl: '', apiKey: 'hck_1' }),
        true
      );
      assert.deepEqual(calls, [
        {
          url: 'https://app.roburformaai.app/api/v1/external/keys/key_42',
          method: 'DELETE',
          auth: 'Bearer hck_1',
        },
        {
          url: 'https://app.roburformaai.app/api/v1/external/keys/self',
          method: 'DELETE',
          auth: 'Bearer hck_1',
        },
      ]);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('returns false on network or server errors without throwing', async () => {
    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    try {
      assert.equal(
        await revokeRoburformaKey({ baseUrl: '', apiKey: 'hck_1', keyId: 'key_42' }),
        false
      );
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
