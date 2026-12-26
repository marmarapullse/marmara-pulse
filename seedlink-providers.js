'use strict';

const DEFAULT_SEEDLINK_ENDPOINTS = Object.freeze([
  Object.freeze({ name: 'ORFEUS public SeedLink', url: 'wss://eida.orfeus-eu.org:18000' }),
  Object.freeze({ name: 'EarthScope SeedLink', url: 'wss://rtserve.earthscope.org/seedlink' })
]);

function labelForSeedLinkUrl(url) {
  let hostname = '';
  try { hostname = new URL(url).hostname.toLowerCase(); }
  catch { throw new Error('SeedLink endpoint URL geçersiz: ' + url); }
  if (hostname.includes('orfeus')) return 'ORFEUS public SeedLink';
  if (hostname.includes('earthscope') || hostname.includes('iris')) return 'EarthScope SeedLink';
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
