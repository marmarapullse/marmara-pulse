'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EarlyWarningEngine, PWavePicker, forecastAtLocation } = require('./early-warning-engine');

function frameFor(station, startAt, arrivalAt, now) {
  const sampleRate = 100;
  const count = 1000;
  const samples = Array.from({ length: count }, (_, i) => {
    const at = startAt + i / sampleRate * 1000;
    const noise = 0.00004 * Math.sin(i * 0.71) + 0.00003 * Math.sin(i * 1.37);
    if (at < arrivalAt) return noise;
    const elapsed = (at - arrivalAt) / 1000;
    return noise + 0.004 * Math.sin(2 * Math.PI * 8 * elapsed);
  });
  return {
    type: 'waveform',
    station: { network: 'TU', code: station.id, lat: station.lat, lon: station.lon },
    component: 'Z',
    timestamp: startAt,
    sampleRate,
    unit: 'g',
    calibrated: true,
    responseCorrected: true,
    samples
  };
}

test('P-wave picker rejects stale and uncalibrated data', () => {
  const picker = new PWavePicker();
  const now = Date.now();
  const base = frameFor({ id: 'A', lat: 40.7, lon: 30.4 }, now - 17000, now - 14000, now);
  assert.equal(picker.ingest({ ...base, calibrated: false }, now).reason, 'uncalibrated-or-invalid-frame');
  assert.equal(picker.ingest(base, now).reason, 'stale-waveform');
});

test('quiet waveform does not produce a P-wave trigger', () => {
  const picker = new PWavePicker();
  const now = Date.now();
  const frame = frameFor({ id: 'A', lat: 40.7, lon: 30.4 }, now - 10000, now + 10000, now);
  frame.samples = frame.samples.map((_, i) => 0.00003 * Math.sin(i * 0.71));
  const result = picker.ingest(frame, now);
  assert.equal(result.accepted, true);
  assert.equal(result.trigger, null);
});

test('five independent fresh P triggers locate a synthetic event and forecast S arrival', () => {
  const engine = new EarlyWarningEngine({ gridStepDeg: 0.025, maxLocationResidualSec: 1.5 });
  const now = Date.now();
  const startAt = now - 10000;
  const originAt = startAt + 1000;
  const source = { lat: 40.70, lon: 30.40 };
  const stations = [
    { id: 'A', lat: 40.55, lon: 30.20 },
    { id: 'B', lat: 40.85, lon: 30.20 },
    { id: 'C', lat: 40.55, lon: 30.60 },
    { id: 'D', lat: 40.85, lon: 30.60 },
    { id: 'E', lat: 40.70, lon: 30.78 }
  ];
  let event = null;
  for (const station of stations) {
    const distanceKm = require('./early-warning-engine').haversineKm(source, station);
    const pArrivalAt = originAt + Math.hypot(distanceKm, 10) / 6 * 1000;
    const result = engine.ingest(frameFor(station, startAt, pArrivalAt, now), now);
    if (result.event) event = result.event;
  }
  assert.ok(event, 'expected a multi-station P-wave candidate');
  assert.equal(event.status, 'candidate-not-public-alert');
  assert.equal(event.stationCount, 5);
  assert.ok(Math.abs(event.lat - source.lat) < 0.15);
  assert.ok(Math.abs(event.lon - source.lon) < 0.15);
  const forecast = forecastAtLocation(event, { lat: 41.45, lon: 30.40 }, now);
  assert.ok(forecast);
  assert.ok(forecast.distanceKm > 50);
  assert.ok(Number.isFinite(forecast.usefulLeadTimeSec));
});
