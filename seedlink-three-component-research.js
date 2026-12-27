'use strict';

const { REGIONAL_STATION_IDS } = require('./regional-network');
const { pickThreeComponentOnset } = require('./experimental-three-component-picker');

class SeedLinkThreeComponentResearch {
  constructor(options = {}) {
    this.allowedStations = new Set(options.allowedStations || REGIONAL_STATION_IDS);
    this.maxAgeMs = Number.isFinite(options.maxAgeMs) ? Math.max(1000, Math.min(9999, options.maxAgeMs)) : 9999;
    this.operationalFreshMs = Number.isFinite(options.operationalFreshMs) ? Math.max(1000, Math.min(5000, options.operationalFreshMs)) : 5000;
    this.maxGapMs = Number.isFinite(options.maxGapMs) ? options.maxGapMs : 2000;
    this.windowSeconds = Number.isFinite(options.windowSeconds) ? options.windowSeconds : 5;
    this.minimumSnr = Number.isFinite(options.minimumSnr) ? options.minimumSnr : 2.0;
    this.maxStations = Number.isInteger(options.maxStations) ? Math.max(1, Math.min(16, options.maxStations)) : 8;
    this.stations = new Map();
    this.componentRecords = 0;
    this.alignedWindows = 0;
    this.onsetCandidates = 0;
    this.lastComponentAt = null;
    this.lastAlignedAt = null;
    this.lastCandidateAt = null;
    this.lastError = null;
  }

  resetStation(stationId) {
    return this.stations.delete(String(stationId || '').trim().toUpperCase());
  }

  append(record, now = Date.now()) {
    const normalized = this._validate(record, now);
    if (!normalized) return { accepted: false, reason: 'invalid-or-stale-component' };

    let state = this.stations.get(normalized.stationId);
    if (!state) {
      state = this._newStationState(normalized);
      this.stations.set(normalized.stationId, state);
      while (this.stations.size > this.maxStations) this.stations.delete(this.stations.keys().next().value);
    }
    if (state.location !== normalized.location || state.channelPrefix !== normalized.channelPrefix) {
      state = this._newStationState(normalized);
      this.stations.set(normalized.stationId, state);
    }

    let component = state.components.get(normalized.component);
    if (!component || component.sampleRate !== normalized.sampleRate) {
      component = {
        channel: normalized.channel,
        timestamp: normalized.timestamp,
        sampleRate: normalized.sampleRate,
        samples: [],
        nextExpectedTimestamp: normalized.timestamp,
        lastSampleAt: null,
        lastReceivedAt: now
      };
      state.components.set(normalized.component, component);
    }

    const dt = 1000 / normalized.sampleRate;
    const expectedNext = Number.isFinite(component.nextExpectedTimestamp) ? component.nextExpectedTimestamp : component.timestamp + component.samples.length * dt;
    const deltaSamples = (normalized.timestamp - expectedNext) / dt;
    let samplesToAppend = normalized.samples;

    if (component.samples.length) {
      if (deltaSamples > 0.5) {
        const gapMs = deltaSamples * dt;
        if (gapMs > this.maxGapMs) {
          component = {
            channel: normalized.channel,
            timestamp: normalized.timestamp,
            sampleRate: normalized.sampleRate,
            samples: [],
            nextExpectedTimestamp: normalized.timestamp,
            lastSampleAt: null,
            lastReceivedAt: now
          };
          state.components.set(normalized.component, component);
        } else {
          // Even a smaller gap is not interpolated: reset to an observed sample boundary.
          component = {
            channel: normalized.channel,
            timestamp: normalized.timestamp,
            sampleRate: normalized.sampleRate,
            samples: [],
            nextExpectedTimestamp: normalized.timestamp,
            lastSampleAt: null,
            lastReceivedAt: now
          };
          state.components.set(normalized.component, component);
        }
      } else if (deltaSamples < -0.5) {
        const overlapSamples = Math.ceil((expectedNext - normalized.timestamp) / dt - 0.5);
        if (overlapSamples >= samplesToAppend.length) return { accepted: true, duplicate: true, stationId: normalized.stationId };
        samplesToAppend = samplesToAppend.slice(Math.max(0, overlapSamples));
      }
    }

    if (!component.samples.length) component.timestamp = normalized.timestamp;
    if (samplesToAppend.length) component.samples.push(...samplesToAppend);
    const maxSamples = Math.max(1, Math.floor(normalized.sampleRate * this.windowSeconds));
    component.nextExpectedTimestamp = normalized.timestamp + normalized.samples.length * dt;
    if (component.samples.length > maxSamples) {
      const trim = component.samples.length - maxSamples;
      component.samples.splice(0, trim);
      component.timestamp += trim * dt;
    }
    component.lastSampleAt = component.timestamp + (component.samples.length - 1) * dt;
    component.lastReceivedAt = now;
    this.componentRecords++;
    this.lastComponentAt = now;

    const ready = ['E', 'N', 'Z'].every(code => {
      const item = state.components.get(code);
      return item && item.samples.length >= Math.ceil(item.sampleRate * 1.5)
        && now - item.lastSampleAt >= 0 && now - item.lastSampleAt <= this.maxAgeMs;
    });
    if (!ready) return { accepted: true, aligned: false, stationId: normalized.stationId };

    if (now - state.lastAnalyzedAt < 500) return { accepted: true, aligned: true, throttled: true, stationId: normalized.stationId };
    state.lastAnalyzedAt = now;
    const records = ['E', 'N', 'Z'].map(code => {
      const item = state.components.get(code);
      return {
        network: normalized.network,
        station: normalized.station,
        channel: state.channelPrefix + code,
        timestamp: item.timestamp,
        sampleRate: item.sampleRate,
        unit: 'm/s2',
        calibrated: true,
        responseCorrected: true,
        samples: item.samples.slice()
      };
    });

    try {
      const result = pickThreeComponentOnset(records, {
        now,
        maxAgeMs: this.maxAgeMs,
        minimumSnr: this.minimumSnr
      });
      this.alignedWindows++;
      this.lastAlignedAt = now;
      const operationalFresh = Number(result.dataAgeMs) <= this.operationalFreshMs;
      const enrichedResult = {
        ...result,
        operationalFresh,
        delayed: !operationalFresh,
        warningEligible: false
      };
      state.latestResult = enrichedResult;
      if (result.accepted) {
        if (state.lastCandidateCountedAt == null || Math.abs(result.timestamp - state.lastCandidateCountedAt) >= 1000) {
          this.onsetCandidates++;
          this.lastCandidateAt = now;
          state.lastCandidateCountedAt = result.timestamp;
        }
        this.lastError = null;
      }
      return { accepted: true, aligned: true, result: enrichedResult };
    } catch (error) {
      this.lastError = error.message;
      return { accepted: true, aligned: false, error: error.message };
    }
  }

