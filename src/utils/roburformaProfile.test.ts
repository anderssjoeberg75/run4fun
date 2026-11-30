import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoburformaBody } from './roburformaProfile';

const NOW = new Date('2026-11-30T12:00:00Z');

describe('parseRoburformaBody', () => {
  it('reads weight and age from the profile', () => {
    assert.deepEqual(
      parseRoburformaBody({ status: 'success', profile: { weight_kg: 72.4, age: 49 } }, NOW),
      { weightKg: 72.4, age: 49 }
    );
  });

  it('works out the age from the birth date when age is missing', () => {
    assert.deepEqual(
      parseRoburformaBody({ profile: { weight_kg: '80', birth_date: '1977-12-15' } }, NOW),
      { weightKg: 80, age: 48 }
    );
    assert.equal(parseRoburformaBody({ profile: { birth_date: '1977-11-30' } }, NOW)?.age, 49);
  });

  it('ignores missing, empty and implausible values', () => {
    assert.deepEqual(parseRoburformaBody({ profile: { weight_kg: null, age: '' } }, NOW), {
      weightKg: null,
      age: null,
    });
    assert.deepEqual(parseRoburformaBody({ profile: { weight_kg: 5, age: 300 } }, NOW), {
      weightKg: null,
      age: null,
    });
  });

  it('returns null for an unexpected response', () => {
    assert.equal(parseRoburformaBody(null, NOW), null);
    assert.equal(parseRoburformaBody({ status: 'success' }, NOW), null);
  });
});
