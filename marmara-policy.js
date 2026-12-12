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
function turkeyDayStartUtc(now = Date.now()) {
  const turkeyNow = new Date(Number(now) + 3 * 60 * 60 * 1000);
  const midnightTurkeyAsUtc = Date.UTC(
    turkeyNow.getUTCFullYear(), turkeyNow.getUTCMonth(), turkeyNow.getUTCDate()
  ) - 3 * 60 * 60 * 1000;
  return new Date(midnightTurkeyAsUtc).toISOString().slice(0, 19);
}

module.exports = {
  MARMARA_BOUNDS, FAST_DATA_MAX_AGE_MS, MAX_ACCEPTED_DATA_AGE_MS,
  isWithinMarmara, assessStationData, turkeyDayStartUtc
};
