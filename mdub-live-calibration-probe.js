'use strict';

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
if (typeof globalThis.Element === 'undefined') globalThis.Element = class Element {};
if (typeof globalThis.HTMLElement === 'undefined') globalThis.HTMLElement = class HTMLElement extends globalThis.Element {};
if (typeof globalThis.customElements === 'undefined') globalThis.customElements = { define() {}, get() { return undefined; } };

const spPromise = import('seisplotjs/nodeonly');
const fs = require('node:fs');
const path = require('node:path');
const { DOMParser } = require('@xmldom/xmldom');
const { installStationXmlDomCompatibility } = require('./stationxml-node');
const { fetchFdsnFromProviders } = require('./fdsn-fetch');
const { buildEvalrespUrl, parseEvalrespComplex, deconvolvePackedSpectrum } = require('./evalresp-client');
const { normalizePhysicalUnit } = require('./station-calibration');

const CAPTURE_DIR = process.env.CAPTURE_DIR || 'seedlink-captures';
const OUTPUT = process.env.OUTPUT_FILE || 'mdub-live-calibration-report.json';
const PROVIDERS = [
  { name:'EIDA Federator', base:'https://federator.orfeus-eu.org' },
  { name:'EarthScope', base:'https://service.earthscope.org' },
  { name:'KOERI EIDA', base:'https://eida.koeri.boun.edu.tr' }
];
const EXPECTED_CHANNELS = ['HHZ','HHN','HHE'];

