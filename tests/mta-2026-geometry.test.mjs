import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, lineStrings, pointToSegmentKm, validateFeatureCollection } from '../scripts/mta-2026-geometry.mjs';

test('reads LineString, MultiLineString and GeometryCollection linework', () => {
  const lines = lineStrings({ type: 'GeometryCollection', geometries: [
    { type: 'LineString', coordinates: [[30,40],[31,41]] },
    { type: 'MultiLineString', coordinates: [[[30,40],[30.1,40.1]], [[31,41],[31.1,41.1]]] }
  ]});
  assert.equal(lines.length, 3);
});

test('nearest point to a segment is measured in kilometres', () => {
  const d = pointToSegmentKm({ lat: 40, lon: 30.5 }, [30,40], [31,40]);
  assert.ok(d < 0.1);
});

test('validates coordinate ranges and counts regional MTA linework', () => {
  const fc = { type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { FAY_ADI: 'Test Fay', FAY_TIPI: 2, AKTIVITE: 'OK' }, geometry: { type: 'LineString', coordinates: [[30,40],[31,40]] } },
    { type: 'Feature', properties: { FAY_ADI: 'Invalid' }, geometry: { type: 'LineString', coordinates: [[200,40],[201,40]] } }
  ]};
  const { stats, regionSegments } = validateFeatureCollection(fc);
  assert.equal(stats.featureCount, 2);
  assert.equal(stats.regionFeatureCount, 1);
  assert.equal(stats.invalidCoordinateCount, 2);
  assert.ok(regionSegments.length > 0);
});

test('only Sakarya, Düzce and Bolu events enter the geometry comparison', () => {
  const fc = { type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { FAY_ADI: 'Test Fay', FAY_TIPI: 1 }, geometry: { type: 'LineString', coordinates: [[30,40],[31,40]] } }
  ]};
  const events = [
    { id: '1', province: 'Sakarya', latitude: 40.5, longitude: 30.5 },
    { id: '2', province: 'Düzce', latitude: 40.8, longitude: 31.1 },
    { id: '3', province: 'Bilecik', latitude: 40.1, longitude: 30.0 }
  ];
  const report = buildReport(fc, events, Buffer.from('test'));
  assert.equal(report.eventProximity.eventCount, 2);
  assert.equal(report.interpretation.branchAssignment, 'not_auto_assigned');
});
