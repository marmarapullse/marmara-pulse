'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const source = fs.readFileSync(new URL('./station-soak-test.js', `file://${__filename}`), 'utf8');

test('60-minute station soak test checks the regional endpoint and records sample progression', () => {
  assert.match(source, /\/regional-stations/);
  assert.match(source, /lastSampleAt/);
  assert.match(source, /longestAdvanceGapMs/);
  assert.match(source, /longestSampleGapMs/);
  assert.match(source, /duplicateSamplePolls/);
  assert.match(source, /livePollRatio/);
  assert.match(source, /OUTPUT_FILE/);
  assert.match(source, /DURATION_MINUTES\s*\|\|\s*60/);
});
