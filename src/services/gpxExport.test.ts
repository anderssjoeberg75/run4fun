import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { gpxFileName } from './gpxExport';

describe('gpxFileName', () => {
  it('keeps Swedish letters and appends the workout date', () => {
    assert.equal(
      gpxFileName({ title: 'Morgonlöpning på Djurgården', startedAt: '2026-12-01T07:00:00.000Z' }),
      'Morgonlöpning på Djurgården-2026-12-01.gpx'
    );
  });

  it('strips path traversal and unsafe characters', () => {
    const name = gpxFileName({ title: '../../etc/passwd?*', startedAt: '2026-12-01T07:00:00.000Z' });
    assert.ok(!name.includes('/'));
    assert.ok(!name.includes('..'));
    assert.ok(name.endsWith('.gpx'));
  });

  it('falls back to run4fun when title has no safe characters', () => {
    assert.equal(
      gpxFileName({ title: '///...', startedAt: '2026-12-01T07:00:00.000Z' }),
      'run4fun-2026-12-01.gpx'
    );
  });
});
