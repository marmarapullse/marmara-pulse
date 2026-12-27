'use strict';

const fs = require('node:fs');
const dns = require('node:dns').promises;
const WebSocket = require('ws');
const net = require('node:net');
const { parseSeedLinkPacket, isSeedLinkHelloFrame } = require('./seedlink-client');
const { SeedLinkTlsTransport } = require('./seedlink-tls-transport');
const { DEFAULT_SEEDLINK_ENDPOINTS, EXPERIMENTAL_TLS_ENDPOINT } = require('./seedlink-providers');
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

function miniSeed2ChannelCode(payload) {
  const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(payload || []);
  if (bytes.length < 20) return null;
  const channel = bytes.subarray(15, 18).toString('ascii').trim().toUpperCase();
  return /^[A-Z0-9]{3}$/.test(channel) ? channel : null;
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
    rawChannelsByStation: {},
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

    ws.send('INFO STATIONS KO_*\r\n');
    let parsedInfo = null;
    try {
      const infoMessage = await queue.waitFor(
        message => Boolean(parseInfoMessage(message)) || messageLine(message).startsWith('ERROR'),
        COMMAND_TIMEOUT_MS * 2,
        'INFO STATIONS KO_*'
      );
      if (messageLine(infoMessage).startsWith('ERROR')) throw new Error(messageLine(infoMessage));
      parsedInfo = parseInfoMessage(infoMessage);
      if (!parsedInfo?.json) throw new Error(parsedInfo?.error || 'INFO STATIONS JSON yanıtı geçersiz.');
    } catch (error) {
      result.errors.push('INFO STATIONS sorgusu sonuçlanmadı: ' + error.message);
    }

    const stationCandidates = parsedInfo?.json
      ? selectRegionalStationIds(parsedInfo.json)
      : [...REGIONAL_STATION_IDS].sort();
    if (parsedInfo?.json) {
      result.infoStationsReceived = true;
      result.providerStationCount = Array.isArray(parsedInfo.json.station) ? parsedInfo.json.station.length : 0;
      result.targetStationsOffered = stationCandidates;
      result.stationDiscoveryMethod = 'SeedLink v4 INFO STATIONS KO_*';
    } else {
      result.stationDiscoveryMethod = 'SeedLink v4 direct allowlist STATION requests; INFO STATIONS unavailable';
    }

    for (const stationId of stationCandidates) {
      const seedId = stationId.replace('.', '_');
      const sub = { station: stationId, stationAccepted: false, selectAccepted: false, selectedComponents: [], componentErrors: [], dataAccepted: false, error: null };
      try {
        await command(queue, ws, 'STATION ' + seedId);
        sub.stationAccepted = true;
        for (const component of ['Z', 'N', 'E']) {
          try {
            await command(queue, ws, `SELECT *_*_*_${component}:native`);
            sub.selectedComponents.push(component);
          } catch (error) {
            if (component === 'Z') throw error;
            sub.componentErrors.push({ component, error: error.message });
          }
        }
        sub.selectAccepted = sub.selectedComponents.includes('Z');
        if (!sub.selectAccepted) throw new Error('Required vertical Z selector was rejected.');
        await command(queue, ws, 'DATA');
        sub.dataAccepted = true;
        if (!parsedInfo?.json) result.targetStationsOffered.push(stationId);
      } catch (error) {
        sub.error = error.message;
      }
      result.stationSubscriptions.push(sub);
    }
    result.targetStationsOffered = [...new Set(result.targetStationsOffered)].sort();
    result.subscribedStations = result.stationSubscriptions.filter(item => item.dataAccepted).map(item => item.station);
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
        const channel = packet.format === '2' ? miniSeed2ChannelCode(packet.payload) : null;
        if (channel) {
          result.rawChannelsByStation[stationId] ||= {};
          result.rawChannelsByStation[stationId][channel] = (result.rawChannelsByStation[stationId][channel] || 0) + 1;
        }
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

async function openTlsTransport(url, address = null) {
  return new Promise((resolve, reject) => {
    let transport;
    try {
      transport = new SeedLinkTlsTransport(url, { connectTimeoutMs: CONNECT_TIMEOUT_MS, address });
    } catch (error) {
      reject(error);
      return;
    }
    // Attach the protocol queue before TLS secureConnect: some servers can send
    // an initial banner immediately after the TLS handshake.
    const queue = new MessageQueue(transport);
    const timer = setTimeout(() => {
      try { transport.terminate(); } catch {}
      reject(new Error('SeedLink TLS açılış zaman aşımı: ' + url));
    }, CONNECT_TIMEOUT_MS);
    transport.once('open', () => { clearTimeout(timer); resolve({ transport, queue }); });
    transport.once('error', error => { clearTimeout(timer); reject(error); });
  });
}

async function probeTlsConnection(provider, url) {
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
    rawChannelsByStation: {},
    rawPacketCount: 0,
    addressAttempts: [],
    errors: []
  };
  let transport, queue;
  try {
    const endpoint = new URL(url);
    let addresses = [];
    try {
      addresses = await dns.lookup(endpoint.hostname, { all: true, verbatim: true });
    } catch (error) {
      result.errors.push('DNS lookup: ' + error.message);
    }
    if (!addresses.length) addresses = [{ address: endpoint.hostname, family: 0 }];

    let hello = null;
    let lastError = null;
    for (const address of addresses) {
      let attempt;
      try {
        attempt = await openTlsTransport(url, address.address);
        const candidateTransport = attempt.transport;
        const candidateQueue = attempt.queue;
        candidateTransport.send('HELLO\\r\\n');
        const candidateHello = await candidateQueue.waitFor(
          message => isSeedLinkHelloFrame(message.buffer) || /SeedLink\\s+v/i.test(message.text),
          COMMAND_TIMEOUT_MS,
          'SeedLink TLS HELLO'
        );
        transport = candidateTransport;
        queue = candidateQueue;
        hello = candidateHello;
        result.addressAttempts.push({ address: address.address, family: address.family, tlsConnected: true, helloReceived: true });
        break;
      } catch (error) {
        lastError = error;
        result.addressAttempts.push({
          address: address.address,
          family: address.family,
          tlsConnected: !!attempt,
          helloReceived: false,
          error: error.message
        });
        try { attempt?.transport?.close(1000, 'retry next TLS address'); } catch {}
      }
    }
    if (!transport || !queue || !hello) {
      throw lastError || new Error('No TLS address completed the SeedLink HELLO handshake');
    }

    result.transportConnected = true;
    result.helloReceived = true;
    const banner = hello.buffer.toString('utf8');
    const version = banner.match(/SeedLink\\s+v([0-9.]+)/i);
    result.protocolVersion = version ? version[1] : 'banner-received';
    result.connectedAddress = transport.diagnostics?.().remoteAddress || null;
    await command(queue, transport, 'SLPROTO 4.0');
    await command(queue, transport, 'USERAGENT marmara-pulse-tls-probe/1.0');

    transport.send('INFO STATIONS KO_*\\r\\n');
    let parsedInfo = null;
    try {
      const infoMessage = await queue.waitFor(
        message => Boolean(parseInfoMessage(message)) || messageLine(message).startsWith('ERROR'),
        COMMAND_TIMEOUT_MS * 2,
        'TLS INFO STATIONS KO_*'
      );
      if (messageLine(infoMessage).startsWith('ERROR')) throw new Error(messageLine(infoMessage));
      parsedInfo = parseInfoMessage(infoMessage);
      if (!parsedInfo?.json) throw new Error(parsedInfo?.error || 'INFO STATIONS JSON yanıtı geçersiz.');
    } catch (error) {
      result.errors.push('INFO STATIONS: ' + error.message);
    }

    const candidates = parsedInfo?.json
      ? selectRegionalStationIds(parsedInfo.json)
      : [...REGIONAL_STATION_IDS].sort();
    if (parsedInfo?.json) {
      result.infoStationsReceived = true;
      result.providerStationCount = Array.isArray(parsedInfo.json.station) ? parsedInfo.json.station.length : 0;
      result.targetStationsOffered = candidates;
      result.stationDiscoveryMethod = 'SeedLink v4 INFO STATIONS KO_* over TLS';
    } else {
      result.stationDiscoveryMethod = 'direct regional allowlist over TLS; INFO STATIONS unavailable';
    }

    for (const stationId of candidates) {
      const sub = { station: stationId, stationAccepted: false, selectAccepted: false, selectedComponents: [], componentErrors: [], dataAccepted: false, error: null };
      try {
        await command(queue, transport, 'STATION ' + stationId.replace('.', '_'));
        sub.stationAccepted = true;
        for (const component of ['Z', 'N', 'E']) {
          try {
            await command(queue, transport, `SELECT *_*_*_${component}:native`);
            sub.selectedComponents.push(component);
          } catch (error) {
            if (component === 'Z') throw error;
            sub.componentErrors.push({ component, error: error.message });
          }
        }
        sub.selectAccepted = sub.selectedComponents.includes('Z');
        if (!sub.selectAccepted) throw new Error('Required vertical Z selector was rejected.');
        await command(queue, transport, 'DATA');
        sub.dataAccepted = true;
        if (!parsedInfo?.json) result.targetStationsOffered.push(stationId);
      } catch (error) {
        sub.error = error.message;
      }
      result.stationSubscriptions.push(sub);
    }
    result.targetStationsOffered = [...new Set(result.targetStationsOffered)].sort();
    result.subscribedStations = result.stationSubscriptions.filter(item => item.dataAccepted).map(item => item.station);
    if (result.subscribedStations.length) {
      transport.send('END\\r\\n');
      const deadline = Date.now() + PACKET_WINDOW_MS;
      while (Date.now() < deadline) {
        const remaining = deadline - Date.now();
        try {
          const message = await queue.waitFor(
            candidate => candidate.isBinary && Boolean(parseSeedLinkPacket(candidate.buffer)),
            Math.min(remaining, 1000),
            'TLS waveform packet window'
          );
          const packet = parseSeedLinkPacket(message.buffer);
          if (!packet || packet.format === 'J') continue;
          const stationId = normalizeStationId(packet.stationId);
          if (!REGIONAL_STATION_IDS.has(stationId)) continue;
          result.rawPacketsByStation[stationId] = (result.rawPacketsByStation[stationId] || 0) + 1;
          const channel = packet.format === '2' ? miniSeed2ChannelCode(packet.payload) : null;
          if (channel) {
            result.rawChannelsByStation[stationId] ||= {};
            result.rawChannelsByStation[stationId][channel] = (result.rawChannelsByStation[stationId][channel] || 0) + 1;
          }
          result.rawPacketCount++;
        } catch (error) {
          if (!/zaman aşımı/.test(error.message)) {
            result.errors.push(error.message);
            break;
          }
        }
      }
    }
  } catch (error) {
    result.errors.push(error.message || String(error));
    result.transportDiagnostics = transport?.diagnostics?.() || null;
  } finally {
    try { transport?.close(1000, 'TLS provider probe complete'); } catch {}
    setTimeout(() => { try { transport?.terminate(); } catch {} }, 150).unref?.();
  }
  result.transportTranscript = queue?.transcript || [];
  result.rawStationsSeen = Object.keys(result.rawPacketsByStation).sort();
  result.subscribedStations = result.stationSubscriptions.filter(item => item.dataAccepted).map(item => item.station);
  result.completedAt = new Date().toISOString();
  return result;
}

