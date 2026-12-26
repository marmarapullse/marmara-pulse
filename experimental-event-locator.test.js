'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { locateExperimentalEvent, haversineKm } = require('./experimental-event-locator');

const now = 2_000_000_000_000;
const trueEvent = { latitude: 40.65, longitude: 31.12, depthKm: 8, originTimeMs: now - 30000 };
const stationCoords = [
  ['KO.SAUV', 40.74, 30.33],
  ['KO.UVEZ', 40.90, 30.90],
  ['KO.BOLI', 40.72, 31.51],
  ['KO.GERE', 40.80, 32.21],
  ['KO.GOYN', 40.39, 30.78]
];
function syntheticPicks() {
  return stationCoords.map(([stationId, latitude, longitude]) => {
    const distance = haversineKm(latitude, longitude, trueEvent.latitude, trueEvent.longitude);
    const arrivalTimeMs = trueEvent.originTimeMs + Math.sqrt(distance ** 2 + trueEvent.depthKm ** 2) / 6 * 1000;
    return {
      stationId, latitude, longitude, arrivalTimeMs,
      phase: 'P', phaseConfirmed: true, validated: true, source: 'seedlink',
      uncertaintyMs: 100, sampleAgeMs: 1500
    };
  });
}
const options = {
  now,
  velocityModel: { vpKmPerSec: 6, label: 'synthetic-only test model' },
  searchBounds: {
    minLatitude: 40.55, maxLatitude: 40.75,
    minLongitude: 31.02, maxLongitude: 31.22,
    minDepthKm: 2, maxDepthKm: 14,
    latitudeStepDeg: 0.005, longitudeStepDeg: 0.005, depthStepKm: 1
  }
};

test('requires at least four distinct independently validated P picks', () => {
  const result = locateExperimentalEvent(syntheticPicks().slice(0, 3), options);
  assert.equal(result.accepted, false);
  assert.equal(result.reason, 'insufficient-distinct-stations');
  assert.equal(result.warningEligible, false);
});

test('rejects candidate picks and archive picks before any location search', () => {
  const picks = syntheticPicks();
  assert.throws(() => locateExperimentalEvent(picks.map((pick, i) => i ? pick : { ...pick, phaseConfirmed: false }), options), /independently validated/);
  assert.throws(() => locateExperimentalEvent(picks.map((pick, i) => i ? pick : { ...pick, source: 'fdsn-archive' }), options), /not accepted as live/);
});

test('explicit synthetic velocity model recovers a coarse event location without enabling warnings', () => {
  const result = locateExperimentalEvent(syntheticPicks(), options);
  assert.equal(result.accepted, true);
  assert.ok(Math.abs(result.latitude - trueEvent.latitude) < 0.02);
  assert.ok(Math.abs(result.longitude - trueEvent.longitude) < 0.02);
  assert.ok(Math.abs(result.originTimeMs - trueEvent.originTimeMs) < 250);
  assert.equal(result.locationConfirmed, false);
  assert.equal(result.warningEligible, false);
});

test('requires an explicit velocity model and valid station geometry', () => {
  assert.throws(() => locateExperimentalEvent(syntheticPicks(), { ...options, velocityModel: null }), /explicit regional velocity model/);
  const sameArea = syntheticPicks().map((pick, i) => ({ ...pick, latitude: 40 + i * 0.0001, longitude: 31 + i * 0.0001 }));
  const result = locateExperimentalEvent(sameArea, options);
  assert.equal(result.accepted, false);
  assert.equal(result.reason, 'insufficient-station-geometry');
});
