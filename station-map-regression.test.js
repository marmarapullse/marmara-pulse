'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(__dirname, 'pulse-v2.js'), 'utf8');

test('Leaflet script is ordered before app code', () => {
  const leaflet = html.indexOf('leaflet.js');
  const app = html.indexOf('/pulse-v2.js?v=6');
  assert.ok(leaflet >= 0 && app > leaflet);
});

test('station map reuses one renderer rather than allocating one per station', () => {
  const start = js.indexOf('function renderStationMap(){');
  const end = js.indexOf('function drawHistoryChart(', start);
  const block = js.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /state\.stationRenderer=L\.canvas/);
  assert.doesNotMatch(block, /renderer:L\.canvas\(\)/);
});

test('station map does not reset the viewport on every health refresh', () => {
  const start = js.indexOf('function renderStationMap(){');
  const end = js.indexOf('function drawHistoryChart(', start);
  const block = js.slice(start, end);
  assert.match(block, /!state\.stationMapFitted/);
  assert.match(block, /state\.stationMapFitted=true/);
});

test('missing Leaflet runtime cannot create an endless retry timer', () => {
  assert.match(js, /mapInitAttempts\+\+<20/);
});
