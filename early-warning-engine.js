'use strict';

// Experimental P-wave-first EEW core.
// It deliberately emits a candidate only from fresh, calibrated vertical acceleration.
// It does not estimate magnitude or intensity; those require validated regional models.

function haversineKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const x = Math.sin(dLat / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function createBiquad(type, cutoffHz, sampleRate, q = Math.SQRT1_2) {
  const omega = 2 * Math.PI * cutoffHz / sampleRate;
  const cosine = Math.cos(omega);
  const alpha = Math.sin(omega) / (2 * q);
  const a0 = 1 + alpha;
  const lowPass = type === 'lowpass';
  const b0 = (lowPass ? 1 - cosine : 1 + cosine) / 2 / a0;
  const b1 = (lowPass ? 1 - cosine : -(1 + cosine)) / a0;
  const b2 = b0;
  return { b0, b1, b2, a1: -2 * cosine / a0, a2: (1 - alpha) / a0, z1: 0, z2: 0 };
}

function processBiquad(filter, input) {
  const output = filter.b0 * input + filter.z1;
  filter.z1 = filter.b1 * input - filter.a1 * output + filter.z2;
  filter.z2 = filter.b2 * input - filter.a2 * output;
  return output;
}

function createPWaveFilterBank(sampleRate) {
  const high = Math.min(10, sampleRate * 0.4);
  const bands = [[1, Math.min(4, high)], [2, Math.min(6, high)], [3, high]]
    .filter(([low, upper]) => upper > low * 1.2);
  return bands.map(([low, upper]) => ({
    band: [low, upper],
    highpass: createBiquad('highpass', low, sampleRate),
    lowpass: createBiquad('lowpass', upper, sampleRate)
  }));
}

class PWavePicker {
  constructor(options = {}) {
    this.staSeconds = options.staSeconds ?? 0.25;
    this.ltaSeconds = options.ltaSeconds ?? 2.0;
    this.ratioThreshold = options.ratioThreshold ?? 4.0;
    this.minStaRmsG = options.minStaRmsG ?? 0.00035;
    this.consecutiveSamples = options.consecutiveSamples ?? 3;
    this.maxAgeMs = options.maxAgeMs ?? 5000;
    this.refractoryMs = options.refractoryMs ?? 12000;
    this.states = new Map();
  }

  ingest(frame, now = Date.now()) {
    if (!frame || frame.type !== 'waveform' || frame.calibrated !== true || frame.responseCorrected !== true) {
      return { accepted: false, reason: 'uncalibrated-or-invalid-frame', trigger: null };
    }
    if (frame.component && String(frame.component).toUpperCase() !== 'Z') {
      return { accepted: false, reason: 'vertical-component-required', trigger: null };
    }
    const station = frame.station || {};
    const network = String(station.network || '').trim().toUpperCase();
    const code = String(station.code || '').trim().toUpperCase();
    const lat = Number(station.lat), lon = Number(station.lon);
    const fs = Number(frame.sampleRate), timestamp = Number(frame.timestamp);
    if (!network || !code || !Number.isFinite(lat) || !Number.isFinite(lon)
        || lat < 35 || lat > 43 || lon < 24 || lon > 46
        || !Number.isFinite(fs) || fs < 20 || fs > 500
        || !Number.isFinite(timestamp) || !Array.isArray(frame.samples)
        || frame.samples.length < 20 || frame.samples.length > 5000
        || !frame.samples.every(Number.isFinite)) {
      return { accepted: false, reason: 'invalid-waveform-metadata', trigger: null };
    }
    const lastSampleAt = timestamp + (frame.samples.length - 1) / fs * 1000;
    const ageMs = now - lastSampleAt;
    if (ageMs < -1000 || ageMs > this.maxAgeMs) {
      return { accepted: false, reason: 'stale-waveform', ageMs, trigger: null };
    }
    const unit = String(frame.unit || '').toLowerCase().replace(/\\s/g, '');
    const factor = unit === 'g' ? 1
      : unit === 'm/s2' || unit === 'm/s^2' ? 1 / 9.80665
      : unit === 'gal' || unit === 'cm/s2' ? 1 / 980.665 : NaN;
    if (!Number.isFinite(factor)) return { accepted: false, reason: 'unsupported-unit', trigger: null };

    const id = network + '.' + code;
    let state = this.states.get(id);
    if (!state || Math.abs(state.sampleRate - fs) > 0.001 || timestamp > state.lastSampleAt + 2000) {
      const filters = createPWaveFilterBank(fs);
      state = { station: { network, code, lat, lon }, sampleRate: fs,
        filters, bandBuffers: filters.map(() => []), lastSampleAt: 0,
        lastTriggerAt: 0, consecutive: 0, firstCrossAt: null };
      this.states.set(id, state);
    }
    const staN = Math.max(3, Math.ceil(this.staSeconds * fs));
    const ltaN = Math.max(staN * 3, Math.ceil(this.ltaSeconds * fs));
    const needed = staN + ltaN;
    let trigger = null;
    for (let i = 0; i < frame.samples.length; i++) {
      const valueG = frame.samples[i] * factor;
      if (!Number.isFinite(valueG) || Math.abs(valueG) > 20) {
        return { accepted: false, reason: 'physical-range-failure', trigger: null };
      }
      const sampleAt = timestamp + i / fs * 1000;
      state.lastSampleAt = sampleAt;
      let best = null;
      for (let bandIndex = 0; bandIndex < state.filters.length; bandIndex++) {
        const filter = state.filters[bandIndex];
        const highPassed = processBiquad(filter.highpass, valueG);
        const filtered = processBiquad(filter.lowpass, highPassed);
        const buffer = state.bandBuffers[bandIndex];
        buffer.push(filtered);
        if (buffer.length > needed) buffer.shift();
        if (buffer.length < needed) continue;
        const sta = buffer.slice(-staN);
        const lta = buffer.slice(-needed, -staN);
        const staRms = Math.sqrt(sta.reduce((sum, x) => sum + x * x, 0) / staN);
        const ltaRms = Math.sqrt(lta.reduce((sum, x) => sum + x * x, 0) / ltaN);
        const ratio = staRms / Math.max(ltaRms, 1e-8);
        if (!best || ratio > best.ratio) best = { ratio, staRms, bandIndex, band: filter.band };
      }
      if (!best || sampleAt - state.lastTriggerAt < this.refractoryMs) continue;
      const crossed = best.ratio >= this.ratioThreshold && best.staRms >= this.minStaRmsG;
      if (crossed) {
        if (state.consecutive === 0) state.firstCrossAt = sampleAt;
        state.consecutive++;
        if (state.consecutive >= this.consecutiveSamples) {
          trigger = {
            stationId: id, lat, lon, arrivalTime: state.firstCrossAt,
            confirmedAt: sampleAt, staLta: best.ratio, staRmsG: best.staRms,
            bandIndex: best.bandIndex, bandHz: best.band, dataAgeMs: ageMs
          };
          state.lastTriggerAt = sampleAt;
          state.consecutive = 0;
          state.firstCrossAt = null;
          break;
        }
      } else {
        state.consecutive = 0;
        state.firstCrossAt = null;
      }
    }
    return { accepted: true, reason: null, ageMs, trigger };
  }
}

class EarlyWarningEngine {
  constructor(options = {}) {
    this.picker = new PWavePicker(options.picker);
    this.minStations = options.minStations ?? 5;
    this.clusterWindowMs = options.clusterWindowMs ?? 20000;
    this.maxTriggerAgeMs = options.maxTriggerAgeMs ?? 30000;
    this.clusterRadiusKm = options.clusterRadiusKm ?? 160;
    this.pVelocityKmS = options.pVelocityKmS ?? 6.0;
    this.maxLocationResidualSec = options.maxLocationResidualSec ?? 1.5;
    this.depthKm = options.depthKm ?? 10;
    this.gridStepDeg = options.gridStepDeg ?? 0.05;
    this.triggers = [];
    this.published = new Map();
  }

  ingest(frame, now = Date.now()) {
    const picked = this.picker.ingest(frame, now);
    if (!picked.trigger) return { ...picked, event: null };
    const trigger = picked.trigger;
    this.triggers = this.triggers.filter(x => now - x.confirmedAt <= this.maxTriggerAgeMs);
    this.triggers = this.triggers.filter(x => x.stationId !== trigger.stationId);
    this.triggers.push(trigger);
    const cluster = this._bestCluster(trigger);
    if (cluster.length < this.minStations) return { ...picked, event: null, clusterSize: cluster.length };
    const solution = this._locate(cluster);
    if (!solution || solution.residualSec > this.maxLocationResidualSec) {
      return { ...picked, event: null, clusterSize: cluster.length, locationResidualSec: solution?.residualSec ?? null };
    }
    const key = cluster.map(x => x.stationId).sort().join('|');
    const last = this.published.get(key) || 0;
    if (now - last < 30000) return { ...picked, event: null, duplicate: true };
    this.published.set(key, now);
    for (const [id, at] of this.published) if (now - at > 30 * 60 * 1000) this.published.delete(id);
    return {
      ...picked,
      event: {
        type: 'early_warning_candidate',
        algorithmVersion: 'MARMARA-PWAVE-GRID-0.1',
        status: 'candidate-not-public-alert',
        originTime: new Date(solution.originTime).toISOString(),
        originTimeMs: solution.originTime,
        lat: solution.lat,
        lon: solution.lon,
        depthKm: this.depthKm,
        stationCount: cluster.length,
        stationIds: cluster.map(x => x.stationId),
        pVelocityKmS: this.pVelocityKmS,
        locationResidualSec: solution.residualSec,
        detectedAt: now,
        note: 'P-dalga çoklu istasyon adayı; bağımsız saha doğrulaması ve bölgesel model kalibrasyonu olmadan kamu uyarısı değildir.'
      }
    };
  }

  _bestCluster(seed) {
    return this.triggers.filter(item =>
      Math.abs(item.arrivalTime - seed.arrivalTime) <= this.clusterWindowMs
      && haversineKm(seed, item) <= this.clusterRadiusKm
    );
  }

  _locate(triggers) {
    const minLat = Math.min(...triggers.map(x => x.lat)) - 0.25;
    const maxLat = Math.max(...triggers.map(x => x.lat)) + 0.25;
    const minLon = Math.min(...triggers.map(x => x.lon)) - 0.25;
    const maxLon = Math.max(...triggers.map(x => x.lon)) + 0.25;
    let best = null;
    for (let lat = minLat; lat <= maxLat + 1e-9; lat += this.gridStepDeg) {
      for (let lon = minLon; lon <= maxLon + 1e-9; lon += this.gridStepDeg) {
        const origins = triggers.map(item => {
          const horizontal = haversineKm({ lat, lon }, item);
          const distance = Math.hypot(horizontal, this.depthKm);
          return item.arrivalTime - distance / this.pVelocityKmS * 1000;
        });
        const originTime = median(origins);
        const residuals = origins.map(x => (x - originTime) / 1000);
        const residualSec = Math.sqrt(residuals.reduce((sum, x) => sum + x * x, 0) / residuals.length);
        if (!best || residualSec < best.residualSec) best = { lat, lon, originTime, residualSec };
      }
    }
    return best;
  }
}

function forecastAtLocation(event, user, now = Date.now(), options = {}) {
  const lat = Number(user?.lat), lon = Number(user?.lon);
  if (!event || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const distanceKm = Math.hypot(haversineKm({ lat: event.lat, lon: event.lon }, { lat, lon }), Number(event.depthKm || 10));
  const vs = Number(options.sVelocityKmS || 3.5);
  const vp = Number(options.pVelocityKmS || event.pVelocityKmS || 6.0);
  if (!(vs > 0 && vp > vs)) return null;
  const originTime = Number(event.originTimeMs || Date.parse(event.originTime));
  if (!Number.isFinite(originTime)) return null;
  const pArrivalAt = originTime + distanceKm / vp * 1000;
  const sArrivalAt = originTime + distanceKm / vs * 1000;
  return {
    distanceKm,
    pArrivalAt,
    sArrivalAt,
    secondsToStrongShaking: Math.max(0, (sArrivalAt - now) / 1000),
    pWaveAlreadyArrived: now >= pArrivalAt,
    usefulLeadTimeSec: (sArrivalAt - now) / 1000
  };
}

module.exports = { PWavePicker, EarlyWarningEngine, forecastAtLocation, haversineKm };
