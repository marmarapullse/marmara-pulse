'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const catalog = require('./research-data-four-provinces.json');
const expected = { Sakarya: 202, Düzce: 273, Bolu: 407, Bilecik: 67 };

test('four-province AFAD archive contains every expected event', () => {
  assert.equal(catalog.events.length, 949);
  assert.equal(catalog.meta.recordCount, 949);
  assert.deepEqual(catalog.meta.provinceCounts, expected);
  const actual = Object.fromEntries(Object.keys(expected).map(p => [p, catalog.events.filter(e => e.province === p).length]));
  assert.deepEqual(actual, expected);
});

test('event identifiers are unique and coordinates and dates are valid', () => {
  const ids = catalog.events.map(e => String(e.eventId || e.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const e of catalog.events) {
    assert.ok(Number.isFinite(e.latitude) && e.latitude >= -90 && e.latitude <= 90);
    assert.ok(Number.isFinite(e.longitude) && e.longitude >= -180 && e.longitude <= 180);
    assert.ok(Number.isFinite(e.magnitude));
    assert.ok(/^\\d{4}-\\d{2}-\\d{2}T/.test(e.time));
    assert.ok(expected[e.province] > 0);
    assert.equal(e.faultBranch, null, 'branch assignment must remain pending until geometry is validated');
  }
});

test('province dashboard JavaScript parses and server exposes its data route', () => {
  const js = fs.readFileSync(path.join(__dirname, 'province-research.js'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.doesNotThrow(() => new vm.Script(js));
  assert.ok(js.includes('/research-data-four-provinces.json'));
  assert.ok(server.includes("'/province-research.html'"));
  assert.ok(server.includes("'/research-data-four-provinces.json'"));
  assert.ok(!server.includes('research-four-province-data.b64'));
});
