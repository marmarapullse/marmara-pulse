'use strict';

const REQUIRED_COMPONENTS = Object.freeze(['E', 'N', 'Z']);
const MAX_SAMPLE_RATE_HZ = 500;
const MIN_SAMPLE_RATE_HZ = 20;

function normalizeComponent(record, now = Date.now(), maxAgeMs = 5000) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error('Component record must be an object.');
  if (record.calibrated !== true || record.responseCorrected !== true) throw new Error('Three-component research picker accepts only response-corrected, calibrated data.');
  const unit = String(record.unit || '').toLowerCase().replace(/²/g, '2').replace(/\s/g, '');
  if (!['m/s2', 'm/s^2'].includes(unit)) throw new Error('Three-component picker requires physical acceleration in m/s².');
  const rate = Number(record.sampleRate);
  if (!Number.isFinite(rate) || rate < MIN_SAMPLE_RATE_HZ || rate > MAX_SAMPLE_RATE_HZ) throw new Error('Unsupported component sample rate.');
  const startAt = Number(record.timestamp);
  if (!Number.isFinite(startAt) || startAt < 1e12) throw new Error('Component timestamp must be Unix milliseconds.');
  if (!Array.isArray(record.samples) || record.samples.length < rate * 1.5 || record.samples.length > 50000) throw new Error('Component window must contain 1.5–50 seconds of samples.');
  if (!record.samples.every(value => typeof value === 'number' && Number.isFinite(value))) throw new Error('Component samples must be finite numbers.');
  const endAt = startAt + (record.samples.length - 1) / rate * 1000;
  const ageMs = Number(now) - endAt;
  if (!Number.isFinite(ageMs) || ageMs < -1000 || ageMs > maxAgeMs) throw new Error('Component data are stale or have an invalid clock.');
  const channel = String(record.channel || '').toUpperCase();
  const component = channel.slice(-1);
  if (!REQUIRED_COMPONENTS.includes(component)) throw new Error('Channel must identify E, N or Z component.');
  const network = String(record.network || '').trim().toUpperCase();
  const station = String(record.station || '').trim().toUpperCase();
  if (!network || !station) throw new Error('Network and station IDs are required.');
  return { network, station, channel, component, sampleRate: rate, timestamp: startAt, endAt, ageMs, samples: record.samples };
}

function synchronizeThreeComponents(records, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const maxAgeMs = Number.isFinite(options.maxAgeMs) ? options.maxAgeMs : 5000;
  if (!Array.isArray(records) || records.length !== 3) throw new Error('Exactly three E/N/Z component records are required.');
  const normalized = records.map(record => normalizeComponent(record, now, maxAgeMs));
  const ids = new Set(normalized.map(record => record.network + '.' + record.station));
  if (ids.size !== 1) throw new Error('Three components must belong to the same station.');
  const components = new Map(normalized.map(record => [record.component, record]));
  if (components.size !== 3 || REQUIRED_COMPONENTS.some(component => !components.has(component))) throw new Error('E, N and Z components must each appear exactly once.');
  const ordered = REQUIRED_COMPONENTS.map(component => components.get(component));
  const rates = new Set(ordered.map(record => record.sampleRate));
  if (rates.size !== 1) throw new Error('Three components must use the same sample rate.');
  const rate = ordered[0].sampleRate;
  const maxStartSkewMs = 500 / rate;
  const starts = ordered.map(record => record.timestamp);
  const ends = ordered.map(record => record.endAt);
  const alignedStart = Math.max(...starts);
  const offsets = ordered.map(record => {
    const exactOffset = (alignedStart - record.timestamp) * rate / 1000;
    const integerOffset = Math.round(exactOffset);
    if (Math.abs(exactOffset - integerOffset) * 1000 / rate > maxStartSkewMs) {
      throw new Error('Three components are not time-aligned within half a sample.');
    }
    return integerOffset;
  });
  const endBySamples = Math.min(...ordered.map((record, index) =>
    record.samples.length - offsets[index]
  ));
  const endByClock = Math.floor((Math.min(...ends) - alignedStart) * rate / 1000) + 1;
  const sampleCount = Math.min(endBySamples, endByClock);
  if (!Number.isInteger(sampleCount) || sampleCount < Math.ceil(rate * 1.5)) {
    throw new Error('Three components have insufficient common overlap after time alignment.');
  }
  const aligned = ordered.map((record, index) =>
    record.samples.slice(offsets[index], offsets[index] + sampleCount)
  );
  const alignedEnd = alignedStart + (sampleCount - 1) / rate * 1000;
  const componentAgeMs = Math.max(...ordered.map(() => Number(now) - alignedEnd));
  if (componentAgeMs < -1000 || componentAgeMs > maxAgeMs) {
    throw new Error('Aligned three-component window is stale or has an invalid clock.');
  }
  return {
    stationId: ordered[0].network + '.' + ordered[0].station,
    sampleRate: rate,
    timestamp: alignedStart,
    sampleCount,
    componentAgeMs,
    vectorMagnitude: Array.from({ length: sampleCount }, (_, i) => Math.hypot(aligned[0][i], aligned[1][i], aligned[2][i]))
  };
}

