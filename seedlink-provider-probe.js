'use strict';

const fs = require('node:fs');
const WebSocket = require('ws');
const { parseSeedLinkPacket, isSeedLinkHelloFrame } = require('./seedlink-client');
const { DEFAULT_SEEDLINK_ENDPOINTS } = require('./seedlink-providers');
const { REGIONAL_STATION_IDS } = require('./regional-network');

const CONNECT_TIMEOUT_MS = Number(process.env.SEEDLINK_PROBE_CONNECT_TIMEOUT_MS) || 10000;
const COMMAND_TIMEOUT_MS = Number(process.env.SEEDLINK_PROBE_COMMAND_TIMEOUT_MS) || 5000;
const PACKET_WINDOW_MS = Number(process.env.SEEDLINK_PROBE_PACKET_WINDOW_MS) || 15000;
const outputPath = process.env.OUTPUT_FILE || 'seedlink-provider-report.json';

function normalizeStationId(value) {
  const raw = String(value || '').trim().toUpperCase();
  if (raw.includes('.')) {
    const parts = raw.split('.');
    if (parts.length >= 2) return parts[0] + '.' + parts[1];
  }
  const parts = raw.split('_');
  return parts.length >= 2 ? parts[0] + '.' + parts[1] : '';
}

function selectRegionalStationIds(info, allowed = REGIONAL_STATION_IDS) {
  const stations = Array.isArray(info?.station) ? info.station : [];
  return [...new Set(stations
    .map(item => normalizeStationId(item?.id))
    .filter(id => id && allowed.has(id)))].sort();
}

function connectionUrls(provider) {
  const urls = [provider.url];
  if (provider.url.startsWith('wss://eida.orfeus-eu.org:18000')) {
    urls.push(provider.url.replace(/^wss:/, 'ws:'));
  }
  return [...new Set(urls)];
}

function messageLine(message) {
  return (message.isBinary ? message.buffer.toString('ascii') : message.text).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').trim();
}

function isTextCommandReply(message) {
  return /^(OK|ERROR)\b/i.test(messageLine(message));
}
function parseInfoMessage(message) {
  if (!message.isBinary) return null;
  const packet = parseSeedLinkPacket(message.buffer);
  if (!packet || packet.format !== 'J') return null;
  try {
    return { packet, json: JSON.parse(packet.payload.toString('utf8')) };
  } catch {
    return { packet, error: 'INFO STATIONS JSON parse edilemedi.' };
  }
}

class MessageQueue {
  constructor(ws) {
    this.messages = [];
    this.waiters = [];
    this.transcript = [];
    this.failure = null;
    ws.on('message', (data, isBinary) => {
      const buffer = Buffer.from(data);
      const message = { buffer, isBinary: Boolean(isBinary), text: isBinary ? '' : buffer.toString('utf8') };
      this.transcript.push({ kind: message.isBinary ? 'binary' : 'text', length: buffer.length, preview: message.isBinary ? buffer.subarray(0, 40).toString('hex') : message.text.slice(0, 180).replace(/\r/g, '<CR>').replace(/\n/g, '<LF>') });
      if (this.transcript.length > 50) this.transcript.shift();
      this.messages.push(message);
      this.flush();
    });
    ws.on('error', error => {
      this.failure = error;
      this.flush();
    });
    ws.on('close', (code, reason) => {
      this.failure ||= new Error('WebSocket kapandı: ' + code + ' ' + String(reason || ''));
      this.flush();
    });
  }

  flush() {
    for (let i = 0; i < this.waiters.length;) {
      const waiter = this.waiters[i];
      const index = this.messages.findIndex(waiter.predicate);
      if (index >= 0) {
        const [message] = this.messages.splice(index, 1);
        this.waiters.splice(i, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      } else if (this.failure) {
        this.waiters.splice(i, 1);
        clearTimeout(waiter.timer);
        waiter.reject(this.failure);
      } else {
        i++;
      }
    }
  }

  waitFor(predicate, timeoutMs, label) {
    const index = this.messages.findIndex(predicate);
    if (index >= 0) return Promise.resolve(this.messages.splice(index, 1)[0]);
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      const waiter = {
        predicate, resolve, reject,
        timer: setTimeout(() => {
          const at = this.waiters.indexOf(waiter);
          if (at >= 0) this.waiters.splice(at, 1);
          reject(new Error(label + ' zaman aşımı (' + timeoutMs + ' ms)'));
        }, timeoutMs)
      };
      this.waiters.push(waiter);
    });
  }
}

