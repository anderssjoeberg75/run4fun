import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  effectiveHeartRateProfile,
  estimateMaxHr,
  karvonenZones,
  localHeartRateProfile,
  parseRoburformaZones,
} from './heartRateZones';

describe('karvonenZones', () => {
  it('matches RoburformaAI for max 190 / resting 50', () => {
    assert.deepEqual(karvonenZones(190, 50), [
      { zone: 1, bpmLow: 120, bpmHigh: 134 },
      { zone: 2, bpmLow: 134, bpmHigh: 148 },
      { zone: 3, bpmLow: 148, bpmHigh: 162 },
      { zone: 4, bpmLow: 162, bpmHigh: 176 },
      { zone: 5, bpmLow: 176, bpmHigh: 190 },
    ]);
  });
});

describe('estimateMaxHr', () => {
  it('uses Tanaka 208 - 0.7 x age', () => {
    assert.equal(estimateMaxHr(40), 180);
  });
});

describe('localHeartRateProfile', () => {
  it('uses the entered max and resting heart rate', () => {
    const p = localHeartRateProfile({ age: 40, maxHeartRate: 190, restingHeartRate: 50 });
    assert.equal(p?.maxHr, 190);
    assert.equal(p?.maxSource, 'user');
    assert.equal(p?.source, 'local');
    assert.equal(p?.zones[1].bpmLow, 134);
  });

  it('estimates max HR from age and defaults resting HR to 60', () => {
    const p = localHeartRateProfile({ age: 40, maxHeartRate: null, restingHeartRate: null });
    assert.equal(p?.maxHr, 180);
    assert.equal(p?.restingHr, 60);
    assert.equal(p?.maxSource, 'formula');
  });

  it('is null without max HR and age', () => {
    assert.equal(localHeartRateProfile({ age: null, maxHeartRate: null, restingHeartRate: 55 }), null);
  });
});

describe('parseRoburformaZones', () => {
  const response = {
    status: 'success',
    model: 'lthr',
    max_hr: 188,
    resting_hr: 48,
    max_source: 'measured',
    zones: [1, 2, 3, 4, 5].map((zone) => ({ zone, bpm_low: 100 + zone * 10, bpm_high: 110 + zone * 10 })),
  };

  it('parses the heart-rate-zones response', () => {
    const p = parseRoburformaZones(response);
    assert.equal(p?.source, 'roburforma');
    assert.equal(p?.model, 'lthr');
    assert.equal(p?.maxHr, 188);
    assert.equal(p?.restingHr, 48);
    assert.equal(p?.maxSource, 'measured');
    assert.deepEqual(p?.zones[0], { zone: 1, bpmLow: 110, bpmHigh: 120 });
  });

  it('returns null when RoburformaAI has no zones or the data is malformed', () => {
    assert.equal(parseRoburformaZones({ status: 'success', zones: null, max_hr: null }), null);
    assert.equal(parseRoburformaZones({ ...response, zones: response.zones.slice(0, 4) }), null);
    assert.equal(parseRoburformaZones({ ...response, zones: [{ zone: 1 }, ...response.zones.slice(1)] }), null);
    assert.equal(parseRoburformaZones(null), null);
  });
});

describe('effectiveHeartRateProfile', () => {
  const roburforma = parseRoburformaZones({
    max_hr: 188,
    resting_hr: 48,
    zones: [1, 2, 3, 4, 5].map((zone) => ({ zone, bpm_low: 100 + zone * 10, bpm_high: 110 + zone * 10 })),
  });
  const profile = { age: 40, maxHeartRate: 190, restingHeartRate: 50, roburformaHeartRate: roburforma };

  it('prefers RoburformaAI zones when signed in', () => {
    assert.equal(effectiveHeartRateProfile(profile, true)?.source, 'roburforma');
  });

  it('uses the local profile when signed out or RoburformaAI has no zones', () => {
    assert.equal(effectiveHeartRateProfile(profile, false)?.source, 'local');
    assert.equal(effectiveHeartRateProfile({ ...profile, roburformaHeartRate: null }, true)?.maxHr, 190);
  });
});
