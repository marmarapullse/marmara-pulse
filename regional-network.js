'use strict';

// Regional focus is intentionally limited to Sakarya, Düzce and Bolu.
// Coordinates and metadata describe the inventory; they do not prove a live feed.
const REGIONAL_STATIONS = Object.freeze([
  Object.freeze({ id: 'KO.SAUV', network: 'KO', code: 'SAUV', province: 'Sakarya', name: 'Sakarya Üniversitesi', latitude: 40.7401, longitude: 30.3271, instrument: 'Güralp CMG-6T', expectedSampleRate: 100, preferredVerticalChannel: 'HHZ', tier: 'anchor' }),
  Object.freeze({ id: 'KO.UVEZ', network: 'KO', code: 'UVEZ', province: 'Düzce', name: 'Üvezbeli · Cumayeri', latitude: 40.9040, longitude: 30.9032, instrument: 'Güralp CMG-6T', expectedSampleRate: 100, preferredVerticalChannel: 'HHZ', tier: 'anchor' }),
  Object.freeze({ id: 'KO.BOLI', network: 'KO', code: 'BOLI', province: 'Bolu', name: 'Abant İzzet Baysal Üniversitesi', latitude: 40.7175, longitude: 31.5148, instrument: 'Güralp CMG-6T', expectedSampleRate: 100, preferredVerticalChannel: 'HHZ', tier: 'anchor' }),
  Object.freeze({ id: 'KO.GOYN', network: 'KO', code: 'GOYN', province: 'Bolu', name: 'Göynük', latitude: 40.3922, longitude: 30.7786, instrument: 'Broadband seismic station', expectedSampleRate: 100, preferredVerticalChannel: 'HNZ', tier: 'regional' }),
  Object.freeze({ id: 'KO.MDUB', network: 'KO', code: 'MDUB', province: 'Bolu', name: 'Mudurnu', latitude: 40.4712, longitude: 31.1976, instrument: 'Broadband seismic station', expectedSampleRate: 100, preferredVerticalChannel: null, tier: 'regional' }),
  Object.freeze({ id: 'KO.YUVA', network: 'KO', code: 'YUVA', province: 'Bolu', name: 'Yuva · Seben', latitude: 40.3910, longitude: 31.6872, instrument: 'Seismic station', expectedSampleRate: 100, preferredVerticalChannel: null, tier: 'regional' }),
  Object.freeze({ id: 'KO.RUZG', network: 'KO', code: 'RUZG', province: 'Bolu', name: 'Kolköy', latitude: 40.7242, longitude: 31.7936, instrument: 'Broadband seismic station', expectedSampleRate: 100, preferredVerticalChannel: null, tier: 'regional' }),
  Object.freeze({ id: 'KO.GERE', network: 'KO', code: 'GERE', province: 'Bolu', name: 'Gerede', latitude: 40.8004, longitude: 32.2154, instrument: 'Broadband seismic station', expectedSampleRate: 100, preferredVerticalChannel: null, tier: 'regional' })
]);

const REGIONAL_STATION_IDS = new Set(REGIONAL_STATIONS.map(station => station.id));
const REGIONAL_PROVINCES = Object.freeze(['Sakarya', 'Düzce', 'Bolu']);

function classifyRegionalStation(metric, now = Date.now()) {
  if (!metric) return 'awaiting-data';
  const sampleEndAt = Number(metric.sampleEndAt);
  if (!Number.isFinite(sampleEndAt)) return 'invalid-time';
  const ageMs = Number(now) - sampleEndAt;
  if (!Number.isFinite(ageMs) || ageMs < 0) return 'clock-skew';
  if (ageMs <= 5000) return 'live';
  if (ageMs <= 30000) return 'delayed';
  if (ageMs <= 120000) return 'stale';
  return 'offline';
}

function regionalStationSnapshot(station, metric, now = Date.now(), rawMetric = null) {
  const status = classifyRegionalStation(metric, now);
  const age = metric && Number.isFinite(Number(metric.sampleEndAt))
    ? Math.max(0, Number(now) - Number(metric.sampleEndAt)) : null;
  return {
    ...station,
    status,
    measured: !!metric,
    lastRawPacketAt: rawMetric && Number.isFinite(Number(rawMetric.lastRawPacketAt)) ? Number(rawMetric.lastRawPacketAt) : null,
    rawDataAgeMs: rawMetric && Number.isFinite(Number(rawMetric.lastRawPacketAt)) ? Math.max(0, Number(now) - Number(rawMetric.lastRawPacketAt)) : null,
    rawPacketCount: Number(rawMetric?.rawPacketCount) || 0,
    lastRawSequence: rawMetric?.lastSequence == null ? null : String(rawMetric.lastSequence),
    calibrationState: metric ? 'calibrated' : rawMetric?.lastRawPacketAt ? 'raw-awaiting-calibration' : 'awaiting-raw-data',
    sampleRate: metric && Number.isFinite(Number(metric.sampleRate)) ? Number(metric.sampleRate) : null,
    lastSampleStartAt: metric && Number.isFinite(Number(metric.sampleStartAt)) ? Number(metric.sampleStartAt) : null,
    lastSampleAt: metric && Number.isFinite(Number(metric.sampleEndAt)) ? Number(metric.sampleEndAt) : null,
    dataAgeMs: age,
    upstreamLatencyMs: metric && Number.isFinite(Number(metric.upstreamLatencyMs)) ? Number(metric.upstreamLatencyMs) : null,
    processingMs: metric && Number.isFinite(Number(metric.processingMs)) ? Number(metric.processingMs) : null,
    gapMs: metric && metric.gapMs != null && Number.isFinite(Number(metric.gapMs)) ? Number(metric.gapMs) : null,
    gapDetected: metric?.gapDetected === true,
    continuityGapCount: metric && Number.isFinite(Number(metric.continuityGapCount)) ? Number(metric.continuityGapCount) : 0
  };
}

module.exports = {
  REGIONAL_STATIONS,
  REGIONAL_STATION_IDS,
  REGIONAL_PROVINCES,
  classifyRegionalStation,
  regionalStationSnapshot
};