class TcpFrameQueue {
  constructor(socket) {
    this.buffer = Buffer.alloc(0);
    this.messages = [];
    this.waiters = [];
    this.transcript = [];
    this.failure = null;
    socket.on('data', chunk => {
      this.buffer = Buffer.concat([this.buffer, Buffer.from(chunk)]);
      this.parse();
    });
    socket.on('error', error => { this.failure = error; this.flush(); });
    socket.on('close', () => { this.failure ||= new Error('SeedLink TCP bağlantısı kapandı.'); this.flush(); });
  }

  parse() {
    while (this.buffer.length) {
      if (this.buffer.length >= 2 && this.buffer.subarray(0,2).toString('ascii') === 'SE') {
        if (this.buffer.length < 17) return;
        const payloadLength = this.buffer.readUInt32LE(4);
        const stationLength = this.buffer.readUInt8(16);
        const total = 17 + stationLength + payloadLength;
        if (total < 18 || total > 2 * 1024 * 1024) {
          this.failure = new Error('SeedLink TCP paket başlığı geçersiz.');
          this.flush();
          return;
        }
        if (this.buffer.length < total) return;
        const frame = this.buffer.subarray(0,total);
        this.buffer = this.buffer.subarray(total);
        const packet = parseSeedLinkPacket(frame);
        if (!packet) {
          this.failure = new Error('SeedLink TCP paket çerçevesi çözümlenemedi.');
          this.flush();
          return;
        }
        const message = { type:'packet', packet };
        this.transcript.push({ type:'packet', format:packet.format, subformat:packet.subformat, stationId:packet.stationId, bytes:frame.length });
        if (this.transcript.length > 60) this.transcript.shift();
        this.messages.push(message);
      } else if (this.buffer.length >= 2 && this.buffer.subarray(0,2).toString('ascii') === 'SL') {
        if (this.buffer.length < 8) return;
        const sequence = this.buffer.subarray(2,8).toString('ascii');
        if (!/^[0-9A-Fa-f]{6}$/.test(sequence)) {
          this.failure = new Error('SeedLink v3 TCP sequence başlığı geçersiz.');
          this.flush();
          return;
        }
        const recordSize = 512;
        const total = 8 + recordSize;
        if (this.buffer.length < total) return;
        const frame = this.buffer.subarray(0,total);
        this.buffer = this.buffer.subarray(total);
        const record = frame.subarray(8);
        const station = record.subarray(8,13).toString('ascii').replace(/\0/g,'').trim();
        const location = record.subarray(13,15).toString('ascii').replace(/\0/g,'').trim();
        const channel = record.subarray(15,18).toString('ascii').replace(/\0/g,'').trim();
        const network = record.subarray(18,20).toString('ascii').replace(/\0/g,'').trim();
        const stationId = network && station ? network + '_' + station : '';
        const packet = { format:'legacy-mseed2', subformat:'D', sequence, stationId, station, network, location, channel, payload:record };
        this.transcript.push({ type:'legacy-packet', sequence, stationId, channel, bytes:frame.length });
        if (this.transcript.length > 60) this.transcript.shift();
        this.messages.push({ type:'legacy-packet', packet });
      } else {
        const newline = this.buffer.indexOf(0x0a);
        if (newline < 0) return;
        const line = this.buffer.subarray(0,newline).toString('utf8').replace(/\r$/, '').trim();
        this.buffer = this.buffer.subarray(newline + 1);
        if (!line) continue;
        const message = { type:'line', line };
        this.transcript.push({ type:'line', line:line.slice(0,180) });
        if (this.transcript.length > 60) this.transcript.shift();
        this.messages.push(message);
      }
      this.flush();
    }
  }

