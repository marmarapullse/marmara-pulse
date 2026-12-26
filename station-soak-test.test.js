'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const source = fs.readFileSync(new URL('./station-soak-test.js', `file://${__filename}`), 'utf8');

test('60-minute station soak test checks the regional endpoint and records sample progression', () => {
  assert.match(source, /\/regional-stations/);
  assert.match(source, /lastSampleAt/);
  assert.match(source, /longestAdvanceObservationGapMs/);
  assert.match(source, /maxReportedGapMs/);
  assert.match(source, /duplicateSamplePolls/);
  assert.match(source, /livePollRatio/);
  assert.match(source, /OUTPUT_FILE/);
  assert.match(source, /parsedBaseUrl\.protocol !== 'https:'/);
  assert.match(source, /evaluateStationSoak/);
  assert.match(source, /report\.summary\.passed/);
  assert.match(source, /if \(!report\.summary\.passed\) process\.exitCode = 1/);
  assert.match(source, /MIN_FRESH_STATIONS/);
  assert.match(source, /DURATION_MINUTES\s*\|\|\s*60/);
});
