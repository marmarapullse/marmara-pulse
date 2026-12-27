'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeStationFeeds, seedLinkTransportLabel } = require('./station-health-summary');

test('live and archive versions of the same station count only once', () => {
  const result = summarizeStationFeeds({
    now: 10000,
    liveStations: [{ station: 'KO.MDUB', underFiveSeconds: true }],
    archiveFeeds: [
      { station: 'KO.MDUB', lastDataAt: 9500 },
      { station: 'KO.SAUV', lastDataAt: 9600 }
    ]
  });
  assert.deepEqual(result.activeStations, ['KO.MDUB', 'KO.SAUV']);
  assert.equal(result.acceptedStationCount, 2);
  assert.equal(result.freshDataFeedCount, 2);
  assert.equal(result.liveStationCount, 1);
});

test('future, stale and malformed archive feeds are excluded', () => {
  const result = summarizeStationFeeds({
    now: 10000,
    liveStations: [],
    archiveFeeds: [
      { station: 'KO.MDUB', lastDataAt: 10001 },
      { station: 'KO.SAUV', lastDataAt: -1 },
      { station: '', lastDataAt: 9900 },
      { station: 'KO.BOLI', lastDataAt: 9999 }
    ]
  });
  assert.deepEqual(result.activeStations, ['KO.BOLI']);
  assert.equal(result.acceptedStationCount, 1);
  assert.equal(result.freshDataFeedCount, 1);
});

test('SeedLink health reports the actual configured transport', () => {
  assert.equal(seedLinkTransportLabel('wss://rtserve.earthscope.org/seedlink'), 'MiniSEED over SeedLink v4 WebSocket');
  assert.equal(seedLinkTransportLabel('seedlink+tls://rtserve.earthscope.org:18500'), 'MiniSEED over SeedLink v4 TLS/TCP');
  assert.equal(seedLinkTransportLabel('seedlink+tcp://rtserve.earthscope.org:18000'), 'MiniSEED over SeedLink v4 TCP');
  assert.match(seedLinkTransportLabel('tcp://other.example:18000'), /configured SeedLink transport/);
});
