'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {
  REGIONAL_STATIONS, REGIONAL_STATION_IDS, REGIONAL_PROVINCES,
  classifyRegionalStation, regionalStationSnapshot
} = require('./regional-network');

test('regional allowlist contains only the eight KOERI focus stations', () => {
  assert.deepEqual(REGIONAL_PROVINCES, ['Sakarya', 'Düzce', 'Bolu']);
  assert.equal(REGIONAL_STATIONS.length, 8);
  assert.equal(REGIONAL_STATION_IDS.size, 8);
  assert.ok(REGIONAL_STATIONS.every(station => station.network === 'KO' && REGIONAL_STATION_IDS.has(station.id)));
  assert.deepEqual([...new Set(REGIONAL_STATIONS.map(station => station.province))].sort(), ['Bolu', 'Düzce', 'Sakarya']);
  assert.ok(REGIONAL_STATIONS.every(station => station.latitude >= 39 && station.latitude <= 42 && station.longitude >= 30 && station.longitude <= 33));
});

test('regional live state is based on sample timestamp age, not socket connection', () => {
  const now = 1_800_000_000_000;
  assert.equal(classifyRegionalStation(null, now), 'awaiting-data');
  assert.equal(classifyRegionalStation({ sampleEndAt: now - 4900 }, now), 'live');
  assert.equal(classifyRegionalStation({ sampleEndAt: now - 12000 }, now), 'delayed');
  assert.equal(classifyRegionalStation({ sampleEndAt: now - 45000 }, now), 'stale');
  assert.equal(classifyRegionalStation({ sampleEndAt: now - 180000 }, now), 'offline');
  assert.equal(classifyRegionalStation({ sampleEndAt: now + 1000 }, now), 'clock-skew');
});

test('regional status carries measured sample rate, upstream latency and continuity diagnostics', () => {
  const station = REGIONAL_STATIONS[0];
  const now = 1_800_000_000_000;
  const snapshot = regionalStationSnapshot(station, {
    sampleStartAt: now - 6000, sampleEndAt: now - 1000, sampleRate: 100,
    upstreamLatencyMs: 650, processingMs: 35, gapMs: 20, continuityGapCount: 2
  }, now);
  assert.equal(snapshot.status, 'live');
  assert.equal(snapshot.sampleRate, 100);
  assert.equal(snapshot.upstreamLatencyMs, 650);
  assert.equal(snapshot.processingMs, 35);
  assert.equal(snapshot.gapMs, 20);
  assert.equal(snapshot.continuityGapCount, 2);
  assert.equal(regionalStationSnapshot(station, null, now).status, 'awaiting-data');
});

test('browser observatory accepts only calibrated live SeedLink waveforms from the allowlist', () => {
  const js = fs.readFileSync(new URL('./regional-observatory.js', `file://${__filename}`), 'utf8');
  assert.match(js, /message\.source !== 'seedlink'/);
  assert.match(js, /message\.delayed === true/);
  assert.match(js, /message\.calibrated !== true/);
  assert.match(js, /message\.responseCorrected !== true/);
  assert.match(js, /state\.stations\.some\(station => station\.id === stationId\)/);
});


test('raw SeedLink packets are visible separately while calibrated metrics are still missing', () => {
  const station = REGIONAL_STATIONS[0];
  const now = 1_800_000_000_000;
  const snapshot = regionalStationSnapshot(station, null, now, {
    lastRawPacketAt: now - 500, rawPacketCount: 19, lastSequence: '123456'
  });
  assert.equal(snapshot.status, 'awaiting-data');
  assert.equal(snapshot.calibrationState, 'raw-awaiting-calibration');
  assert.equal(snapshot.rawDataAgeMs, 500);
  assert.equal(snapshot.rawPacketCount, 19);
  assert.equal(snapshot.lastRawSequence, '123456');
});
