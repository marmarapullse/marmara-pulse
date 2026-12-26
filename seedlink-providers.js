'use strict';

const DEFAULT_SEEDLINK_ENDPOINTS = Object.freeze([
  // Directly verified: EarthScope v4 WSS advertises KO.MDUB and delivers live MiniSEED.
  Object.freeze({ name: 'EarthScope SeedLink WSS', url: 'wss://rtserve.earthscope.org/seedlink' }),
  // Independently verified SeedLink v4 over TLS/TCP. Used only after WSS reconnect/failure.
  Object.freeze({ name: 'EarthScope SeedLink TLS', url: 'seedlink+tls://rtserve.earthscope.org:18500' })
]);

function labelForSeedLinkUrl(url) {
  let hostname = '';
  try { hostname = new URL(url).hostname.toLowerCase(); }
  catch { throw new Error('SeedLink endpoint URL geçersiz: ' + url); }
  if (hostname.includes('orfeus')) return 'ORFEUS public SeedLink';
  if (url.startsWith('seedlink+tls://') && (hostname.includes('earthscope') || hostname.includes('iris'))) return 'EarthScope SeedLink TLS';
  if (hostname.includes('earthscope') || hostname.includes('iris')) return 'EarthScope SeedLink WSS';
  return 'SeedLink · ' + hostname;
}

function resolveSeedLinkEndpoints(env = process.env) {
  const explicitList = String(env.SEEDLINK_URLS || '').split(',').map(value => value.trim()).filter(Boolean);
  const explicitPrimary = String(env.SEEDLINK_URL || '').trim();
  const candidates = explicitList.length
    ? explicitList
    : [explicitPrimary, ...DEFAULT_SEEDLINK_ENDPOINTS.map(item => item.url)].filter(Boolean);
  const seen = new Set();
  const endpoints = [];
  for (const url of candidates) {
    if (seen.has(url)) continue;
    seen.add(url);
    endpoints.push(Object.freeze({ name: labelForSeedLinkUrl(url), url }));
  }
  if (!endpoints.length) throw new Error('En az bir SeedLink endpoint tanımlanmalıdır.');
  return Object.freeze(endpoints);
}

function nextSeedLinkEndpointIndex(index, count) {
  if (!Number.isInteger(count) || count < 1) return 0;
  return ((Number(index) || 0) + 1) % count;
}

module.exports = {
  DEFAULT_SEEDLINK_ENDPOINTS,
  resolveSeedLinkEndpoints,
  nextSeedLinkEndpointIndex
};
