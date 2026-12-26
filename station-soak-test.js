'use strict';

const baseUrl = String(process.env.BASE_URL || '').replace(/\/+$/, '');
const durationMs = Math.max(60_000, Number(process.env.DURATION_MINUTES || 60) * 60_000);
const intervalMs = Math.max(1000, Number(process.env.POLL_SECONDS || 5) * 1000);
const outputPath = process.env.OUTPUT_FILE || 'station-soak-report.json';
const { evaluateStationSoak } = require('./station-soak-evaluator');

if (!baseUrl) {
  console.error('BASE_URL gerekli. Örnek: BASE_URL=https://marmara-pulse-1.onrender.com npm run test:station-soak');
  process.exit(2);
}
let parsedBaseUrl;
try { parsedBaseUrl = new URL(baseUrl); }
catch { console.error('BASE_URL geçerli bir HTTPS URL olmalı.'); process.exit(2); }
if (parsedBaseUrl.protocol !== 'https:' || parsedBaseUrl.username || parsedBaseUrl.password || parsedBaseUrl.search || parsedBaseUrl.hash) {
  console.error('BASE_URL yalnızca kimlik bilgisi, sorgu veya parça içermeyen HTTPS URL olabilir.');
  process.exit(2);
}

const startedAt = Date.now();
const deadline = startedAt + durationMs;
const history = new Map();
const report = {
  test: 'Marmara Pulse regional station soak test',
  baseUrl,
  startedAt: new Date(startedAt).toISOString(),
  plannedDurationMs: durationMs,
  pollIntervalMs: intervalMs,
  pollCount: 0,
  failedPolls: 0,
  polls: [],
  stations: {}
};

function stationStats(id) {
  if (!history.has(id)) {
    history.set(id, { observations: 0, advancedSamples: 0, lastSampleAt: null, lastAdvanceObservedAt: null, longestAdvanceObservationGapMs: 0, duplicateSamplePolls: 0, livePolls: 0, delayedPolls: 0, gapEvents: 0, maxReportedGapMs: 0, sampleRates: new Set() });
  }
  return history.get(id);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function poll() {
  const pollStartedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.min(12000, intervalMs * 2));
  try {
    const response = await fetch(baseUrl + '/regional-stations', {
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: controller.signal
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const body = await response.json();
    if (!body || !Array.isArray(body.stations)) throw new Error('Yanıtta stations dizisi bulunamadı.');
    report.pollCount++;
    const observedAt = Date.now();
    for (const station of body.stations) {
      const stat = stationStats(station.id);
      stat.observations++;
      if (station.status === 'live') stat.livePolls++;
      else if (station.status === 'delayed') stat.delayedPolls++;
      const sampleAt = Number(station.lastSampleAt);
      if (Number.isFinite(sampleAt) && sampleAt > 0) {
        if (stat.lastSampleAt === sampleAt) {
          stat.duplicateSamplePolls++;
        } else {
          if (stat.lastAdvanceObservedAt != null) {
            const advanceGap = observedAt - stat.lastAdvanceObservedAt;
            stat.longestAdvanceObservationGapMs = Math.max(stat.longestAdvanceObservationGapMs, advanceGap);
          }
          stat.advancedSamples++;
          stat.lastAdvanceObservedAt = observedAt;
          stat.lastSampleAt = sampleAt;
          if (station.gapDetected === true) {
            stat.gapEvents += 1;
            stat.maxReportedGapMs = Math.max(stat.maxReportedGapMs, Number(station.gapMs) || 0);
          }
        }
      }
      const rate = Number(station.sampleRate);
      if (Number.isFinite(rate) && rate > 0) stat.sampleRates.add(rate);
    }
    report.polls.push({
      at: new Date(observedAt).toISOString(),
      requestMs: observedAt - pollStartedAt,
      transportConnected: body.source?.transportConnected === true,
      handshakeReady: body.source?.handshakeReady === true,
      liveStationCount: Number(body.summary?.liveStationCount) || 0,
      measuredStationCount: Number(body.summary?.measuredStationCount) || 0
    });
    console.log(new Date(observedAt).toISOString() + ' live=' + (body.summary?.liveStationCount ?? 0) + '/' + body.stations.length + ' transport=' + !!body.source?.transportConnected);
  } catch (error) {
    report.failedPolls++;
    report.polls.push({ at: new Date().toISOString(), error: error?.message || String(error) });
    console.error('İstasyon kontrolü başarısız:', error?.message || error);
  } finally {
    clearTimeout(timeout);
  }
}

(async () => {
  await poll();
  while (Date.now() < deadline) {
    await sleep(Math.min(intervalMs, Math.max(0, deadline - Date.now())));
    if (Date.now() < deadline) await poll();
  }
  report.endedAt = new Date().toISOString();
  report.actualDurationMs = Date.now() - startedAt;
  for (const [id, stat] of history) {
    report.stations[id] = {
      ...stat,
      sampleRates: [...stat.sampleRates].sort((a, b) => a - b),
      livePollRatio: stat.observations ? stat.livePolls / stat.observations : 0
    };
    delete report.stations[id].lastAdvanceObservedAt;
    delete report.stations[id].lastSampleAt;
  }
  report.summary = evaluateStationSoak(report, {
    minPollSuccessRatio: Number(process.env.MIN_POLL_SUCCESS_RATIO || 0.99),
    minLivePollRatio: Number(process.env.MIN_LIVE_POLL_RATIO || 0.95),
    minFreshStations: Number(process.env.MIN_FRESH_STATIONS || 4),
    minAdvancingSamples: Number(process.env.MIN_ADVANCING_SAMPLES || 10),
    maxAllowedGapMs: Number(process.env.MAX_ALLOWED_SAMPLE_GAP_MS || 2000),
    minimumDurationRatio: Number(process.env.MIN_DURATION_RATIO || 0.99)
  });
  const fs = require('node:fs');
  fs.writeFileSync(outputPath, JSON.stringify(report, null, 2));
  console.log('60 dakika testi ' + (report.summary.passed ? 'GEÇTİ' : 'KALDI') + '. Rapor: ' + outputPath);
  console.log('Başarılı sorgu oranı: ' + (report.summary.pollSuccessRatio * 100).toFixed(2) + '%');
  console.log('Taze ve ilerleyen istasyon: ' + report.summary.passingFreshStations.length + '/' + report.summary.stationsObserved);
  if (!report.summary.passed) process.exitCode = 1;
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