function rms(values) {
  if (!values.length) return 0;
  return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / values.length);
}

function estimateAicOnset(vectorMagnitude, sampleRate, options = {}) {
  if (!Array.isArray(vectorMagnitude) || !vectorMagnitude.every(value => Number.isFinite(value))) throw new Error('Vector magnitude must be a finite numeric array.');
  if (!Number.isFinite(sampleRate) || sampleRate < MIN_SAMPLE_RATE_HZ || sampleRate > MAX_SAMPLE_RATE_HZ) throw new Error('Unsupported AIC sample rate.');
  const minPre = Math.max(1, Math.floor((options.minPreSeconds || 1.0) * sampleRate));
  const minPost = Math.max(1, Math.floor((options.minPostSeconds || 0.5) * sampleRate));
  if (vectorMagnitude.length < minPre + minPost) throw new Error('Three-component window is too short for AIC onset analysis.');
  const values = vectorMagnitude;
  const prefix = new Float64Array(values.length + 1);
  const prefixSq = new Float64Array(values.length + 1);
  for (let i = 0; i < values.length; i++) {
    prefix[i + 1] = prefix[i] + values[i];
    prefixSq[i + 1] = prefixSq[i] + values[i] * values[i];
  }
  const variance = (start, end) => {
    const count = end - start;
    const mean = (prefix[end] - prefix[start]) / count;
    return Math.max(1e-18, (prefixSq[end] - prefixSq[start]) / count - mean * mean);
  };
  let minimum = Infinity;
  let bestIndex = -1;
  const scores = [];
  for (let split = minPre; split <= values.length - minPost; split++) {
    const leftVariance = variance(0, split);
    const rightVariance = variance(split, values.length);
    const score = split * Math.log(leftVariance) + (values.length - split) * Math.log(rightVariance);
    scores.push({ split, score });
    if (score < minimum) {
      minimum = score;
      bestIndex = split;
    }
  }
  if (bestIndex < 0) throw new Error('AIC did not produce a valid onset split.');
  const preRms = rms(values.slice(Math.max(0, bestIndex - Math.floor(sampleRate)), bestIndex));
  const postRms = rms(values.slice(bestIndex, Math.min(values.length, bestIndex + Math.floor(sampleRate))));
  const snr = postRms / Math.max(preRms, 1e-12);
  const minimumSnr = Number.isFinite(options.minimumSnr) ? options.minimumSnr : 2.0;
  if (snr < minimumSnr) return { accepted: false, reason: 'insufficient-signal-contrast', sampleIndex: bestIndex, snr, minimumSnr };
  const nearMinimum = scores.filter(item => item.score <= minimum + 2);
  const uncertaintySamples = nearMinimum.length ? Math.max(1, nearMinimum[nearMinimum.length - 1].split - nearMinimum[0].split + 1) : 1;
  return {
    accepted: true,
    kind: 'experimental_onset_candidate',
    phase: null,
    phaseConfirmed: false,
    algorithm: 'AIC-3C-RESEARCH-0.1',
    sampleIndex: bestIndex,
    pickOffsetMs: bestIndex / sampleRate * 1000,
    uncertaintyMs: uncertaintySamples / sampleRate * 1000,
    signalToNoiseRatio: snr,
    confidence: Math.max(0, Math.min(1, 1 - 1 / Math.max(snr, 1))),
    aicScore: minimum,
    sampleRate
  };
}

function pickThreeComponentOnset(records, options = {}) {
  const synced = synchronizeThreeComponents(records, options);
  const pick = estimateAicOnset(synced.vectorMagnitude, synced.sampleRate, options);
  if (!pick.accepted) return { ...pick, stationId: synced.stationId, dataAgeMs: synced.componentAgeMs, validatedPhase: false };
  return {
    ...pick,
    stationId: synced.stationId,
    timestamp: synced.timestamp + pick.pickOffsetMs,
    dataAgeMs: synced.componentAgeMs,
    validatedPhase: false,
    warningEligible: false,
    message: 'Deneysel üç bileşenli AIC başlangıç adayı; doğrulanmış P-fazı veya kamu uyarısı değildir.'
  };
}

module.exports = { normalizeComponent, synchronizeThreeComponents, estimateAicOnset, pickThreeComponentOnset };