async function openSocket(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { handshakeTimeout: CONNECT_TIMEOUT_MS, perMessageDeflate: false, maxPayload: 2 * 1024 * 1024 });
    const timer = setTimeout(() => {
      try { ws.terminate(); } catch {}
      reject(new Error('WebSocket açılış zaman aşımı: ' + url));
    }, CONNECT_TIMEOUT_MS);
    ws.once('open', () => {
      clearTimeout(timer);
      resolve(ws);
    });
    ws.once('error', error => {
      clearTimeout(timer);
      reject(error);
    });
    ws.once('unexpected-response', (_request, response) => {
      clearTimeout(timer);
      reject(new Error('HTTP ' + response.statusCode + ' ' + response.statusMessage));
    });
  });
}

async function command(queue, ws, command) {
  ws.send(command + '\r\n');
  const reply = await queue.waitFor(isTextCommandReply, COMMAND_TIMEOUT_MS, command);
  const line = messageLine(reply);
  if (/^ERROR\b/i.test(line)) throw new Error(command + ' reddedildi: ' + line);
  return line;
}

async function probeConnection(provider, url) {
  const result = {
    provider: provider.name,
    url,
    transportConnected: false,
    helloReceived: false,
    protocolVersion: null,
    infoStationsReceived: false,
    providerStationCount: null,
    targetStationsOffered: [],
    stationSubscriptions: [],
    rawPacketsByStation: {},
    rawPacketCount: 0,
    errors: []
  };
  let ws;
  let queue = null;
  try {
    ws = await openSocket(url);
    result.transportConnected = true;
    queue = new MessageQueue(ws);
    ws.send('HELLO\r\n');
    const hello = await queue.waitFor(
      message => isSeedLinkHelloFrame(message.buffer) || /SeedLink\s+v/i.test(message.text),
      COMMAND_TIMEOUT_MS,
      'SeedLink HELLO'
    );
    result.helloReceived = true;
    const banner = hello.buffer.toString('utf8');
    const version = banner.match(/SeedLink\s+v([0-9.]+)/i);
    result.protocolVersion = version ? version[1] : 'banner-received';
    await command(queue, ws, 'SLPROTO 4.0');
    await command(queue, ws, 'USERAGENT marmara-pulse-provider-probe/1.0');

    ws.send('INFO STATIONS KO_*\\r\\n');
    let infoMessage = await queue.waitFor(
      message => Boolean(parseInfoMessage(message)) || (!message.isBinary && /^(OK|ERROR)\b/i.test(message.text.trim())),
      COMMAND_TIMEOUT_MS * 2,
      'INFO STATIONS KO_*'
    );
    if (!infoMessage.isBinary && /^ERROR\b/i.test(infoMessage.text.trim())) {
      throw new Error('INFO STATIONS reddedildi: ' + infoMessage.text.trim());
    }
    if (!infoMessage.isBinary && /^OK\b/i.test(infoMessage.text.trim())) {
      infoMessage = await queue.waitFor(
        message => Boolean(parseInfoMessage(message)) || (!message.isBinary && /^ERROR\b/i.test(message.text.trim())),
        COMMAND_TIMEOUT_MS * 2,
        'INFO STATIONS binary response'
      );
      if (!infoMessage.isBinary && /^ERROR\b/i.test(infoMessage.text.trim())) {
        throw new Error('INFO STATIONS reddedildi: ' + infoMessage.text.trim());
      }
    }
    const parsedInfo = parseInfoMessage(infoMessage);
    if (!parsedInfo?.json) throw new Error(parsedInfo?.error || 'INFO STATIONS yanıtı geçersiz.');
    result.infoStationsReceived = true;
    const listedStations = Array.isArray(parsedInfo.json.station) ? parsedInfo.json.station : [];
    result.providerStationCount = listedStations.length;
    result.targetStationsOffered = selectRegionalStationIds(parsedInfo.json);

    for (const stationId of result.targetStationsOffered) {
      const seedId = stationId.replace('.', '_');
      const sub = { station: stationId, stationAccepted: false, selectAccepted: false, dataAccepted: false, error: null };
      try {
        await command(queue, ws, 'STATION ' + seedId);
        sub.stationAccepted = true;
        await command(queue, ws, 'SELECT *_*_*_Z:native');
        sub.selectAccepted = true;
        await command(queue, ws, 'DATA');
        sub.dataAccepted = true;
      } catch (error) {
        sub.error = error.message;
      }
      result.stationSubscriptions.push(sub);
    }

    try { ws.send('END\r\n'); } catch {}
    const deadline = Date.now() + PACKET_WINDOW_MS;
    while (result.subscribedStations.length > 0 && Date.now() < deadline) {
      const remaining = deadline - Date.now();
      try {
        const message = await queue.waitFor(
          candidate => candidate.isBinary && Boolean(parseSeedLinkPacket(candidate.buffer)),
          Math.min(remaining, 1000),
          'waveform packet window'
        );
        const packet = parseSeedLinkPacket(message.buffer);
        if (!packet || packet.format === 'J') continue;
        const stationId = normalizeStationId(packet.stationId);
        if (!REGIONAL_STATION_IDS.has(stationId)) continue;
        result.rawPacketsByStation[stationId] = (result.rawPacketsByStation[stationId] || 0) + 1;
        result.rawPacketCount++;
      } catch (error) {
        if (!/zaman aşımı/.test(error.message)) {
          result.errors.push(error.message);
          break;
        }
      }
    }
  } catch (error) {
    result.errors.push(error.message || String(error));
  } finally {
    try { ws?.close(1000, 'provider probe complete'); } catch {}
    setTimeout(() => { try { ws?.terminate(); } catch {} }, 150).unref?.();
  }
  result.protocolMessages = queue?.transcript || [];
  result.rawStationsSeen = Object.keys(result.rawPacketsByStation).sort();
  result.subscribedStations = result.stationSubscriptions.filter(item => item.dataAccepted).map(item => item.station);
  result.completedAt = new Date().toISOString();
  return result;
}

