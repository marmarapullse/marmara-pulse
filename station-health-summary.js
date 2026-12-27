'use strict';

const DEFAULT_ARCHIVE_FRESH_MS = 10000;

function summarizeStationFeeds({ liveStations = [], archiveFeeds = [], now = Date.now(), archiveFreshMs = DEFAULT_ARCHIVE_FRESH_MS } = {}) {
  const freshArchiveFeeds = archiveFeeds.filter(feed => {
    if (!feed || !feed.station || !Number.isFinite(Number(feed.lastDataAt))) return false;
    const age = Number(now) - Number(feed.lastDataAt);
    return age >= 0 && age < archiveFreshMs;
  });
  const liveIds = liveStations.map(item => String(item?.station || '').trim()).filter(Boolean);
  const archiveIds = freshArchiveFeeds.map(item => String(item.station || '').trim()).filter(Boolean);
  const activeStations = [...new Set([...liveIds, ...archiveIds])];
  return {
    freshArchiveFeeds,
    freshDataFeedCount: freshArchiveFeeds.length,
    activeStations,
    acceptedStationCount: activeStations.length,
    liveStationCount: liveStations.filter(item => item?.underFiveSeconds === true).length
  };
}

function seedLinkTransportLabel(endpointUrl) {
  const value = String(endpointUrl || '');
  return value.startsWith('seedlink+tcp://')
    ? 'MiniSEED over SeedLink v4 TCP'
    : value.startsWith('seedlink+tls://')
    ? 'MiniSEED over SeedLink v4 TLS/TCP'
    : value.startsWith('wss://')
      ? 'MiniSEED over SeedLink v4 WebSocket'
      : 'MiniSEED over configured SeedLink transport';
}

module.exports = { summarizeStationFeeds, seedLinkTransportLabel, DEFAULT_ARCHIVE_FRESH_MS };
