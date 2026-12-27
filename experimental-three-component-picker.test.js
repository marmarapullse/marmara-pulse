'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { synchronizeThreeComponents, pickThreeComponentOnset } = require('./experimental-three-component-picker');

function makeRecords({ now = 2000000000000, rate = 100, onsetSeconds = 3, signalAmplitude = 0.02, samples = 600 } = {}) {
  const rng = (() => { let state = 23; return () => { state = (1664525 * state + 1013904223) >>> 0; return state / 0x100000000 - 0.5; }; })();
  const start = now - samples / rate * 1000;
  const arrays = { E: [], N: [], Z: [] };
  for (let i = 0; i < samples; i++) {
    const t = i / rate;
    const pulse = t >= onsetSeconds ? signalAmplitude * Math.sin(2 * Math.PI * 8 * (t - onsetSeconds)) : 0;
    arrays.E.push(rng() * 0.0002 + pulse * 0.7);
    arrays.N.push(rng() * 0.0002 + pulse * 0.5);
    arrays.Z.push(rng() * 0.0002 + pulse);
  }
  return ['E', 'N', 'Z'].map(component => ({
    network: 'KO', station: 'MDUB', channel: 'HH' + component,
    timestamp: start, sampleRate: rate, unit: 'm/s2',
    calibrated: true, responseCorrected: true, samples: arrays[component]
  }));
}

test('synchronizes the three calibrated physical components of one station', () => {
  const records = makeRecords();
  const synced = synchronizeThreeComponents(records, { now: 2000000000000, maxAgeMs: 5000 });
  assert.equal(synced.stationId, 'KO.MDUB');
  assert.equal(synced.sampleRate, 100);
  assert.equal(synced.sampleCount, 600);
  assert.equal(synced.vectorMagnitude.length, 600);
});

test('rejects mixed stations, inconsistent sample rates and raw counts while aligning fractional start offsets', () => {
  const records = makeRecords();
  assert.throws(() => synchronizeThreeComponents([
    records[0], records[1], { ...records[2], station: 'SAUV' }
  ], { now: 2000000000000 }), /same station/);
  const aligned = synchronizeThreeComponents([
    records[0], records[1], { ...records[2], timestamp: records[2].timestamp + 6 }
  ], { now: 2000000000000 });
  assert.equal(aligned.timestamp, records[2].timestamp + 6);
  assert.ok(aligned.sampleCount < records[0].samples.length);
  assert.throws(() => synchronizeThreeComponents([
    records[0], records[1], { ...records[2], sampleRate: 50, samples: records[2].samples.slice(0, 300) }
  ], { now: 2000000000000 }), /same sample rate/);
  assert.throws(() => synchronizeThreeComponents([
    records[0], records[1], { ...records[2], unit: 'counts', calibrated: false }
  ], { now: 2000000000000 }), /response-corrected/);
});

test('AIC research picker locates a synthetic onset but never labels it as a confirmed P phase', () => {
  const records = makeRecords({ onsetSeconds: 3.0 });
  const result = pickThreeComponentOnset(records, { now: 2000000000000, maxAgeMs: 5000, minimumSnr: 2 });
  assert.equal(result.accepted, true);
  assert.ok(Math.abs(result.timestamp - (records[0].timestamp + 3000)) < 250);
  assert.equal(result.phase, null);
  assert.equal(result.phaseConfirmed, false);
  assert.equal(result.validatedPhase, false);
  assert.equal(result.warningEligible, false);
});

test('weak signal contrast remains a rejected onset candidate', () => {
  const records = makeRecords({ signalAmplitude: 0.00001 });
  const result = pickThreeComponentOnset(records, { now: 2000000000000, maxAgeMs: 5000, minimumSnr: 2 });
  assert.equal(result.accepted, false);
  assert.equal(result.reason, 'insufficient-signal-contrast');
});

test('aligns component windows with different lengths and sub-half-sample start skew', () => {
  const records = makeRecords();
  records[0] = { ...records[0], timestamp: records[0].timestamp - 2, samples: records[0].samples.slice(0, 580) };
  records[1] = { ...records[1], timestamp: records[1].timestamp + 1, samples: records[1].samples.slice(0, 590) };
  const aligned = synchronizeThreeComponents(records, { now: 2000000000000, maxAgeMs: 5000 });
  assert.equal(aligned.sampleCount, 579);
  assert.equal(aligned.timestamp, records[1].timestamp);
  assert.equal(aligned.vectorMagnitude.length, 579);
});
