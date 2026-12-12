'use strict';

// Marmara-only admission policy shared by catalogue and waveform ingestion.
const MARMARA_BOUNDS = Object.freeze({ minLat: 39.9, maxLat: 41.6, minLon: 26.0, maxLon: 30.7 });
const FAST_DATA_MAX_AGE_MS = 5000;
const MAX_ACCEPTED_DATA_AGE_MS = 9999; // 10.000 ms and older are never accepted.

function isWithinMarmara(lat, lon) {
  const y = Number(lat), x = Number(lon);
  return Number.isFinite(y) && Number.isFinite(x)
    && y >= MARMARA_BOUNDS.minLat && y <= MARMARA_BOUNDS.maxLat
    && x >= MARMARA_BOUNDS.minLon && x <= MARMARA_BOUNDS.maxLon;
}

function assessStationData(station, ageMs) {
  const age = Number(ageMs);
  const lat = Number(station?.lat), lon = Number(station?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(age) || age < 0) {
    return { accepted: false, tier: 'rejected', reason: 'invalid-time-or-location', inMarmara: false };
  }
  if (age >= MAX_ACCEPTED_DATA_AGE_MS + 1) {
    return { accepted: false, tier: 'rejected', reason: 'age-10-seconds-or-more', inMarmara: isWithinMarmara(lat, lon) };
  }
  const inMarmara = isWithinMarmara(lat, lon);
  if (!inMarmara && age > FAST_DATA_MAX_AGE_MS) {
    return { accepted: false, tier: 'rejected', reason: 'outside-marmara-not-fast-enough', inMarmara };
  }
  return {
    accepted: true,
    tier: age <= FAST_DATA_MAX_AGE_MS ? 'fast' : 'secondary',
    reason: null,
    inMarmara
  };
}

// AFAD's catalog timestamps are UTC. The current Turkey calendar day starts at 21:00 UTC.
function parseMarmaraStationInventory(text, allowedNetworks = ['KO', 'IJ', 'TL', 'TU', '6G_2013'], now = Date.now(), maxStations = 30) {
  const allowed = new Set(allowedNetworks);
  const byId = new Map();
  for (const line of String(text || '').split(/\\r?\\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const fields = line.split('|').map(value => value.trim());
    if (fields.length < 5) continue;
    const [network, station, rawLat, rawLon, elevation, name, start, end] = fields;
    const lat = Number(rawLat), lon = Number(rawLon);
    if (!allowed.has(network) || !/^[A-Z0-9]{1,8}$/.test(station) || !isWithinMarmara(lat, lon)) continue;
    const startAt = start ? Date.parse(start) : NaN, endAt = end ? Date.parse(end) : NaN;
    if (Number.isFinite(startAt) && startAt > now) continue;
    if (Number.isFinite(endAt) && endAt < now) continue;
    const id = `${network}.${station}`;
    byId.set(id, { id, network, station, lat, lon, elevation: Number(elevation) || 0, name: name || '' });
  }
  const distanceKm = station => {
    const rad = value => value * Math.PI / 180;
    const dLat = rad(station.lat - 40.7), dLon = rad(station.lon - 28.9);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(40.7)) * Math.cos(rad(station.lat)) * Math.sin(dLon / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(a));
  };
  return [...byId.values()].sort((a, b) => distanceKm(a) - distanceKm(b) || a.id.localeCompare(b.id)).slice(0, Math.max(1, maxStations));
}

function turkeyDayStartUtc(now = Date.now()) {
  const turkeyNow = new Date(Number(now) + 3 * 60 * 60 * 1000);
  const midnightTurkeyAsUtc = Date.UTC(
    turkeyNow.getUTCFullYear(), turkeyNow.getUTCMonth(), turkeyNow.getUTCDate()
  ) - 3 * 60 * 60 * 1000;
  return new Date(midnightTurkeyAsUtc).toISOString().slice(0, 19);
}

module.exports = {
  MARMARA_BOUNDS, FAST_DATA_MAX_AGE_MS, MAX_ACCEPTED_DATA_AGE_MS,
  isWithinMarmara, assessStationData, parseMarmaraStationInventory, turkeyDayStartUtc
};
