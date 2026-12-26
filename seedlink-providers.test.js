'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_SEEDLINK_ENDPOINTS, resolveSeedLinkEndpoints, nextSeedLinkEndpointIndex
} = require('./seedlink-providers');

test('default regional providers try ORFEUS live SeedLink then EarthScope WSS', () => {
  const endpoints = resolveSeedLinkEndpoints({});
  assert.deepEqual(endpoints.map(item => item.name), ['ORFEUS public SeedLink', 'EarthScope SeedLink']);
  assert.equal(endpoints[0].url, 'wss://eida.orfeus-eu.org:18000');
  assert.equal(endpoints[1].url, 'wss://rtserve.earthscope.org/seedlink');
  assert.equal(DEFAULT_SEEDLINK_ENDPOINTS.length, 2);
});

test('a configured legacy endpoint remains first while the other public provider is available as fallback', () => {
  const endpoints = resolveSeedLinkEndpoints({ SEEDLINK_URL: 'wss://rtserve.earthscope.org/seedlink' });
  assert.equal(endpoints.length, 2);
  assert.equal(endpoints[0].name, 'EarthScope SeedLink');
  assert.equal(endpoints[1].name, 'ORFEUS public SeedLink');
});

test('an explicit endpoint list overrides defaults and removes duplicates', () => {
  const endpoints = resolveSeedLinkEndpoints({
    SEEDLINK_URL: 'wss://unused.example/seedlink',
    SEEDLINK_URLS: 'wss://eida.orfeus-eu.org:18000, wss://rtserve.earthscope.org/seedlink, wss://eida.orfeus-eu.org:18000'
  });
  assert.deepEqual(endpoints.map(item => item.url), [
    'wss://eida.orfeus-eu.org:18000',
    'wss://rtserve.earthscope.org/seedlink'
  ]);
});

test('provider fallback index cycles safely', () => {
  assert.equal(nextSeedLinkEndpointIndex(0, 2), 1);
  assert.equal(nextSeedLinkEndpointIndex(1, 2), 0);
  assert.equal(nextSeedLinkEndpointIndex(12, 0), 0);
});
