'use strict';

const EARTH_RADIUS_KM = 6371;

function haversineKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function validatePick(pick, now, policy) {
  if (!pick || typeof pick !== 'object' || Array.isArray(pick)) throw new Error('P-phase pick must be an object.');
  if (pick.phase !== 'P' || pick.phaseConfirmed !== true || pick.validated !== true) {
    throw new Error('Only independently validated P-phase picks may enter the experimental event locator.');
  }
  if (pick.source !== 'seedlink') throw new Error('Archive and external picks are not accepted as live P-phase evidence.');
  if (!Number.isFinite(Number(pick.arrivalTimeMs))) throw new Error('P-phase arrival time must be Unix milliseconds.');
  if (!Number.isFinite(Number(pick.uncertaintyMs)) || Number(pick.uncertaintyMs) < 0 || Number(pick.uncertaintyMs) > policy.maxPickUncertaintyMs) {
    throw new Error('P-phase pick uncertainty is outside the configured limit.');
  }
  if (!Number.isFinite(Number(pick.sampleAgeMs)) || Number(pick.sampleAgeMs) < 0 || Number(pick.sampleAgeMs) > policy.maxSampleAgeMs) {
    throw new Error('P-phase waveform sample is stale or has a clock error.');
  }
  const lat = Number(pick.latitude), lon = Number(pick.longitude);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new Error('P-phase station coordinates are invalid.');
  }
  const stationId = String(pick.stationId || '').trim().toUpperCase();
  if (!stationId) throw new Error('P-phase station ID is required.');
  if (Number(pick.arrivalTimeMs) > now + 1000) throw new Error('P-phase arrival time lies in the future.');
  return {
    stationId,
    latitude: lat,
    longitude: lon,
    arrivalTimeMs: Number(pick.arrivalTimeMs),
    uncertaintyMs: Number(pick.uncertaintyMs),
    sampleAgeMs: Number(pick.sampleAgeMs)
  };
}

function validateModel(model, bounds) {
  if (!model || typeof model !== 'object') throw new Error('An explicit regional velocity model is required; no default model is assumed.');
  const vp = Number(model.vpKmPerSec);
  if (!Number.isFinite(vp) || vp < 3 || vp > 9) throw new Error('P-wave velocity must be explicitly supplied in the 3–9 km/s research range.');
  for (const key of ['minLatitude', 'maxLatitude', 'minLongitude', 'maxLongitude']) {
    if (!Number.isFinite(Number(bounds?.[key]))) throw new Error('Explicit geographic search bounds are required.');
  }
  if (!(bounds.minLatitude < bounds.maxLatitude && bounds.minLongitude < bounds.maxLongitude)) throw new Error('Geographic search bounds are inverted.');
  const depthMinKm = Number(bounds.minDepthKm);
  const depthMaxKm = Number(bounds.maxDepthKm);
  if (!Number.isFinite(depthMinKm) || !Number.isFinite(depthMaxKm) || depthMinKm < 0 || depthMaxKm <= depthMinKm || depthMaxKm > 60) {
    throw new Error('Explicit depth search range must be within 0–60 km.');
  }
  const latStepDeg = Number(bounds.latitudeStepDeg);
  const lonStepDeg = Number(bounds.longitudeStepDeg);
  const depthStepKm = Number(bounds.depthStepKm);
  if (![latStepDeg, lonStepDeg, depthStepKm].every(Number.isFinite)
      || latStepDeg <= 0 || lonStepDeg <= 0 || depthStepKm <= 0
      || latStepDeg > 0.1 || lonStepDeg > 0.1 || depthStepKm > 5) {
    throw new Error('Grid steps must be explicitly set and sufficiently fine (<=0.1 degrees, <=5 km).');
  }
  const gridSize = Math.ceil((bounds.maxLatitude - bounds.minLatitude) / latStepDeg + 1)
    * Math.ceil((bounds.maxLongitude - bounds.minLongitude) / lonStepDeg + 1)
    * Math.ceil((depthMaxKm - depthMinKm) / depthStepKm + 1);
  if (gridSize > 250000) throw new Error('Event-location grid is too large for this synchronous research routine.');
  return { vpKmPerSec: vp, depthMinKm, depthMaxKm, latStepDeg, lonStepDeg, depthStepKm, gridSize };
}

