'use strict';

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

if (typeof globalThis.Element === 'undefined') globalThis.Element = class Element {};
if (typeof globalThis.HTMLElement === 'undefined') globalThis.HTMLElement = class HTMLElement extends globalThis.Element {};
if (typeof globalThis.customElements === 'undefined') globalThis.customElements = { define() {}, get() { return undefined; } };

let sp;
const spPromise = import('seisplotjs/nodeonly');
const { DOMParser } = require('@xmldom/xmldom');
const { installStationXmlDomCompatibility } = require('./stationxml-node');
const { fetchFdsnFromProviders } = require('./fdsn-fetch');
const { buildEvalrespUrl, parseEvalrespComplex, deconvolvePackedSpectrum } = require('./evalresp-client');
const { validateSupportedResponse, normalizePhysicalUnit } = require('./station-calibration');

const providers = [
  { name: 'EIDA Federator', base: 'https://federator.orfeus-eu.org' },
  { name: 'EarthScope', base: 'https://service.earthscope.org' },
  { name: 'KOERI EIDA', base: 'https://eida.koeri.boun.edu.tr' }
];
const channels = (process.env.CHANNELS || 'HHZ,HHN,HHE').split(',').map(x => x.trim().toUpperCase()).filter(Boolean);
const startTime = process.env.RECORD_START || '2026-12-26T21:47:30';
const endTime = process.env.RECORD_END || '2026-12-26T21:49:00';
const sampleRate = Number(process.env.SAMPLE_RATE || 100);
const fftLength = Number(process.env.FFT_LENGTH || 1024);
const output = process.env.OUTPUT_FILE || 'mdub-calibration-report.json';

