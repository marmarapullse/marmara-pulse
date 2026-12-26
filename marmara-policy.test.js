'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { MARMARA_BOUNDS, assessStationData, isWithinMarmara, turkeyDayStartUtc } = require('./marmara-policy');

test('Marmara catalogue bounds include Marmara coast and nearby cities but exclude distant Turkey', () => {
  assert.equal(isWithinMarmara(40.98, 28.72), true);
  assert.equal(isWithinMarmara(40.78, 30.40), true);
  assert.equal(require('./marmara-policy').isWithinMarmaraNearbyArea(40.84, 31.15), true);
  assert.equal(isWithinMarmara(40.84, 31.15), false);
  assert.equal(isWithinMarmara(38.42, 27.14), false);
  assert.equal(isWithinMarmara(39.2, 35.0), false);
  assert.equal(MARMARA_BOUNDS.maxLon, 30.7);
});

test('Marmara stations accept data up to but not including 10 seconds', () => {
  assert.equal(assessStationData({ lat: 40.9, lon: 29.0 }, 5000).tier, 'fast');
  assert.equal(assessStationData({ lat: 40.9, lon: 29.0 }, 5001).tier, 'secondary');
  assert.equal(assessStationData({ lat: 40.9, lon: 29.0 }, 9999).accepted, true);
  assert.equal(assessStationData({ lat: 40.9, lon: 29.0 }, 10000).accepted, false);
});

test('stations outside Marmara are admitted only at five seconds or faster', () => {
  assert.equal(assessStationData({ lat: 40.8, lon: 31.2 }, 5000).accepted, true);
  assert.equal(assessStationData({ lat: 40.8, lon: 31.2 }, 5001).reason, 'outside-marmara-not-fast-enough');
});

test('invalid and future timestamps are rejected', () => {
  assert.equal(assessStationData({ lat: 40.8, lon: 29.0 }, -1).accepted, false);
  assert.equal(assessStationData({ lat: NaN, lon: 29.0 }, 1000).accepted, false);
});


test('delayed archive admission accepts only the two approved KOERI stations up to five minutes', () => {
  const { assessArchiveStationData, ARCHIVE_MAX_AGE_MS } = require('./marmara-policy');
  const goyn = { network: 'KO', code: 'GOYN', lat: 40.3922, lon: 30.7786 };
  const uvez = { network: 'KO', code: 'UVEZ', lat: 40.9040, lon: 30.9032 };
  assert.equal(assessArchiveStationData(goyn, 20000).accepted, true);
  assert.equal(assessArchiveStationData(goyn, ARCHIVE_MAX_AGE_MS).tier, 'archive-delayed');
  assert.equal(assessArchiveStationData(uvez, 60000).accepted, true);
  assert.equal(assessArchiveStationData(goyn, ARCHIVE_MAX_AGE_MS + 1).reason, 'archive-data-too-old');
});

test('delayed archive admission rejects unapproved stations and coordinates outside the focus area', () => {
  const { assessArchiveStationData } = require('./marmara-policy');
  assert.equal(assessArchiveStationData({ network: 'KO', code: 'SPNC', lat: 40.7, lon: 30.2 }, 20000).reason, 'archive-station-not-allowlisted');
  assert.equal(assessArchiveStationData({ network: 'KO', code: 'GOYN', lat: 38.4, lon: 27.1 }, 20000).reason, 'archive-outside-focus-area');
  assert.equal(assessArchiveStationData({ network: 'KO', code: 'GOYN', lat: NaN, lon: 30.7 }, 20000).accepted, false);
});

test('Turkey-local calendar midnight is converted to UTC for AFAD daily catalogue backfill', () => {
  const now = Date.parse('2026-12-12T20:00:00.000Z'); // 23:00 in Turkey
  assert.equal(turkeyDayStartUtc(now), '2026-12-11T21:00:00');
});


test('SeedLink subscriptions are selected from active FDSN stations inside Marmara and sorted near the sea', () => {
  const rows = [
    'KO|IST1|40.95|29.10|25|Istanbul|2020-01-01T00:00:00|',
    'KO|SAK1|40.80|30.40|20|Sakarya|2020-01-01T00:00:00|',
    'KO|DUZ1|40.84|31.15|15|Duzce|2020-01-01T00:00:00|',
    'KO|IZM1|38.42|27.14|10|Izmir|2020-01-01T00:00:00|',
    'GF|MARM|40.90|29.00|10|Other network|2020-01-01T00:00:00|',
    'KO|OLD1|40.90|29.00|10|Closed|2020-01-01T00:00:00|2020-01-02T00:00:00'
  ].join('\n');
  const stations = require('./marmara-policy').parseMarmaraStationInventory(rows, ['KO'], Date.parse('2026-12-12T00:00:00Z'), 10);
  assert.deepEqual(stations.map(x => x.id), ['KO.IST1', 'KO.SAK1', 'KO.DUZ1']);
});