  _validate(record, now) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
    const network = String(record.network || '').trim().toUpperCase();
    const station = String(record.station || '').trim().toUpperCase();
    const stationId = network + '.' + station;
    if (!this.allowedStations.has(stationId)) return null;
    const channel = String(record.channel || '').trim().toUpperCase();
    const component = channel.slice(-1);
    if (!['E', 'N', 'Z'].includes(component) || !/^[A-Z0-9]{3}$/.test(channel)) return null;
    if (record.calibrated !== true || record.responseCorrected !== true) return null;
    const unit = String(record.unit || '').toLowerCase().replace(/²/g, '2').replace(/\s/g, '');
    if (!['m/s2', 'm/s^2'].includes(unit)) return null;
    const sampleRate = Number(record.sampleRate);
    const timestamp = Number(record.timestamp);
    if (!Number.isFinite(sampleRate) || sampleRate < 20 || sampleRate > 500) return null;
    if (!Number.isFinite(timestamp) || timestamp < 1e12) return null;
    if (!Array.isArray(record.samples) || record.samples.length < 20 || record.samples.length > 5000
        || !record.samples.every(value => typeof value === 'number' && Number.isFinite(value))) return null;
    const lastSampleAt = timestamp + (record.samples.length - 1) / sampleRate * 1000;
    const ageMs = now - lastSampleAt;
    if (!Number.isFinite(ageMs) || ageMs < -1000 || ageMs > this.maxAgeMs) return null;
    const location = String(record.location || '--');
    return {
      network, station, stationId, channel, component,
      channelPrefix: channel.slice(0, 2),
      location, sampleRate, timestamp, ageMs,
      samples: record.samples
    };
  }

  _newStationState(record) {
    return {
      network: record.network,
      station: record.station,
      stationId: record.stationId,
      location: record.location,
      channelPrefix: record.channelPrefix,
      components: new Map(),
      latestResult: null,
      lastCandidateCountedAt: null,
      lastAnalyzedAt: 0
    };
  }

  snapshot(now = Date.now()) {
    const stations = [...this.stations.values()].map(state => {
      const components = [...state.components.entries()].map(([component, item]) => ({
        component,
        channel: item.channel,
        sampleRate: item.sampleRate,
        sampleCount: item.samples.length,
        dataAgeMs: Math.max(0, now - item.lastSampleAt),
        fresh: now >= item.lastSampleAt && now - item.lastSampleAt <= this.maxAgeMs,
        operationalFresh: now >= item.lastSampleAt && now - item.lastSampleAt <= this.operationalFreshMs
      }));
      return {
        stationId: state.stationId,
        location: state.location,
        channelPrefix: state.channelPrefix,
        components,
        componentsReady: ['E', 'N', 'Z'].every(code => components.some(item => item.component === code && item.fresh && item.sampleCount >= 1.5 * item.sampleRate)),
        operationallyFresh: ['E', 'N', 'Z'].every(code => components.some(item => item.component === code && item.operationalFresh && item.sampleCount >= 1.5 * item.sampleRate)),
        latestResult: state.latestResult ? {
          accepted: state.latestResult.accepted,
          phaseConfirmed: false,
          warningEligible: false,
          operationalFresh: state.latestResult.operationalFresh === true,
          delayed: state.latestResult.delayed === true,
          dataAgeMs: state.latestResult.dataAgeMs ?? null,
          timestamp: state.latestResult.timestamp || null,
          reason: state.latestResult.reason || null,
          signalToNoiseRatio: state.latestResult.signalToNoiseRatio || null
        } : null
      };
    });
    return {
      componentRecords: this.componentRecords,
      alignedWindows: this.alignedWindows,
      onsetCandidates: this.onsetCandidates,
      stationCount: stations.length,
      researchReadyThreeComponentStations: stations.filter(item => item.componentsReady).length,
      freshThreeComponentStations: stations.filter(item => item.operationallyFresh).length,
      lastComponentAt: this.lastComponentAt,
      lastAlignedAt: this.lastAlignedAt,
      lastCandidateAt: this.lastCandidateAt,
      lastError: this.lastError,
      stations
    };
  }
}

module.exports = { SeedLinkThreeComponentResearch };