function locateExperimentalEvent(picks, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const policy = {
    maxPickUncertaintyMs: Number.isFinite(options.maxPickUncertaintyMs) ? options.maxPickUncertaintyMs : 2500,
    maxSampleAgeMs: Number.isFinite(options.maxSampleAgeMs) ? options.maxSampleAgeMs : 5000,
    minStations: Number.isInteger(options.minStations) ? options.minStations : 4,
    maxRmsResidualMs: Number.isFinite(options.maxRmsResidualMs) ? options.maxRmsResidualMs : 1200,
    maxAbsResidualMs: Number.isFinite(options.maxAbsResidualMs) ? options.maxAbsResidualMs : 2500
  };
  if (!Array.isArray(picks)) throw new Error('P-phase picks must be an array.');
  const normalized = picks.map(pick => validatePick(pick, now, policy));
  const distinct = new Map();
  for (const pick of normalized) {
    const current = distinct.get(pick.stationId);
    if (!current || pick.uncertaintyMs < current.uncertaintyMs) distinct.set(pick.stationId, pick);
  }
  const stations = [...distinct.values()];
  if (stations.length < policy.minStations) {
    return { accepted: false, reason: 'insufficient-distinct-stations', stationCount: stations.length, requiredStations: policy.minStations, locationConfirmed: false, warningEligible: false };
  }
  let maximumBaselineKm = 0;
  for (let i = 0; i < stations.length; i++) {
    for (let j = i + 1; j < stations.length; j++) {
      maximumBaselineKm = Math.max(maximumBaselineKm, haversineKm(
        stations[i].latitude, stations[i].longitude,
        stations[j].latitude, stations[j].longitude
      ));
    }
  }
  if (maximumBaselineKm < 5) {
    return { accepted: false, reason: 'insufficient-station-geometry', stationCount: stations.length, maximumBaselineKm, locationConfirmed: false, warningEligible: false };
  }

  const bounds = options.searchBounds;
  const model = validateModel(options.velocityModel, bounds);
  const weights = stations.map(pick => 1 / Math.max(25, pick.uncertaintyMs) ** 2);
  const best = { loss: Infinity };
  const huberCutoffMs = Number.isFinite(options.huberCutoffMs) ? Math.max(100, options.huberCutoffMs) : 750;

  for (let lat = Number(bounds.minLatitude); lat <= Number(bounds.maxLatitude) + 1e-9; lat += model.latStepDeg) {
    for (let lon = Number(bounds.minLongitude); lon <= Number(bounds.maxLongitude) + 1e-9; lon += model.lonStepDeg) {
      const horizontal = stations.map(pick => haversineKm(lat, lon, pick.latitude, pick.longitude));
      for (let depth = model.depthMinKm; depth <= model.depthMaxKm + 1e-9; depth += model.depthStepKm) {
        const originTimes = stations.map((pick, index) => pick.arrivalTimeMs
          - Math.sqrt(horizontal[index] ** 2 + depth ** 2) / model.vpKmPerSec * 1000);
        const originTimeMs = median(originTimes);
        let loss = 0;
        const residuals = originTimes.map(origin => origin - originTimeMs);
        for (let i = 0; i < residuals.length; i++) {
          const abs = Math.abs(residuals[i]);
          const huber = abs <= huberCutoffMs ? 0.5 * abs * abs : huberCutoffMs * (abs - 0.5 * huberCutoffMs);
          loss += weights[i] * huber;
        }
        if (loss < best.loss) {
          best.loss = loss;
          best.latitude = lat;
          best.longitude = lon;
          best.depthKm = depth;
          best.originTimeMs = originTimeMs;
          best.residualsMs = residuals;
        }
      }
    }
  }

  const residuals = best.residualsMs || [];
  const rmsResidualMs = Math.sqrt(residuals.reduce((sum, value) => sum + value * value, 0) / Math.max(1, residuals.length));
  const maxAbsResidualMs = Math.max(0, ...residuals.map(Math.abs));
  const accepted = rmsResidualMs <= policy.maxRmsResidualMs && maxAbsResidualMs <= policy.maxAbsResidualMs;
  return {
    accepted,
    kind: 'experimental_event_location_candidate',
    algorithm: 'GRID-P-ARRIVAL-LOCATOR-RESEARCH-0.1',
    reason: accepted ? null : 'travel-time-residuals-exceed-limit',
    stationCount: stations.length,
    stationIds: stations.map(item => item.stationId),
    maximumStationBaselineKm: maximumBaselineKm,
    latitude: best.latitude,
    longitude: best.longitude,
    depthKm: best.depthKm,
    originTimeMs: best.originTimeMs,
    rmsResidualMs,
    maxAbsResidualMs,
    velocityModel: { vpKmPerSec: model.vpKmPerSec, label: String(options.velocityModel.label || 'explicit-research-model') },
    searchGridSize: model.gridSize,
    locationConfirmed: false,
    warningEligible: false,
    message: 'Deneysel P-varış-zamanı konum adayıdır; yerel hız modeli ve etiketli olaylarla doğrulanmadan gerçek olay konumu veya kamu uyarısı değildir.'
  };
}

module.exports = { locateExperimentalEvent, validatePick, validateModel, haversineKm };
