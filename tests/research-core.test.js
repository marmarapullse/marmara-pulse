'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../research-core');

test('AFAD CSV rows normalize, keep depth optional, and apply no depth filtering', () => {
  const rows = core.parseCsv(
    'EventID,Date,Latitude,Longitude,Depth,Type,Magnitude,Location\n' +
    'A-1,2011-01-02T03:04:05,40.5,29.2,8.1,ML,2.4,Izmit\n' +
    'A-2,2012-02-03T04:05:06,40.6,29.3,,ML,1.9,Duzce',
    'AFAD'
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].magnitude, 2.4);
  assert.equal(rows[1].depth, null);
  assert.equal(rows[0].source, 'AFAD');
});

test('GeoJSON uses longitude then latitude', () => {
  const rows = core.parseGeoJson({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [29.2, 40.5, 7] },
      properties: { Date: '2020-01-01T00:00:00Z', Magnitude: '3.1', EventID: 'G1' } }]
  }, 'AFAD');
  assert.equal(rows[0].latitude, 40.5);
  assert.equal(rows[0].longitude, 29.2);
});

test('Nordic S-file type-1 header is parsed', () => {
  const header = Array(80).fill(' ');
  const put = (start, end, value) => { const s = String(value); for (let i = 0; i < s.length; i++) header[start + i] = s[i]; };
  put(1, 5, '2015'); put(6, 8, '06'); put(8, 10, '12');
  put(11, 13, '14'); put(13, 15, '35'); put(16, 20, '12.3');
  put(23, 30, '40.500'); put(30, 38, '29.250'); put(38, 43, '10.0');
  put(56, 59, '3.2'); put(59, 60, 'L'); put(79, 80, '1');
  const rows = core.parseNordic(header.join('\n'), 'AFAD');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].latitude, 40.5);
  assert.equal(rows[0].longitude, 29.25);
  assert.equal(rows[0].magnitude, 3.2);
});

test('duplicate AFAD and Kandilli events are combined without double counting', () => {
  const afad = core.normalizeEvent({ eventID: '42', date: '2024-01-01T00:00:00Z', latitude: 40, longitude: 29, magnitude: 2.8 }, 'AFAD');
  const kandilli = core.normalizeEvent({ eventID: '42', date: '2024-01-01T00:00:00Z', latitude: 40, longitude: 29, magnitude: 2.9 }, 'Kandilli');
  const merged = core.mergeEvents([[afad], [kandilli]]);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].sources.sort(), ['AFAD', 'Kandilli']);
});

test('north/south boxes do not silently double count overlapping events', () => {
  const event = { latitude: 40.5, longitude: 29.2 };
  const north = { minLat: 40, maxLat: 41, minLon: 28, maxLon: 30 };
  const south = { minLat: 40.2, maxLat: 40.8, minLon: 28, maxLon: 30 };
  assert.equal(core.classifyEvent(event, north, south), 'overlap');
});

test('b-value is withheld for insufficient sample size', () => {
  const result = core.exploratoryBValue([{ magnitude: 2.1 }], 2.0);
  assert.equal(result.value, null);
});


test('ISF event blocks connect fixed-column origins with magnitude sub-blocks', () => {
  const origin = Array(136).fill(' ');
  const put = (line, start, value) => {
    const text = String(value);
    for (let i = 0; i < text.length; i++) line[start + i] = text[i];
  };
  put(origin, 0, '2020/01/02');
  put(origin, 11, '03:04:05.00');
  put(origin, 36, '40.5000');
  put(origin, 45, '29.2500');
  put(origin, 71, '10.0');
  put(origin, 128, 'ORG0001');
  const magnitude = Array(38).fill(' ');
  put(magnitude, 0, 'ML');
  put(magnitude, 6, '3.2');
  put(magnitude, 30, 'ORG0001');
  const bulletin = [
    'Event 12345 Marmara',
    'Origin Sub-block',
    origin.join(''),
    'Magnitude Sub-block',
    magnitude.join('')
  ].join('\n');
  const rows = core.parseIsf(bulletin, 'AFAD');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].eventId, '12345');
  assert.equal(rows[0].latitude, 40.5);
  assert.equal(rows[0].longitude, 29.25);
  assert.equal(rows[0].magnitude, 3.2);
});

test('cross-source events within the same origin tolerance merge but same-source nearby events remain separate', () => {
  const afad = core.normalizeEvent({ date: '2024-01-01T00:00:00Z', latitude: 40, longitude: 29, magnitude: 2.8 }, 'AFAD');
  const kandilli = core.normalizeEvent({ date: '2024-01-01T00:00:35Z', latitude: 40.02, longitude: 29.01, magnitude: 2.9 }, 'Kandilli');
  const anotherAfad = core.normalizeEvent({ date: '2024-01-01T00:00:35Z', latitude: 40.02, longitude: 29.01, magnitude: 2.9 }, 'AFAD');
  const merged = core.mergeEvents([[afad, anotherAfad], [kandilli]]);
  assert.equal(merged.length, 2);
  assert.ok(merged.some(event => event.sources.length === 2));
});


test('area-normalized annual event density is computed only for valid study windows', () => {
  const box = { minLat: 40, maxLat: 41, minLon: 28, maxLon: 29 };
  assert.ok(core.boxAreaKm2(box) > 0);
  const event = core.normalizeEvent({ date: '2020-06-01T00:00:00Z', latitude: 40.5, longitude: 28.5, magnitude: 2.4 }, 'AFAD');
  const density = core.annualizedDensity([event], box, '2020-01-01', '2020-12-31');
  assert.ok(Number.isFinite(density));
  assert.ok(density > 0);
  assert.equal(core.boxAreaKm2(null), null);
});