  flush() {
    for (let i=0;i<this.waiters.length;) {
      const waiter=this.waiters[i];
      const index=this.messages.findIndex(waiter.predicate);
      if(index>=0){
        const [message]=this.messages.splice(index,1);
        this.waiters.splice(i,1);
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      } else if(this.failure){
        this.waiters.splice(i,1);
        clearTimeout(waiter.timer);
        waiter.reject(this.failure);
      } else i++;
    }
  }

  waitFor(predicate, timeoutMs, label) {
    const index=this.messages.findIndex(predicate);
    if(index>=0)return Promise.resolve(this.messages.splice(index,1)[0]);
    if(this.failure)return Promise.reject(this.failure);
    return new Promise((resolve,reject)=>{
      const waiter={predicate,resolve,reject,timer:setTimeout(()=>{
        const at=this.waiters.indexOf(waiter);
        if(at>=0)this.waiters.splice(at,1);
        reject(new Error(label+' zaman aşımı ('+timeoutMs+' ms)'));
      },timeoutMs)};
      this.waiters.push(waiter);
    });
  }
}

async function probeOrfeusTcp(provider={name:'ORFEUS Data Center SeedLink TCP',url:'tcp://eida.orfeus-eu.org:18000'}) {
  const result={provider:provider.name,url:provider.url,transportConnected:false,helloReceived:false,protocolVersion:null,infoStationsReceived:false,providerStationCount:null,targetStationsOffered:[],stationDiscoveryMethod:null,stationSubscriptions:[],rawPacketsByStation:{},rawPacketCount:0,errors:[]};
  let socket=null,queue=null;
  try {
    const endpoint=new URL(provider.url);
    socket=net.createConnection({host:endpoint.hostname,port:Number(endpoint.port)||18000});
    socket.setNoDelay(true);
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('TCP bağlantı zaman aşımı: '+provider.url)),CONNECT_TIMEOUT_MS);
      socket.once('connect',()=>{clearTimeout(timer);resolve();});
      socket.once('error',error=>{clearTimeout(timer);reject(error);});
    });
    result.transportConnected=true;
    queue=new TcpFrameQueue(socket);
    socket.write('HELLO\r\n');
    const hello=await queue.waitFor(m=>m.type==='line'&&/^SeedLink\s+v/i.test(m.line),COMMAND_TIMEOUT_MS,'TCP SeedLink HELLO');
    result.helloReceived=true;
    const version=hello.line.match(/^SeedLink v([0-9.]+)/i);
    result.protocolVersion=version?version[1]:'banner-received';
    const major=Number(String(result.protocolVersion).split('.')[0]);
    const sendCommand=async command=>{
      socket.write(command+'\r\n');
      const reply=await queue.waitFor(m=>m.type==='line'&&/^(OK|ERROR)\b/i.test(m.line),COMMAND_TIMEOUT_MS,command);
      if(/^ERROR\b/i.test(reply.line))throw new Error(command+' reddedildi: '+reply.line);
    };
    if(major>=4){
      await sendCommand('SLPROTO 4.0');
      await sendCommand('USERAGENT marmara-pulse-provider-probe/1.0');
      socket.write('INFO STATIONS KO_*\r\n');
      const info=await queue.waitFor(m=>(m.type==='packet'&&m.packet.format==='J')||(m.type==='line'&&/^ERROR\b/i.test(m.line)),COMMAND_TIMEOUT_MS*2,'TCP INFO STATIONS');
      if(info.type==='line')throw new Error('INFO STATIONS reddedildi: '+info.line);
      const json=JSON.parse(info.packet.payload.toString('utf8'));
      const listed=Array.isArray(json.station)?json.station:[];
      result.infoStationsReceived=true;
      result.providerStationCount=listed.length;
      result.targetStationsOffered=selectRegionalStationIds(json);
      result.stationDiscoveryMethod='SeedLink v4 INFO STATIONS KO_*';
      for(const stationId of result.targetStationsOffered){
        const sub={station:stationId,stationAccepted:false,selectAccepted:false,dataAccepted:false,error:null};
        const seedId=stationId.replace('.','_');
        try{
          await sendCommand('STATION '+seedId);sub.stationAccepted=true;
          await sendCommand('SELECT *_*_*_Z:native');sub.selectAccepted=true;
          await sendCommand('DATA');sub.dataAccepted=true;
        }catch(error){sub.error=error.message;}
        result.stationSubscriptions.push(sub);
      }
    }else{
      result.stationDiscoveryMethod='SeedLink v3 CAT inventory followed by per-station STATION commands';
      socket.write('CAT\r\n');
      const catLines=[];
      let lastCatMessageAt=Date.now();
      const catDeadline=Date.now()+1800;
      while(Date.now()<catDeadline && Date.now()-lastCatMessageAt<500){
        try{
          const remaining=Math.min(500,catDeadline-Date.now());
          const message=await queue.waitFor(item=>item.type==='line',remaining,'CAT station list');
          lastCatMessageAt=Date.now();
          if(message.line!=='OK' && message.line!=='END') catLines.push(message.line);
        }catch(error){
          if(!/zaman aşımı/.test(error.message)){result.errors.push('CAT: '+error.message);break;}
        }
      }
      result.stationCatalogueLines=catLines.slice(0,100);
      const catText=catLines.join('\n').toUpperCase();
      const listedTargets=[...REGIONAL_STATION_IDS].filter(id=>{
        const [network,station]=id.split('.');
        const stationSeen=catLines.some(line=>new RegExp('(^|[^A-Z0-9])'+station+'([^A-Z0-9]|$)','i').test(line));
        const networkSeen=catLines.some(line=>new RegExp('(^|[^A-Z0-9])'+network+'([^A-Z0-9]|$)','i').test(line));
        return stationSeen && (networkSeen || new RegExp('(^|[^A-Z0-9])'+network+'_'+station+'([^A-Z0-9]|$)','i').test(catText));
      }).sort();
      result.providerStationCount=catLines.length;
      result.targetStationsOffered=listedTargets;
      for(const stationId of listedTargets){
        const [network,station]=stationId.split('.');
        const sub={station:stationId,stationAccepted:false,selectAccepted:null,dataAccepted:false,error:null,streamFilter:'all station streams'};
        try{
          await sendCommand('STATION '+station+' '+network);
          sub.stationAccepted=true;
          await sendCommand('DATA');
          sub.dataAccepted=true;
        }catch(error){sub.error=error.message;}
        result.stationSubscriptions.push(sub);
      }
    }
    result.subscribedStations=result.stationSubscriptions.filter(item=>item.dataAccepted).map(item=>item.station);
    if(result.subscribedStations.length){
      socket.write('END\r\n');
      const deadline=Date.now()+PACKET_WINDOW_MS;
      while(Date.now()<deadline){
        const remaining=deadline-Date.now();
        try{
          const msg=await queue.waitFor(m=>(m.type==='packet'&&m.packet.format!=='J')||m.type==='legacy-packet',Math.min(remaining,1000),'TCP waveform packet window');
          const stationId=normalizeStationId(msg.packet.stationId);
          if(!REGIONAL_STATION_IDS.has(stationId))continue;
          result.rawPacketsByStation[stationId]=(result.rawPacketsByStation[stationId]||0)+1;
          result.rawPacketCount++;
        }catch(error){if(!/zaman aşımı/.test(error.message)){result.errors.push(error.message);break;}}
      }
    }
  }catch(error){result.errors.push(error.message||String(error));}
  finally{
    result.protocolMessages=queue?.transcript||[];
    try{socket?.end();}catch{}
    setTimeout(()=>{try{socket?.destroy();}catch{}},150).unref?.();
  }
  result.rawStationsSeen=Object.keys(result.rawPacketsByStation).sort();
  result.subscribedStations=result.stationSubscriptions.filter(item=>item.dataAccepted).map(item=>item.station);
  result.completedAt=new Date().toISOString();
  return result;
}

