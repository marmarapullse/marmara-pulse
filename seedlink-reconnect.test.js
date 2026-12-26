'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_RECONNECT_DELAY_MS,
  MAX_RECONNECT_DELAY_MS,
  nextSeedLinkReconnect
} = require('./seedlink-reconnect');

test('starts with bounded equal-jitter retries and increases the next backoff', () => {
  const early = nextSeedLinkReconnect(DEFAULT_RECONNECT_DELAY_MS, 0);
  const late = nextSeedLinkReconnect(DEFAULT_RECONNECT_DELAY_MS, 1);
  assert.equal(early.delayMs, 2500);
  assert.equal(late.delayMs, 5000);
  assert.equal(early.nextDelayMs, 9000);
  assert.equal(late.nextDelayMs, 9000);
});

test('caps exponential backoff and bounds random jitter', () => {
  const minimum = nextSeedLinkReconnect(MAX_RECONNECT_DELAY_MS, -5);
  const maximum = nextSeedLinkReconnect(MAX_RECONNECT_DELAY_MS * 2, 4);
  assert.equal(minimum.delayMs, 60000);
  assert.equal(maximum.delayMs, 120000);
  assert.equal(maximum.nextDelayMs, MAX_RECONNECT_DELAY_MS);
});

test('recovers safely from invalid delay input', () => {
  const result = nextSeedLinkReconnect(Number.NaN, Number.NaN);
  assert.equal(result.delayMs, 3750);
  assert.equal(result.nextDelayMs, 9000);
});