function timeMillis(value) {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function isoForEvalresp(value) {
  return new Date(value).toISOString().replace(/\.\d{3}Z$/, '').replace(/-/g, '.');
}

async function fetchResponse(sp, q, seis) {
  const startMillis = timeMillis(seis.startTime);
  if (!Number.isFinite(startMillis)) throw new Error('Gerçek MiniSEED başlangıç zamanı okunamadı.');
  const dayStart = Math.floor(startMillis / 86400e3) * 86400e3;
  const params = new URLSearchParams({
    network:q.network,station:q.station,location:q.location || '--',channel:q.channel,
    starttime:new Date(dayStart).toISOString().slice(0,19),
    endtime:new Date(dayStart+48*3600e3).toISOString().slice(0,19),
    level:'response',format:'xml'
  });
  const result = await fetchFdsnFromProviders('station',params,PROVIDERS,{
    timeoutMs:20000,accept:'application/xml, text/xml'
  });
  if (!/<FDSNStationXML\b/.test(result.data) || !/<Response\b/.test(result.data)) {
    throw new Error('Geçerli tam StationXML yanıtı dönmedi: '+result.provider);
  }
  const doc = new DOMParser({errorHandler:{
    warning:()=>{},
    error:message=>{throw new Error(message);},
    fatalError:message=>{throw new Error(message);}
  }}).parseFromString(result.data,'application/xml');
  installStationXmlDomCompatibility(doc);
  const inventory = sp.stationxml.parseStationXml(doc);
  const candidates = [...sp.stationxml.findChannels(inventory,q.network,q.station,q.location,q.channel)];
  const channel = candidates.find(item =>
    item.response &&
    item.codes &&
    item.codes()===seis.codes() &&
    typeof item.isActiveAt==='function' &&
    item.isActiveAt(seis.startTime) && item.isActiveAt(seis.endTime)
  );
  if (!channel?.response) throw new Error('Gerçek MiniSEED zaman aralığıyla eşleşen etkin StationXML response bulunamadı.');
  return { provider:result.provider, xml:result.data, channel };
}

async function processChannel(sp, filePath, channelCode) {
  const result = {
    station:'KO.MDUB',channel:channelCode,file:filePath,stationXmlProvider:null,
    records:0,sampleRateHz:null,sampleCount:0,startTime:null,endTime:null,
    contiguous:false,inputUnits:null,responseStages:null,evalresp:null,calibration:null,errors:[]
  };
  try {
    const raw = fs.readFileSync(filePath);
    const parser = sp.miniseed || sp;
    const parseRecords = parser.parseDataRecords;
    if (typeof parseRecords !== 'function' || typeof parser.byChannel !== 'function' || typeof parser.merge !== 'function') {
      throw new Error('SeisplotJS MiniSEED parser APIsı eksik.');
    }
    const records = parseRecords(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));
    if (!records?.length) throw new Error('Dosyadan çözülebilir MiniSEED kaydı çıkmadı.');
    result.records = records.length;
    const byChannel = parser.byChannel(records);
    if (byChannel.size !== 1) throw new Error('Bir kanal dosyasında '+byChannel.size+' farklı kanal bulundu.');
    let seis = parser.merge([...byChannel.values()][0]);
    if (!seis) throw new Error('MiniSEED kayıtları birleştirilemedi.');
    result.contiguous = !!seis.isContiguous();
    if (!result.contiguous) {
      const segments = [...seis.segments].filter(segment=>segment?.y?.length>=20).sort((a,b)=>b.y.length-a.y.length);
      if (!segments.length) throw new Error('MiniSEED parçalarında kalibrasyona yetecek kesintisiz pencere yok.');
      seis = new sp.seismogram.Seismogram(segments[0]);
    }

    const q = { network:'KO',station:'MDUB',location:seis.locationCode||'',channel:channelCode };
    const response = await fetchResponse(sp,q,seis);
    const ch = response.channel;
    result.stationXmlProvider = response.provider;
    result.sampleRateHz = Number(seis.sampleRate);
    result.sampleCount = Number(seis.y?.length || 0);
    result.startTime = seis.startTime?.toISO ? seis.startTime.toISO() : new Date(timeMillis(seis.startTime)).toISOString();
    result.endTime = seis.endTime?.toISO ? seis.endTime.toISO() : new Date(timeMillis(seis.endTime)).toISOString();
    result.inputUnits = ch.response.instrumentSensitivity?.inputUnits || null;
    result.normalizedInputUnits = normalizePhysicalUnit(result.inputUnits);
    result.sensitivity = Number(ch.response.instrumentSensitivity?.sensitivity);
    result.responseStages = Array.isArray(ch.response.stages) ? ch.response.stages.length : 0;

    const fsHz = Number(seis.sampleRate);
    if (!Number.isFinite(fsHz) || fsHz < 20 || fsHz > 500) throw new Error('Gerçek MiniSEED örnekleme hızı geçersiz: '+fsHz);
    const demeaned = sp.filter.rMean(seis);
    const tapered = sp.taper.taper(demeaned);
    const values = Array.from(tapered.y||[]);
    if (values.length < 20) throw new Error('Demean/taper sonrası gerçek örnek sayısı 20 altında.');
    const packed = sp.fft.calcDFT(Float32Array.from(values));
    const fftLength = packed.length;
    const startMillis = timeMillis(seis.startTime);
    const url = buildEvalrespUrl({
      network:'KO',station:'MDUB',location:q.location,channel:channelCode,
      time:isoForEvalresp(startMillis),sampleRate:fsHz,fftLength
    });
    const evalrespResponse = await fetch(url,{
      headers:{Accept:'text/plain'},signal:AbortSignal.timeout(20000)
    });
    const evalrespBody = await evalrespResponse.text();
    if (!evalrespResponse.ok) throw new Error('Evalresp HTTP '+evalrespResponse.status+': '+evalrespBody.slice(0,200).replace(/\s+/g,' '));
    const rows = parseEvalrespComplex(evalrespBody,fftLength/2,fsHz/fftLength);
    result.evalresp = {
      ok:true,provider:'EarthScope IRISWS evalresp',rows:rows.length,fftLength,
      minFrequency:rows[0]?.frequency,maxFrequency:rows[rows.length-1]?.frequency
    };
    const nyquist=fsHz/2;
    const lowCut=Math.max(0.005,fsHz/1000);
    const lowPass=Math.max(lowCut*2,fsHz/500);
    const highPass=nyquist*0.80;
    const highCut=nyquist*0.90;
    const correctedPacked=deconvolvePackedSpectrum(
      packed,rows,fsHz,{lowCut,lowPass,highPass,highCut},1e-3
    );
    const corrected=sp.fft.inverseDFT(correctedPacked,values.length);
    for(let i=0;i<corrected.length;i++) corrected[i]*=packed.length;
    if (!corrected.length || !Array.from(corrected).every(Number.isFinite)) {
      throw new Error('Gerçek waveform dekonvolüsyon çıktısı geçersiz veya sonlu değil.');
    }
    const trimEdge=Math.min(Math.floor(corrected.length*0.05)+1,Math.floor(corrected.length/4));
    const trimmed=Array.from(corrected).slice(trimEdge,corrected.length-trimEdge);
    if (trimmed.length<20) throw new Error('Kenar kırpmasından sonra gerçek kalibre örnek sayısı çok az.');
    const rms=Math.sqrt(trimmed.reduce((sum,value)=>sum+value*value,0)/trimmed.length);
    const peak=Math.max(...trimmed.map(Math.abs));
    result.calibration={
      ok:true,method:'EarthScope Evalresp full-stage response + production-equivalent frequency-domain deconvolution',
      outputUnits:'m/s²',inputUnits:result.inputUnits,responseStages:result.responseStages,
      lowCutHz:lowCut,highCutHz:highCut,trimEdgeSamples:trimEdge,
      calibratedSampleCount:trimmed.length,rmsAcceleration:rms,peakAbsoluteAcceleration:peak,allFinite:true
    };
  } catch(error) {
    result.errors.push(error?.message || String(error));
  }
  return result;
}

(async()=>{
  const sp = await spPromise;
  const report={
    name:'KO.MDUB real MiniSEED end-to-end calibration',
    source:'EarthScope official SeedLink Python client',
    sourceIsLiveStream:true,
    calibrationUsesCapturedRealMiniSEED:true,
    startedAt:new Date().toISOString(),
    channels:[]
  };
  for(const channel of EXPECTED_CHANNELS){
    const filePath=path.join(CAPTURE_DIR,'KO_MDUB_'+channel+'.mseed');
    if(!fs.existsSync(filePath)){
      report.channels.push({station:'KO.MDUB',channel,errors:['Resmi SeedLink istemcisi bu bileşenden ham kayıt yakalamadı.']});
      continue;
    }
    report.channels.push(await processChannel(sp,filePath,channel));
  }
  report.completedAt=new Date().toISOString();
  report.summary={
    channelsCaptured:report.channels.filter(x=>x.records>0).length,
    channelsCalibrated:report.channels.filter(x=>x.calibration?.ok).length,
    channelsFailed:report.channels.filter(x=>x.errors.length>0).length
  };
  const json=JSON.stringify(report,null,2);
  fs.writeFileSync(OUTPUT,json+'\n');
  process.stdout.write(json+'\n');
  if (report.summary.channelsCalibrated !== EXPECTED_CHANNELS.length) process.exitCode = 1;
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
