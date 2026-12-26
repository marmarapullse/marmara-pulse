'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateStationSoak } = require('./station-soak-evaluator');

function baseReport() {
  return {
    pollCount: 720,
    failedPolls: 2,
    plannedDurationMs: 3_600_000,
    actualDurationMs: 3_600_000,
    stations: Object.fromEntries(['KO.MDUB', 'KO.SAUV', 'KO.UVEZ', 'KO.BOLI'].map(id => [id, {
      observations: 720, advancedSamples: 719, livePolls: 715,
      livePollRatio: 715 / 720, gapEvents: 0, maxReportedGapMs: 0
    }]))
  };
}

test('passes only when polling, run duration and live sample continuity meet criteria', () => {
  const result = evaluateStationSoak(baseReport());
  assert.equal(result.passed, true);
  assert.deepEqual(result.passingFreshStations, ['KO.MDUB', 'KO.SAUV', 'KO.UVEZ', 'KO.BOLI']);
  assert.equal(result.requirements.minFreshStations, 4);
  assert.equal(result.attemptedPolls, 722);
});

test('fails if fewer than four regional stations remain fresh', () => {
  const report = baseReport();
  delete report.stations['KO.BOLI'];
  const result = evaluateStationSoak(report);
  assert.equal(result.passed, false);
  assert.equal(result.requirements.minFreshStations, 4);
  assert.equal(result.checks[2].observed, 3);
});

test('fails if the provider has a high stale/delayed ratio', () => {
  const report = baseReport();
  report.stations['KO.MDUB'].livePollRatio = 0.5;
  const result = evaluateStationSoak(report);
  assert.equal(result.passed, false);
  assert.equal(result.checks[2].passed, false);
});

test('fails on recorded continuity gaps even when samples keep advancing', () => {
  const report = baseReport();
  report.stations['KO.MDUB'].gapEvents = 1;
  report.stations['KO.MDUB'].maxReportedGapMs = 2500;
  const result = evaluateStationSoak(report);
  assert.equal(result.passed, false);
  assert.deepEqual(result.passingFreshStations, ['KO.SAUV', 'KO.UVEZ', 'KO.BOLI']);
});

test('fails when the polling success rate or soak duration is insufficient', () => {
  const report = baseReport();
  report.failedPolls = 100;
  report.actualDurationMs = 1_000_000;
  const result = evaluateStationSoak(report);
  assert.equal(result.passed, false);
  assert.equal(result.checks[0].passed, false);
  assert.equal(result.checks[1].passed, false);
});
