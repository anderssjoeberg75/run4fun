import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { hmacSha256Hex } from './hmac';

describe('hmacSha256Hex', () => {
  it('matches Node crypto for short, long and unicode input', () => {
    const cases: [string, string][] = [
      ['key', 'The quick brown fox jumps over the lazy dog'],
      ['', ''],
      ['k'.repeat(100), 'x'.repeat(1000)],
      ['hemlighet-åäö', '{"event":"workout.completed","title":"Morgonlöpning 🏃"}'],
    ];
    for (const [secret, msg] of cases) {
      assert.equal(hmacSha256Hex(secret, msg), createHmac('sha256', secret).update(msg).digest('hex'));
    }
  });
});