async function runProbe(providers = DEFAULT_SEEDLINK_ENDPOINTS) {
  const report = {
    name: 'Marmara Pulse public SeedLink provider verification',
    region: ['Sakarya', 'Düzce', 'Bolu'],
    stations: [...REGIONAL_STATION_IDS].sort(),
    startedAt: new Date().toISOString(),
    packetWindowMs: PACKET_WINDOW_MS,
    providers: []
  };
  for (const provider of providers) {
    let selected = null;
    for (const url of connectionUrls(provider)) {
      selected = await probeConnection(provider, url);
      report.providers.push(selected);
      if (selected.helloReceived) break;
    }
  }
  report.completedAt = new Date().toISOString();
  report.summary = {
    providersTransportConnected: report.providers.filter(item => item.transportConnected).length,
    providersWithHandshake: report.providers.filter(item => item.helloReceived).length,
    providersWithTargetStations: report.providers.filter(item => item.targetStationsOffered.length > 0).length,
    providersWithRawTargetPackets: report.providers.filter(item => item.rawPacketCount > 0).length,
    totalRawTargetPackets: report.providers.reduce((sum, item) => sum + item.rawPacketCount, 0)
  };
  return report;
}

module.exports = { normalizeStationId, selectRegionalStationIds, connectionUrls, messageLine, runProbe };

if (require.main === module) {
  runProbe().then(report => {
    const serialized = JSON.stringify(report, null, 2);
    fs.writeFileSync(outputPath, serialized + '\n');
    process.stdout.write(serialized + '\n');
    if (!report.summary.providersConnected) process.exitCode = 1;
  }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