async function runProbe(providers = [
  ...DEFAULT_SEEDLINK_ENDPOINTS,
  { name: 'ORFEUS public SeedLink', url: 'wss://eida.orfeus-eu.org:18000' },
  { name: 'GEOFON public SeedLink', url: 'tcp://geofon.gfz.de:18000' },
  { name: 'EIDA BGR public SeedLink', url: 'tcp://eida.bgr.de:18000' },
  { name: 'EIDA GEIN public SeedLink', url: 'tcp://eida.gein.noa.gr:18000' },
  { name: 'EIDA GEIN2 public SeedLink', url: 'tcp://eida2.gein.noa.gr:18000' },
  { name: 'KOERI SeisComP3 SeedLink', url: 'tcp://sc3.koeri.boun.edu.tr:18000' },
  { name: 'KOERI EIDA SeedLink probe', url: 'tcp://eida-service.koeri.boun.edu.tr:18000' },
  { name: 'KOERI EIDA alternate SeedLink probe', url: 'tcp://eida.koeri.boun.edu.tr:18000' },
  { name: 'KOERI SeisComP3 SeedLink TLS', url: 'seedlink+tls://sc3.koeri.boun.edu.tr:18500' },
  { name: 'KOERI EIDA SeedLink TLS', url: 'seedlink+tls://eida-service.koeri.boun.edu.tr:18500' },
  { name: 'KOERI EIDA alternate SeedLink TLS', url: 'seedlink+tls://eida.koeri.boun.edu.tr:18500' },
  { ...EXPERIMENTAL_TLS_ENDPOINT }
]) {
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
      selected = url.startsWith('seedlink+tls://')
        ? await probeTlsConnection(provider, url)
        : await probeConnection(provider, url);
      report.providers.push(selected);
      if (selected.helloReceived) break;
    }
    if (/orfeus|geofon|bgr|gein|koeri/i.test(provider.name) && !selected?.helloReceived) {
      const tcp = await probeOrfeusTcp(provider);
      report.providers.push(tcp);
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

function providerProbeExitCode(report) {
  return Number(report?.summary?.totalRawTargetPackets) > 0 ? 0 : 1;
}

module.exports = { normalizeStationId, selectRegionalStationIds, connectionUrls, messageLine, runProbe, probeOrfeusTcp, TcpFrameQueue, probeTlsConnection, providerProbeExitCode, miniSeed2ChannelCode };

if (require.main === module) {
  runProbe().then(report => {
    const serialized = JSON.stringify(report, null, 2);
    fs.writeFileSync(outputPath, serialized + '\n');
    process.stdout.write(serialized + '\n');
    // A handshake or catalogue is not a live waveform. Require at least one decoded target packet.
    process.exitCode = providerProbeExitCode(report);
  }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
