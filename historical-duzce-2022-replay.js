'use strict';

const fs = require('node:fs');
const { EarlyWarningEngine, haversineKm, forecastAtLocation } = require('./early-warning-engine');

const payload = JSON.parse(fs.readFileSync('historical-duzce-2022-waveforms.json', 'utf8'));
const event = payload.event;
const sampleFrames = [];
for (const trace of payload.traces) {
  const rate = Number(trace.sampleRate);
  const blockSize = Math.max(20, Math.floor(rate * 1));
  for (let offset = 0; offset < trace.samples.length; offset += blockSize) {
    const samples = trace.samples.slice(offset, offset + blockSize);
    if (samples.length < 20) continue;
    sampleFrames.push({
      type: 'waveform',
      station: trace.station,
      component: 'Z',
      timestamp: trace.startTimeMs + offset / rate * 1000,
      sampleRate: rate,
      unit: 'm/s2',
      calibrated: true,
      responseCorrected: true,
      samples
    });
  }
}
sampleFrames.sort((a, b) =>
  (a.timestamp + (a.samples.length - 1) / a.sampleRate * 1000)
  - (b.timestamp + (b.samples.length - 1) / b.sampleRate * 1000)
);

function replay(delayMs) {
  const engine = new EarlyWarningEngine({
    minStations: 5,
    clusterWindowMs: 20000,
    maxTriggerAgeMs: 30000,
    maxLocationResidualSec: 1.5,
    picker: { maxAgeMs: 9999 }
  });
  let detected = null;
  let largestCluster = 0;
  const observedTriggers = [];
  for (const frame of sampleFrames) {
    const lastSampleAt = frame.timestamp + (frame.samples.length - 1) / frame.sampleRate * 1000;
    const now = lastSampleAt + delayMs;
    const result = engine.ingest(frame, now);
    if (result.trigger) observedTriggers.push(result.trigger);
    largestCluster = Math.max(largestCluster, result.clusterSize || engine.triggers.length);
    if (result.event) detected = result.event;
  }
  const triggers = observedTriggers.map(x => ({
    stationId: x.stationId,
    arrivalTime: new Date(x.arrivalTime).toISOString(),
    staLta: Number(x.staLta.toFixed(2)),
    bandHz: x.bandHz,
    dataAgeMs: x.dataAgeMs
  }));
  let errors = null;
  if (detected) {
    errors = {
      epicenterErrorKm: haversineKm({lat: detected.lat, lon: detected.lon}, {lat: event.lat, lon: event.lon}),
      originTimeErrorSec: (detected.originTimeMs - event.originTimeMs) / 1000
    };
  }
  const target100km = { lat: 40.836, lon: 32.16 };
  const targetForecast = detected ? forecastAtLocation(detected, target100km, detected.detectedAt) : null;
  return {
    delayMs,
    framesProcessed: sampleFrames.length,
    stationsWithWaveforms: engine.picker.states.size,
    triggerCount: triggers.length,
    largestCluster,
    triggers,
    detected,
    errors,
    target100km,
    target100kmForecast: targetForecast
  };
}

const result = {
  referenceEvent: event,
  source: payload.source,
  waveformStations: payload.traces.map(x => x.station.code),
  filterPickerReferencePicks: payload.filterPickerReferencePicks,
  fetchErrors: payload.errors,
  oneSecondDelay: replay(1000),
  eightSecondDelay: replay(8000)
};
console.log(JSON.stringify(result, null, 2));
fs.writeFileSync('historical-duzce-2022-replay-report.json', JSON.stringify(result, null, 2));