async function probeChannel(channel) {
  const result = {
    station: 'KO.MDUB',
    channel,
    startTime,
    endTime,
    sampleRate,
    stationXml: { ok: false, provider: null, responseFound: false, stageCount: null },
    evalresp: { ok: false, frequencyCount: 0, minFrequency: null, maxFrequency: null },
    deconvolution: { ok: false },
    errors: []
  };
  const params = new URLSearchParams({
    network: 'KO',
    station: 'MDUB',
    location: '--',
    channel,
    starttime: startTime,
    endtime: endTime,
    level: 'response',
    format: 'xml',
    includerestricted: 'false',
    nodata: '404'
  });
  let stationXml;
  try {
    stationXml = await fetchFdsnFromProviders(
      'station',
      params,
      providers,
      { timeoutMs: 20000, accept: 'application/xml, text/xml' }
    );
    result.stationXml.provider = stationXml.provider;
    if (!/<FDSNStationXML\b/.test(stationXml.data)) throw new Error('StationXML kökü yok.');
    if (!/<Response\b/.test(stationXml.data)) throw new Error('StationXML channel Response bölümü yok.');
    const doc = new DOMParser({
      errorHandler: {
        warning: () => {},
        error: message => { throw new Error(message); },
        fatalError: message => { throw new Error(message); }
      }
    }).parseFromString(stationXml.data, 'application/xml');
    installStationXmlDomCompatibility(doc);
    const inventory = sp.stationxml.parseStationXml(doc);
    const candidates = [...sp.stationxml.findChannels(inventory, 'KO', 'MDUB', '', channel)];
    const at = new Date(startTime + 'Z');
    const until = new Date(endTime + 'Z');
    const selected = candidates.find(item =>
      item.response &&
      item.codes &&
      item.codes().includes('KO.MDUB') &&
      (typeof item.isActiveAt !== 'function' || (item.isActiveAt(at) && item.isActiveAt(until)))
    );
    if (!selected?.response) throw new Error('İstenen zaman aralığıyla eşleşen etkin kanal response nesnesi bulunamadı.');
    result.stationXml.ok = true;
    result.stationXml.responseFound = true;
    result.stationXml.channelCodes = selected.codes();
    result.stationXml.latitude = Number(selected.latitude);
    result.stationXml.longitude = Number(selected.longitude);
    result.stationXml.sensitivity = Number(selected.response.instrumentSensitivity?.sensitivity);
    result.stationXml.inputUnits = selected.response.instrumentSensitivity?.inputUnits;
    result.stationXml.normalizedInputUnits = normalizePhysicalUnit(result.stationXml.inputUnits);
    const stages = Array.isArray(selected.response.stages) ? selected.response.stages : [];
    result.stationXml.stageCount = stages.length;
    result.stationXml.stageTypes = stages.map(stage => {
      const filter = stage?.filter;
      if (!filter) return 'gain-only';
      const name = filter.constructor?.name || 'unknown';
      if (Array.isArray(filter.poles) && Array.isArray(filter.zeros)) return name + ':poles-zeros';
      if (Array.isArray(filter.numerator) || Array.isArray(filter.denominator)) return name + ':coefficients';
      if (Array.isArray(filter.coefficients)) return name + ':FIR';
      return name;
    });
    result.stationXml.localPzSupport = validateSupportedResponse(selected.response) === null;
    result.stationXml.localPzReason = validateSupportedResponse(selected.response);

    const evalrespUrl = buildEvalrespUrl({
      network: 'KO', station: 'MDUB', location: '', channel,
      time: startTime,
      sampleRate,
      fftLength
    });
    result.evalresp.url = evalrespUrl;
    const response = await fetch(evalrespUrl, {
      headers: { Accept: 'text/plain' },
      signal: AbortSignal.timeout(25000)
    });
    const body = await response.text();
    if (!response.ok) throw new Error('EarthScope Evalresp HTTP ' + response.status + ': ' + body.slice(0, 250).replace(/\s+/g, ' '));
    const rows = parseEvalrespComplex(body, fftLength / 2, sampleRate / fftLength);
    result.evalresp.ok = true;
    result.evalresp.frequencyCount = rows.length;
    result.evalresp.minFrequency = rows[0]?.frequency ?? null;
    result.evalresp.maxFrequency = rows[rows.length - 1]?.frequency ?? null;
    result.evalresp.responseMinMagnitude = Math.min(...rows.map(row => Math.hypot(row.real, row.imag)));
    result.evalresp.responseMaxMagnitude = Math.max(...rows.map(row => Math.hypot(row.real, row.imag)));
    const packed = new Float32Array(fftLength);
    packed[8] = 1;
    packed[fftLength - 8] = 1;
    const nyquist = sampleRate / 2;
    const corners = {
      lowCut: Math.max(0.005, sampleRate / 1000),
      lowPass: Math.max(Math.max(0.005, sampleRate / 1000) * 2, sampleRate / 500),
      highPass: nyquist * 0.80,
      highCut: nyquist * 0.90
    };
    const corrected = deconvolvePackedSpectrum(packed, rows, sampleRate, corners, 1e-3);
    result.deconvolution.ok = Array.from(corrected).every(Number.isFinite);
    result.deconvolution.nonZeroValues = Array.from(corrected).filter(x => x !== 0).length;
  } catch (error) {
    result.errors.push(error?.message || String(error));
  }
  return result;
}

(async () => {
  sp = await spPromise;
  const report = {
    name: 'KO.MDUB StationXML + EarthScope Evalresp verification',
    startedAt: new Date().toISOString(),
    target: { network: 'KO', station: 'MDUB', location: '--', channels },
    recordsObservedSeparately: {
      source: 'EarthScope/seedlink-client 0.3.0',
      sourceEvidence: 'Official-client probe decoded MiniSEED records from KO.MDUB at 100 Hz',
      waveformSamplesUsedForThisCalibration: false
    },
    checks: []
  };
  for (const channel of channels) report.checks.push(await probeChannel(channel));
  report.completedAt = new Date().toISOString();
  report.summary = {
    stationXmlChannels: report.checks.filter(x => x.stationXml.ok).length,
    evalrespChannels: report.checks.filter(x => x.evalresp.ok).length,
    deconvolutionChannels: report.checks.filter(x => x.deconvolution.ok).length,
    localPzOnlyChannels: report.checks.filter(x => x.stationXml.ok && x.stationXml.localPzSupport).length
  };
  const body = JSON.stringify(report, null, 2);
  require('node:fs').writeFileSync(output, body + '\n');
  process.stdout.write(body + '\n');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
