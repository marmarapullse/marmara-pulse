'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_SEEDLINK_ENDPOINTS, EXPERIMENTAL_TLS_ENDPOINT, EXPERIMENTAL_TCP_ENDPOINT, resolveSeedLinkEndpoints, nextSeedLinkEndpointIndex
} = require('./seedlink-providers');

test('production default uses only the Node-verified EarthScope WSS provider', () => {
  const endpoints = resolveSeedLinkEndpoints({});
  assert.deepEqual(endpoints.map(item => item.name), ['EarthScope SeedLink WSS']);
  assert.deepEqual(endpoints.map(item => item.url), ['wss://rtserve.earthscope.org/seedlink']);
  assert.equal(DEFAULT_SEEDLINK_ENDPOINTS.length, 1);
});

test('TLS/18500 remains opt-in until the Node adapter independently passes the live handshake', () => {
  const defaultEndpoints = resolveSeedLinkEndpoints({});
  const experimental = resolveSeedLinkEndpoints({ SEEDLINK_ENABLE_EXPERIMENTAL_TLS: '1' });
  assert.equal(defaultEndpoints.some(item => item.url === EXPERIMENTAL_TLS_ENDPOINT.url), false);
  assert.equal(experimental.some(item => item.url === EXPERIMENTAL_TLS_ENDPOINT.url), true);
});

test('a configured legacy endpoint remains first and verified EarthScope stays as fallback', () => {
  const endpoints = resolveSeedLinkEndpoints({ SEEDLINK_URL: 'wss://custom.provider.example/seedlink' });
  assert.equal(endpoints.length, 2);
  assert.equal(endpoints[0].name, 'SeedLink · custom.provider.example');
  assert.equal(endpoints[1].name, 'EarthScope SeedLink WSS');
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

test('TCP/18000 remains opt-in until the Node adapter independently passes the live integration', () => {
  const defaults=resolveSeedLinkEndpoints({});
  const experimental=resolveSeedLinkEndpoints({SEEDLINK_ENABLE_EXPERIMENTAL_TCP:'1'});
  assert.equal(defaults.some(item=>item.url===EXPERIMENTAL_TCP_ENDPOINT.url),false);
  assert.equal(experimental.some(item=>item.url===EXPERIMENTAL_TCP_ENDPOINT.url),true);
  assert.equal(experimental.at(-1).name,'EarthScope SeedLink TCP');
});

test('an explicit SeedLink TCP endpoint is labeled as TCP, not WebSocket', () => {
  const endpoints=resolveSeedLinkEndpoints({SEEDLINK_URLS:'seedlink+tcp://rtserve.earthscope.org:18000'});
  assert.deepEqual(endpoints.map(item=>item.name),['EarthScope SeedLink TCP']);
});
