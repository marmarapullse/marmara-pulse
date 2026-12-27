'use strict';

const DEFAULT_SEEDLINK_ENDPOINTS = Object.freeze([
  // Directly verified in Node: EarthScope v4 WSS advertises KO.MDUB and delivers live frames.
  Object.freeze({ name: 'EarthScope SeedLink WSS', url: 'wss://rtserve.earthscope.org/seedlink' }),
  // ORFEUS publishes a separate public real-time SeedLink service; probe its WSS and native TCP interfaces.
  Object.freeze({ name: 'ORFEUS public SeedLink', url: 'wss://eida.orfeus-eu.org:18000' })
]);

// The TLS/18500 route is proven with the official EarthScope Python client,
// but the Node TLS transport currently fails to complete the same HELLO exchange.
// Keep it opt-in until Node-side handshake and packet capture pass independently.
const EXPERIMENTAL_TLS_ENDPOINT = Object.freeze({
  name: 'EarthScope SeedLink TLS (experimental)',
  url: 'seedlink+tls://rtserve.earthscope.org:18500'
});

// Official EarthScope client verifies TCP/18000 with real KO.MDUB MiniSEED.
// Keep Node's plain-TCP adapter opt-in until its own three-component pipeline passes.
const EXPERIMENTAL_TCP_ENDPOINT = Object.freeze({
  name: 'EarthScope SeedLink TCP (experimental)',
  url: 'seedlink+tcp://rtserve.earthscope.org:18000'
});

function labelForSeedLinkUrl(url) {
  let hostname = '';
  try { hostname = new URL(url).hostname.toLowerCase(); }
  catch { throw new Error('SeedLink endpoint URL geçersiz: ' + url); }
  if (hostname.includes('orfeus')) return 'ORFEUS public SeedLink';
  if (url.startsWith('seedlink+tcp://') && (hostname.includes('earthscope') || hostname.includes('iris'))) return 'EarthScope SeedLink TCP';
  if (url.startsWith('seedlink+tls://') && (hostname.includes('earthscope') || hostname.includes('iris'))) return 'EarthScope SeedLink TLS';
  if (hostname.includes('earthscope') || hostname.includes('iris')) return 'EarthScope SeedLink WSS';
  return 'SeedLink · ' + hostname;
}

function resolveSeedLinkEndpoints(env = process.env) {
  const explicitList = String(env.SEEDLINK_URLS || '').split(',').map(value => value.trim()).filter(Boolean);
  const explicitPrimary = String(env.SEEDLINK_URL || '').trim();
  const includeExperimentalTls = String(env.SEEDLINK_ENABLE_EXPERIMENTAL_TLS || '').trim() === '1';
  const includeExperimentalTcp = String(env.SEEDLINK_ENABLE_EXPERIMENTAL_TCP || '').trim() === '1';
  const defaultUrls = [
    ...DEFAULT_SEEDLINK_ENDPOINTS.map(item => item.url),
    ...(includeExperimentalTls ? [EXPERIMENTAL_TLS_ENDPOINT.url] : []),
    ...(includeExperimentalTcp ? [EXPERIMENTAL_TCP_ENDPOINT.url] : [])
  ];
  const candidates = explicitList.length
    ? explicitList
    : [explicitPrimary, ...defaultUrls].filter(Boolean);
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
  EXPERIMENTAL_TLS_ENDPOINT,
  EXPERIMENTAL_TCP_ENDPOINT,
  resolveSeedLinkEndpoints,
  nextSeedLinkEndpointIndex
};
