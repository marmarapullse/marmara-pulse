// MARMARA PULSE — Marmara ve yakın çevresi deprem kataloğu + bölgesel SeedLink istasyon köprüsü. Node 18+ gerekir.
// Çalıştır: node server.js  ->  http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');
const { SeedLinkTlsTransport } = require('./seedlink-tls-transport');
const { SeedLinkTcpTransport } = require('./seedlink-tcp-transport');
const { summarizeStationFeeds, seedLinkTransportLabel } = require('./station-health-summary');
const { StationEngine } = require('./station-core');
const { EarlyWarningEngine } = require('./early-warning-engine');
const { assessEarlyWarningReadiness } = require('./early-warning-readiness');
const { validateSupportedResponse, normalizePhysicalUnit, responseToAcceleration } = require('./station-calibration');
const { buildEvalrespUrl, parseEvalrespComplex, deconvolvePackedSpectrum } = require('./evalresp-client');
const { SeedLinkChannelSelector } = require('./seedlink-channel');
const { SeedLinkComponentQueue } = require('./seedlink-component-queue');
const { isStaleWaveformError } = require('./seedlink-errors');
const { parseSeedLinkPacket, seedLinkHandshakePlan, isSeedLinkHelloFrame, isStationScopedHandshakeCommand, isOptionalHorizontalSelectorCommand } = require('./seedlink-client');
const { SeedLinkMetrics } = require('./seedlink-metrics');
const { SeedLinkThreeComponentResearch } = require('./seedlink-three-component-research');
const { resolveSeedLinkEndpoints, nextSeedLinkEndpointIndex } = require('./seedlink-providers');
const { DEFAULT_RECONNECT_DELAY_MS, nextSeedLinkReconnect } = require('./seedlink-reconnect');
const { QuakeStore, normalizeAFAD, normalizeKandilli, normalizeEMSC, normalizeEMSCRealtime, normalizeMany } = require('./catalog-store');
const { AsyncTtlCache } = require('./async-cache');
const { fetchFdsnFromProviders } = require('./fdsn-fetch');
const { MARMARA_STATION_SEARCH_BOUNDS, assessStationData, isWithinMarmaraNearbyArea, parseMarmaraStationInventory, turkeyDayStartUtc } = require('./marmara-policy');
const { REGIONAL_STATIONS, REGIONAL_STATION_IDS, REGIONAL_PROVINCES, regionalStationSnapshot } = require('./regional-network');
const zlib = require('zlib');

// SeisplotJS 3.2.7 nodeonly entry imports util.mjs, which declares a web component
// at module load. The server only uses its data-processing APIs, so provide a
// minimal no-DOM registry before the first dynamic import.
if (typeof globalThis.Element === 'undefined') globalThis.Element = class Element {};
if (typeof globalThis.HTMLElement === 'undefined') globalThis.HTMLElement = class HTMLElement extends globalThis.Element {};
if (typeof globalThis.customElements === 'undefined') globalThis.customElements = { define() {}, get() { return undefined; } };

// .env dosyasını harici dotenv bağımlılığı olmadan yükle.
try { for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) { const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/); if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, ''); } } catch {}

const PORT = process.env.PORT || 3000;
const STATION_INGEST_TOKEN = process.env.STATION_INGEST_TOKEN || '';
const SEEDLINK_ENDPOINTS = resolveSeedLinkEndpoints(process.env);
let seedLinkEndpointIndex = 0;
// Flush complete MiniSEED records promptly; configurable for constrained hosts.
const SEEDLINK_FLUSH_INTERVAL_MS = Math.max(25, Math.min(1000, Number(process.env.SEEDLINK_FLUSH_INTERVAL_MS) || 50));
const STATION_ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
const stationEngine = new StationEngine(); // SeedLink-only station diagnostics.
const earlyWarningEngine = new EarlyWarningEngine({ minStations: 5, picker: { maxAgeMs: 9999 } }); // Experimental P-wave candidate path; public alerts remain separately gated.
const archiveStationEngine = new StationEngine(); // delayed archive data is isolated from live state
const externalStationEngine = new StationEngine(); // authenticated external ingest is isolated from SeedLink
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || ''; // Google Cloud Console OAuth Web Client ID
const AFAD_POLL_MS = 10000;  // AFAD servisi 10 sn'den sık sorguda yeni kayıt sağlamaz.
const KANDILLI_POLL_MS = 30000; // Kandilli topluluk adaptörünün 30 sn önbellek aralığı.
const EMSC_POLL_MS = 30000;  // EMSC REST yedeği; asıl düşük gecikmeli kaynak EMSC WebSocket'tir
const EMSC_WS_URL = process.env.EMSC_WS_URL || 'wss://www.seismicportal.eu/standing_order/websocket';
const SEEDLINK_NETWORKS = ['KO', 'IJ', 'TL', '6G_2013', 'TU', 'TK', 'GZ', 'TB']; // AFAD + Kandilli + üniversite ağları; koordinata göre Sakarya-Düzce-Bolu çevresi seçilir.
const AFAD = 'https://servisnet.afad.gov.tr/apigateway/deprem/apiv2/event/filter';
// Kandilli catalog adapter (third-party/community service; not an official Kandilli API).
const KANDILLI = 'https://api.orhanaydogdu.com.tr/deprem/kandilli/live';
const EMSC = 'https://www.seismicportal.eu/fdsnws/event/1/query';
// Kandilli KOERI EIDA: arşiv dalga verisi (MiniSEED); sürekli canlı yayın değildir.
const KOERI_BASE = 'https://eida.koeri.boun.edu.tr';
const EIDA_FEDERATOR_BASE = 'https://federator.orfeus-eu.org';
// EIDA documents its Federator Availability endpoint on HTTP; keep that distinct from the HTTPS Station/DataSelect endpoints.
const EIDA_FEDERATOR_AVAILABILITY_BASE = 'http://federator.orfeus-eu.org';
const EARTHSCOPE_BASE = 'https://service.earthscope.org';
const WAVEFORM_PROVIDERS = [
  { name: 'KOERI EIDA', base: KOERI_BASE },
  { name: 'EIDA Federator', base: EIDA_FEDERATOR_BASE },
  { name: 'EarthScope', base: EARTHSCOPE_BASE },
];
const METADATA_PROVIDERS = [
  { name: 'EIDA Federator', base: EIDA_FEDERATOR_BASE },
  { name: 'EarthScope', base: EARTHSCOPE_BASE },
  { name: 'KOERI EIDA', base: KOERI_BASE },
];
const AVAILABILITY_PROVIDERS = [
  { name: 'KOERI EIDA', base: KOERI_BASE },
  { name: 'EIDA Federator', base: EIDA_FEDERATOR_AVAILABILITY_BASE },
  { name: 'EarthScope', base: EARTHSCOPE_BASE },
];
// KOERI EIDA'nın kalıcı ağları KO/IJ/TL; geçici arşiv ağı 6G_2013'tür.
const KOERI_ALLOWED_NETWORKS = new Set(['KO', 'IJ', 'TL', '6G_2013', 'TU']); // TU: AFAD Turkish National Seismic Network (provider availability varies)
// Katalog ve operasyonel istasyon odağı yalnızca Marmara Denizi ve yakın çevresidir.
const REGION = MARMARA_STATION_SEARCH_BOUNDS;

const quakeStore = new QuakeStore(); // kaynaklar arası birleştirme, revizyon ve 24 saat budama
const clients = new Set();
let status = { ok: false, lastOk: null, error: 'Henüz bağlanılmadı', sources: { afad: { ok: false }, emsc: { ok: false } } };
const sourceStatus = { afad: { ok: false, state: 'connecting', lastOk: null, lastAttemptAt: null, error: 'İlk bağlantı bekleniyor' }, kandilli: { ok: false, state: 'connecting', lastOk: null, lastAttemptAt: null, error: 'İlk bağlantı bekleniyor' }, emsc: { ok: false, state: 'connecting', lastOk: null, lastAttemptAt: null, error: 'İlk bağlantı bekleniyor' } };
const stationAdmission = { acceptedFast: 0, acceptedSecondary: 0, rejectedTooOld: 0, rejectedOutsideSlow: 0, rejectedInvalid: 0, decisions: [] };
function recordStationAdmission(station, ageMs, decision, source) {
  if (decision.accepted) { if (decision.tier === 'fast') stationAdmission.acceptedFast++; else stationAdmission.acceptedSecondary++; }
  else if (decision.reason === 'age-10-seconds-or-more') stationAdmission.rejectedTooOld++;
  else if (decision.reason === 'outside-marmara-not-fast-enough') stationAdmission.rejectedOutsideSlow++;
  else stationAdmission.rejectedInvalid++;
  stationAdmission.decisions.push({ station: station ? `${station.network || ''}.${station.code || station.station || ''}` : 'unknown', source, ageMs: Number.isFinite(Number(ageMs)) ? Math.round(Number(ageMs)) : null, accepted: decision.accepted, tier: decision.tier, reason: decision.reason, inMarmara: decision.inMarmara, at: Date.now() });
  if (stationAdmission.decisions.length > 40) stationAdmission.decisions.shift();
}


// --- Sensör modu: şarjdaki cihazlardan gelen sarsıntı tetiklemeleri ---
const NEED = Math.max(3, +process.env.MIN_DEVICES || 3); // deneysel eşik; tek başına resmî uyarı değildir
const RADIUS = 50, WINDOW = 15000;          // km ve ms
const triggers = []; let lastWarn = 0;
const dist = (a, b) => { const r = x => x * Math.PI / 180, dl = r(b.lat - a.lat), dn = r(b.lon - a.lon);
  const h = Math.sin(dl / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dn / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
const deviceLastSeen = new Map();
function onTrigger(t) {
  const now = Date.now();
  // Aynı cihazın kısa sürede tekrarlanan paketleri tek oy sayılır.
  const prev = deviceLastSeen.get(t.deviceId) || 0;
  if (now - prev < 10000) return;
  deviceLastSeen.set(t.deviceId, now);
  triggers.push(t);
  while (triggers.length && now - triggers[0].t > WINDOW) triggers.shift();
  for (const [id, ts] of deviceLastSeen) if (now - ts > WINDOW) deviceLastSeen.delete(id);
  const devices = new Set(triggers.filter(x => dist(x, t) <= RADIUS).map(x => x.deviceId));
  broadcast('sensor', { devices: devices.size, need: NEED, experimental: true });
  // Bu crowdsourcing prototipidir; sismograf/AFAD doğrulaması olmadan gerçek erken uyarı olarak sunulmaz.
  if (devices.size >= NEED && now - lastWarn > 60000) { lastWarn = now; broadcast('warn', { devices: devices.size, lat: t.lat, lon: t.lon, experimental: true }); }
}

// --- Ana ekrana eklenebilir uygulama (PWA): simge ve manifest sunucuda üretilir ---
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const t = Buffer.from(type), len = Buffer.alloc(4), cs = Buffer.alloc(4);
  len.writeUInt32BE(data.length); cs.writeUInt32BE(crc(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, cs]);
}
function makeIcon(size) {
  const bg = [11, 15, 25], green = [16, 185, 129], row = size * 4 + 1, raw = Buffer.alloc(row * size), c = size / 2;
  const a = (d, r, w) => Math.min(1, Math.max(0, 0.5 - (Math.abs(d - r) - w / 2) * size)); // kenar yumuşatma
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot(x + .5 - c, y + .5 - c) / size;
    const al = Math.max(Math.min(1, Math.max(0, 0.5 - (d - 0.09) * size)), a(d, 0.19, 0.035), a(d, 0.29, 0.03) * 0.45);
    const o = y * row + 1 + x * 4;
    for (let i = 0; i < 3; i++) raw[o + i] = Math.round(bg[i] + (green[i] - bg[i]) * al);
    raw[o + 3] = 255;
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const ICONS = { '/icon-192.png': makeIcon(192), '/icon-512.png': makeIcon(512) };
const MANIFEST = JSON.stringify({
  name: 'MARMARA PULSE', short_name: 'Pulse', start_url: '/', display: 'standalone',
  background_color: '#0b0f19', theme_color: '#0b0f19',
  icons: Object.keys(ICONS).map(src => ({ src, sizes: src.includes('192') ? '192x192' : '512x512', type: 'image/png', purpose: 'any maskable' })),
});

// --- Anadolu sekansları: 1999'dan bugüne M6+ depremler (USGS açık kataloğu) + 30 günlük artçı sayısı ---
const HIST = { at: 0, data: null, busy: null };
function loadHistory() {
  if (HIST.data && Date.now() - HIST.at < 6 * 3600e3) return Promise.resolve(HIST.data);
  if (HIST.busy) return HIST.busy;
  HIST.busy = (async () => {
    const U = 'https://earthquake.usgs.gov/fdsnws/event/1/', f = ms => new Date(ms).toISOString().slice(0, 19);
    const box = `minlatitude=${REGION.minLat}&maxlatitude=${REGION.maxLat}&minlongitude=${REGION.minLon}&maxlongitude=${REGION.maxLon}`;
    const r = await fetch(`${U}query?format=geojson&starttime=1999-01-01&minmagnitude=6&orderby=time&${box}`, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('USGS HTTP ' + r.status);
    const ev = (await r.json()).features.map(x => ({ id: x.id, time: new Date(x.properties.time).toISOString(), mag: x.properties.mag,
      place: x.properties.place, lat: x.geometry.coordinates[1], lon: x.geometry.coordinates[0], depth: x.geometry.coordinates[2] }));
    await Promise.all(ev.filter(e => e.mag >= 6.5).slice(0, 25).map(async e => {
      const t = Date.parse(e.time);
      try {
        const c = await fetch(`${U}count?starttime=${f(t + 60000)}&endtime=${f(t + 30 * 864e5)}&latitude=${e.lat}&longitude=${e.lon}&maxradiuskm=100&minmagnitude=4`, { signal: AbortSignal.timeout(15000) });
        if (c.ok) e.after = parseInt(await c.text(), 10);
      } catch {}
    }));
    HIST.data = ev; HIST.at = Date.now(); return ev;
  })().finally(() => { HIST.busy = null; });
  return HIST.busy;
}

const fmt = d => d.toISOString().slice(0, 19);
const send = (res, type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
const broadcast = (type, data) => {
  for (const c of clients) {
    if (c.destroyed || c.writableEnded) { clients.delete(c); continue; }
    try { send(c, type, data); } catch { clients.delete(c); }
  }
};

const catalogPrimed = { afad: false, kandilli: false, emsc: false };
const catalogAlertSent = new Set();
const emscRealtime = { connected: false, connectedAt: null, lastMessageAt: null, messages: 0, error: null, reconnects: 0 };
let afadBusy = false, kandilliBusy = false, emscBusy = false, afadLastErrorLogAt = 0;
let afadLastAttemptAt = 0, kandilliLastAttemptAt = 0, emscLastAttemptAt = 0, sourceWarmupLastAt = 0;
function ingest(records, source) {
  const now = Date.now();
  const scoped = records.filter(q => isWithinMarmaraNearbyArea(q.lat, q.lon));
  const excluded = records.length - scoped.length;
  const { fresh, updated } = quakeStore.ingest(scoped, now);
  // Public alerts require independent cross-source corroboration; this is not early warning.
  for (const q of [...fresh, ...updated]) { const sources=[...new Set(q.sources||[q.source])], ageMs=now-Date.parse(q.time); if(sources.length>=2&&ageMs>=-120000&&ageMs<=600000&&!catalogAlertSent.has(q.id)){catalogAlertSent.add(q.id);if(catalogAlertSent.size>2000)catalogAlertSent.delete(catalogAlertSent.values().next().value);broadcast('verified-quake',{type:'catalog-event',eventId:q.id,time:q.time,lat:q.lat,lon:q.lon,depth:q.depth,mag:q.mag,place:q.place,sources,sourceCount:sources.length,verification:'cross-source-corroborated',isEarlyWarning:false});} }
  for (const q of fresh) {
    q.detectedAt = now;
    if (catalogPrimed[source]) q.latencySec = Math.max(0, Math.round((now - Date.parse(q.time)) / 1000));
    broadcast('quake', q);
  }
  for (const q of updated) broadcast('update', q);
  return { accepted: scoped.length, excluded, fresh: fresh.length, updated: updated.length };
}
const catalogLogAt = new Map();
function logCatalogPoll(source, accepted, received, skipped = 0, excluded = 0) {
  const now = Date.now(), last = catalogLogAt.get(source) || 0;
  if (now - last < 60000) return;
  catalogLogAt.set(source, now);
  console.info(`[Katalog ${source}] received=${received} marmaraAccepted=${accepted} outsideRegion=${excluded} skipped=${skipped} pool=${quakeStore.values().length}`);
}
function updateOverallStatus() {
  const afad=sourceStatus.afad,kandilli=sourceStatus.kandilli,emsc=sourceStatus.emsc;
  const emscOk=emsc.ok||emscRealtime.connected,any=afad.ok||kandilli.ok||emscOk;
  status={ok:any,lastOk:Math.max(afad.lastOk||0,kandilli.lastOk||0,emsc.lastOk||0,emscRealtime.lastMessageAt||0)||null,error:any?null:`AFAD: ${afad.error||'kapalı'}; Kandilli: ${kandilli.error||'kapalı'}; EMSC: ${emsc.error||'kapalı'}`,sources:{afad:{...afad},kandilli:{...kandilli},emsc:{...emsc,ok:emscOk,state:emscRealtime.connected?'online':emsc.state,realtime:emscRealtime.connected}}};
  broadcast('status', status);
}
async function pollAFAD() {
  if (afadBusy) return;
  afadBusy = true;
  afadLastAttemptAt = Date.now();
  sourceStatus.afad = { ...sourceStatus.afad, state: 'connecting', lastAttemptAt: afadLastAttemptAt };
  updateOverallStatus();
  try {
    // AFAD tarihleri UTC'dir. Türkiye takvim gününün başlangıcından itibaren Marmara kutusunu sorgula.
    const now = new Date();
    const params = new URLSearchParams({
      start: turkeyDayStartUtc(now.getTime()), end: now.toISOString().slice(0, 19),
      minlat: String(REGION.minLat), maxlat: String(REGION.maxLat),
      minlon: String(REGION.minLon), maxlon: String(REGION.maxLon),
      limit: '1000', orderby: 'timedesc', format: 'json'
    });
    const r = await fetch(`${AFAD}?${params}`, {
      signal: AbortSignal.timeout(12000),
      headers: { Accept: 'application/json' }
    });
    if (!r.ok) throw new Error('AFAD HTTP ' + r.status);
    const body = await r.json();
    if (!Array.isArray(body)) throw new Error('AFAD yanıtı dizi biçiminde değil');
    const { records, skipped } = normalizeMany(body, normalizeAFAD);
    if (body.length && !records.length) throw new Error(`AFAD ${body.length} kayıt gönderdi ancak hiçbiri çözümlenemedi`);
    const admitted = ingest(records, 'afad');
    logCatalogPoll('AFAD', admitted.accepted, body.length, skipped, admitted.excluded);
    catalogPrimed.afad = true;
    sourceStatus.afad = { ok: true, state: 'online', lastOk: Date.now(), lastAttemptAt: afadLastAttemptAt, error: null, skipped, records: admitted.accepted, excluded: admitted.excluded, received: body.length };
  } catch (err) {
    sourceStatus.afad = { ...sourceStatus.afad, ok: false, state: 'error', lastAttemptAt: afadLastAttemptAt, error: err.message };
    if (Date.now() - afadLastErrorLogAt > 60000) {
      afadLastErrorLogAt = Date.now();
      console.error('[AFAD katalog]', err.message);
    }
  } finally {
    afadBusy = false;
  }
  updateOverallStatus();
}
let kandilliLastErrorLogAt = 0;
async function pollKandilli() {
  if (kandilliBusy) return;
  kandilliBusy = true;
  kandilliLastAttemptAt = Date.now();
  sourceStatus.kandilli = { ...sourceStatus.kandilli, state: 'connecting', lastAttemptAt: kandilliLastAttemptAt };
  updateOverallStatus();
  try {
    const params = new URLSearchParams({ skip: '0', limit: '100' });
    const response = await fetch(KANDILLI + '?' + params, {
      signal: AbortSignal.timeout(12000),
      headers: { Accept: 'application/json', 'User-Agent': 'MarmaraPulse/1.0 earthquake-monitor' }
    });
    if (!response.ok) throw new Error('Kandilli adaptörü HTTP ' + response.status);
    const body = await response.json();
    if (body.status !== true || !Array.isArray(body.result)) throw new Error('Kandilli adaptörü beklenen result dizisini döndürmedi');
    const parsed = normalizeMany(body.result, normalizeKandilli);
    if (body.result.length && !parsed.records.length) {
      throw new Error('Kandilli ' + body.result.length + ' kayıt gönderdi ancak hiçbiri çözümlenemedi. Örnek neden: ' + (parsed.errors[0] || 'bilinmeyen alan hatası'));
    }
    const admitted = ingest(parsed.records, 'kandilli');
    logCatalogPoll('Kandilli', admitted.accepted, body.result.length, parsed.skipped, admitted.excluded);
    catalogPrimed.kandilli = true;
    sourceStatus.kandilli = {
      ok: true, state: 'online', lastOk: Date.now(), lastAttemptAt: kandilliLastAttemptAt, error: null, skipped: parsed.skipped,
      records: admitted.accepted, excluded: admitted.excluded, received: body.result.length,
      provider: 'Kandilli verisi · topluluk API aracısı'
    };
    if (parsed.skipped && Date.now() - kandilliLastErrorLogAt > 60000) {
      kandilliLastErrorLogAt = Date.now();
      console.warn('[Kandilli katalog]', parsed.skipped + '/' + body.result.length + ' kayıt atlandı; örnek neden: ' + (parsed.errors[0] || 'bilinmeyen alan hatası'));
    }
  } catch (error) {
    sourceStatus.kandilli = { ...sourceStatus.kandilli, ok: false, state: 'error', lastAttemptAt: kandilliLastAttemptAt, error: error.message };
    if (Date.now() - kandilliLastErrorLogAt > 60000) {
      kandilliLastErrorLogAt = Date.now();
      console.error('[Kandilli katalog]', error.message);
    }
  } finally {
    kandilliBusy = false;
  }
  updateOverallStatus();
}

async function pollEMSC() {
  if (emscBusy) return; emscBusy = true;
  emscLastAttemptAt = Date.now();
  sourceStatus.emsc = { ...sourceStatus.emsc, state: 'connecting', lastAttemptAt: emscLastAttemptAt };
  updateOverallStatus();
  try {
    const now = new Date();
    const params = new URLSearchParams({ format: 'json', starttime: new Date(now - 24 * 3600e3).toISOString(), endtime: new Date(+now + 3600e3).toISOString(),
      minlatitude: String(REGION.minLat), maxlatitude: String(REGION.maxLat), minlongitude: String(REGION.minLon), maxlongitude: String(REGION.maxLon), limit: '500', orderby: 'time' });
    const r = await fetch(`${EMSC}?${params}`, { signal: AbortSignal.timeout(10000), headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('EMSC HTTP ' + r.status);
    const body = await r.json();
    if (!Array.isArray(body.features)) throw new Error('EMSC yanıt biçimi beklenmiyor');
    const { records, skipped } = normalizeMany(body.features, normalizeEMSC);
    const admitted = ingest(records, 'emsc');
    logCatalogPoll('EMSC', admitted.accepted, body.features.length, skipped, admitted.excluded);
    catalogPrimed.emsc = true;
    sourceStatus.emsc = { ok: true, state: 'online', lastOk: Date.now(), lastAttemptAt: emscLastAttemptAt, error: null, skipped, records: admitted.accepted, excluded: admitted.excluded };
  } catch (err) { sourceStatus.emsc = { ...sourceStatus.emsc, ok: false, state: 'error', lastAttemptAt: emscLastAttemptAt, error: err.message }; }
  finally { emscBusy = false; }
  updateOverallStatus();
}

// EMSC SeismicPortal gerçek zamanlı WebSocket: yeni/revize olaylar REST sorgusunu beklemeden iletilir.
let emscSocket = null, emscReconnectTimer = null, emscReconnectDelay = 3000, emscPingTimer = null;
function scheduleEmscReconnect() {
  if (emscReconnectTimer) return;
  emscRealtime.reconnects++;
  const delay = emscReconnectDelay;
  emscReconnectDelay = Math.min(60000, Math.round(emscReconnectDelay * 1.8));
  emscReconnectTimer = setTimeout(() => { emscReconnectTimer = null; startEmscRealtime(); }, delay);
  emscReconnectTimer.unref?.();
}
function startEmscRealtime() {
  if (emscSocket && [WebSocket.CONNECTING, WebSocket.OPEN].includes(emscSocket.readyState)) return;
  let ws;
  try { ws = new WebSocket(EMSC_WS_URL, { handshakeTimeout: 15000, perMessageDeflate: false }); }
  catch (error) { emscRealtime.error = error.message; return scheduleEmscReconnect(); }
  emscSocket = ws;
  let alive = true;
  ws.on('open', () => {
    emscRealtime.connected = true; emscRealtime.connectedAt = Date.now(); emscRealtime.error = null; emscReconnectDelay = 3000;
    clearInterval(emscPingTimer);
    emscPingTimer = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (!alive) { try { ws.terminate(); } catch {} return; }
      alive = false; try { ws.ping(); } catch {}
    }, 30000);
    emscPingTimer.unref?.();
    updateOverallStatus();
  });
  ws.on('pong', () => { alive = true; });
  ws.on('message', data => {
    alive = true;
    const q = normalizeEMSCRealtime(data.toString(), REGION);
    emscRealtime.lastMessageAt = Date.now();
    if (!q) return;
    emscRealtime.messages++;
    ingest([q], 'emsc');
  });
  const closed = reason => {
    if (emscSocket === ws) emscSocket = null;
    clearInterval(emscPingTimer);
    emscRealtime.connected = false; emscRealtime.error = reason;
    updateOverallStatus();
    scheduleEmscReconnect();
  };
  ws.on('close', code => closed(`EMSC WebSocket kapandı (${code})`));
  ws.on('error', error => { emscRealtime.error = `EMSC WebSocket hatası: ${error.message}`; try { ws.terminate(); } catch {} });
}

// The browser's first source-status request also acts as a guarded wake-up:
 // it restarts a stale catalog poll or upstream socket if the service resumed cold.
function ensureBackgroundSourceConnections() {
  const now = Date.now();
  if (now - sourceWarmupLastAt < 3000) return;
  sourceWarmupLastAt = now;
  if (!afadBusy && now - afadLastAttemptAt > AFAD_POLL_MS * 1.5) void pollAFAD();
  if (!kandilliBusy && now - kandilliLastAttemptAt > KANDILLI_POLL_MS * 1.5) void pollKandilli();
  if (!emscBusy && now - emscLastAttemptAt > EMSC_POLL_MS * 1.5) void pollEMSC();
  if (!emscReconnectTimer && (!emscSocket || ![WebSocket.CONNECTING, WebSocket.OPEN].includes(emscSocket.readyState))) startEmscRealtime();
  if (!seedLinkReconnectTimer && !seedLinkState.connecting && (!seedLinkSocket || ![WebSocket.CONNECTING, WebSocket.OPEN].includes(seedLinkSocket.readyState))) startSeedLinkBackground();
}

const json = (res, code, data) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };

function validFdsnWindow(url) {
  const network = String(url.searchParams.get('network') || 'KO').toUpperCase();
  const station = String(url.searchParams.get('station') || '').toUpperCase();
  const location = String(url.searchParams.get('location') || '*');
  const channel = String(url.searchParams.get('channel') || 'HHZ').toUpperCase();
  const start = Date.parse(url.searchParams.get('start') || url.searchParams.get('starttime') || '');
  const end = Date.parse(url.searchParams.get('end') || url.searchParams.get('endtime') || '');
  if (!KOERI_ALLOWED_NETWORKS.has(network)) return { error: 'Desteklenen açık FDSN ağları: KO, IJ, TL, 6G_2013 (Kandilli) ve TU (AFAD/TNSN; sağlayıcıda veri bulunması gerekir).' };
  if (!/^[A-Z0-9]{1,8}$/.test(station)) return { error: 'Geçerli bir istasyon kodu gerekli.' };
  if (!/^[A-Z0-9_]{1,8}$/.test(network)) return { error: 'Geçerli bir EIDA ağ kodu gerekli.' };
  if (!/^(?:\*|--|[A-Z0-9]{0,2})$/.test(location)) return { error: 'Geçersiz location kodu.' };
  if (!/^(?:\*|[A-Z0-9]{3})$/.test(channel)) return { error: 'Kanal kodu 3 karakter olmalı (ör. HHZ, BHZ, HNZ).' };
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return { error: 'Başlangıç ve bitiş zamanı geçerli olmalı.' };
  if (end - start > 30 * 60 * 1000) return { error: 'Tek istekte en fazla 30 dakikalık veri alınabilir.' };
  if (end > Date.now() + 60_000) return { error: 'Bitiş zamanı gelecekte olamaz.' };
  return { network, station, location, channel, start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}
async function fetchKandilliMseed(q) {
  const params = new URLSearchParams({ network:q.network, station:q.station, location:q.location, channel:q.channel, starttime:q.start, endtime:q.end });
  return fetchFdsnFromProviders('dataselect', params, WAVEFORM_PROVIDERS, {
    timeoutMs: 30000, hedgeMs: 3000, accept: 'application/vnd.fdsn.mseed, application/octet-stream', binary: true
  });
}

async function fetchKandilliAvailability(q) {
  const params = new URLSearchParams({ network:q.network, station:q.station, location:q.location, channel:q.channel,
    starttime:q.start, endtime:q.end, format:'text' });
  return fetchFdsnFromProviders('availability', params, AVAILABILITY_PROVIDERS, {
    timeoutMs: 15000, accept: 'text/plain', allowEmpty: true
  });
}

// StationXML yanıtı günlerce değişmez: dakika başına yeniden çekmek her akış paketine ağ gecikmesi ekliyordu.
// Anahtar UTC gün + kanal; yanıt 48 saatlik pencere kapsar, etkin epoch dalga zamanına göre seçilir.
const stationResponseCache = new AsyncTtlCache({ ttlMs: 6 * 3600e3, failTtlMs: 60e3, max: 500 });
function fetchKandilliResponse(q) {
  const dayStart = Math.floor(Date.parse(q.start) / 86400e3) * 86400e3;
  if (!Number.isFinite(dayStart)) return Promise.reject(new Error('Geçersiz StationXML zaman penceresi.'));
  const cacheKey = [q.network, q.station, q.location, q.channel, dayStart].join('|');
  return stationResponseCache.get(cacheKey, async () => {
    const params = new URLSearchParams({ network:q.network, station:q.station, location:q.location, channel:q.channel,
      starttime:new Date(dayStart).toISOString().slice(0, 19), endtime:new Date(dayStart + 48 * 3600e3).toISOString().slice(0, 19), level:'response', format:'xml' });
    const errors=[];
    for (const provider of METADATA_PROVIDERS) {
      try {
        const result = await fetchFdsnFromProviders('station', params, [provider], {
          timeoutMs: 20000, accept: 'application/xml, text/xml'
        });
        if (!/<FDSNStationXML\b/.test(result.data)) throw new Error('Geçerli FDSN StationXML kökü yok.');
        if (!/<Response\b/.test(result.data)) throw new Error('İstenen kanalda tam Response/alet yanıtı yok.');
        return { xml: result.data, provider: result.provider };
      } catch (error) { errors.push(`${provider.name}: ${error.message}`); }
    }
    throw Object.assign(new Error(`Tam StationXML response bulunamadı. ${errors.join(' | ')}`), { status: 502, details: errors });
  });
}

async function fetchStationInventory() {
  const params = new URLSearchParams({
    network: '*', minlatitude: String(MARMARA_STATION_SEARCH_BOUNDS.minLat), maxlatitude: String(MARMARA_STATION_SEARCH_BOUNDS.maxLat),
    minlongitude: String(MARMARA_STATION_SEARCH_BOUNDS.minLon), maxlongitude: String(MARMARA_STATION_SEARCH_BOUNDS.maxLon),
    level: 'station', format: 'text', includerestricted: 'false', nodata: '404'
  });
  const errors=[];
  for (const provider of METADATA_PROVIDERS) {
    try {
      const result=await fetchFdsnFromProviders('station',params,[provider],{timeoutMs:12000,accept:'text/plain'});
      const rows=result.data.split(/\r?\n/).filter(line=>line.trim()&&!line.trim().startsWith('#'));
      if (!rows.length) throw new Error('Marmara ve yakın çevresinde açık istasyon metaverisi satırı dönmedi.');
      return result;
    } catch(error) { errors.push(`${provider.name}: ${error.message}`); }
  }
  throw Object.assign(new Error(`Marmara istasyon envanteri hiçbir FDSN sağlayıcısından alınamadı. ${errors.join(' | ')}`),{status:502,details:errors});
}

function normalizeSeedLinkStationId(value) {
  return String(value || '').trim().toUpperCase().replace(/[.:]/g, '_');
}

async function getMarmaraSeedLinkStations() {
  if (seedLinkStationSubscriptions && Date.now() - seedLinkStationInventoryAt < 6 * 3600e3) return seedLinkStationSubscriptions;
  // İlk aşamada yalnızca ağ adlarını sorgu hedefi olarak kullan. Gerçek istasyon kimlikleri
  // INFO STATIONS ile alınır; koordinatları FDSN'den doğrulanmadan hiçbir istasyona abone olunmaz.
  seedLinkStationSubscriptions = SEEDLINK_NETWORKS.map(network => ({ id: network + '.*', network, station: '*' }));
  seedLinkStationInventoryAt = Date.now();
  seedLinkState.stationCatalogCount = null;
  seedLinkState.stationCatalogSample = [];
  seedLinkState.subscribedStations = seedLinkStationSubscriptions.map(station => station.id);
  return seedLinkStationSubscriptions;
}

async function fetchSeedLinkStationMetadata(availableIds) {
  const groups = new Map();
  const networks = [...SEEDLINK_NETWORKS].sort((a, b) => b.length - a.length);
  for (const rawId of availableIds) {
    const id = normalizeSeedLinkStationId(rawId);
    const network = networks.find(code => id.startsWith(code + '_'));
    if (!network) continue;
    const station = id.slice(network.length + 1);
    if (!/^[A-Z0-9]{1,8}$/.test(station)) continue;
    if (!groups.has(network)) groups.set(network, new Set());
    groups.get(network).add(station);
  }
  const results = await Promise.all([...groups.entries()].map(async ([network, stations]) => {
    const params = new URLSearchParams({
      network, station: [...stations].join(','), level: 'station',
      format: 'text', includerestricted: 'false', nodata: '404'
    });
    try {
      const result = await fetchFdsnFromProviders('station', params, METADATA_PROVIDERS, { timeoutMs: 12000, accept: 'text/plain' });
      return parseMarmaraStationInventory(result.data, [network], Date.now(), Math.max(30, stations.size));
    } catch (error) {
      console.warn('[SeedLink station metadata]', network, error.message);
      return [];
    }
  }));
  const byId = new Map();
  for (const station of results.flat()) byId.set(station.id, station);
  return [...byId.values()].slice(0, 30);
}

async function fetchStationChannels(network, station) {
  network = String(network || '').toUpperCase();
  station = String(station || '').toUpperCase();
  if (!KOERI_ALLOWED_NETWORKS.has(network) || !/^[A-Z0-9]{1,8}$/.test(station)) {
    throw Object.assign(new Error('Geçersiz EIDA ağ/istasyon kodu.'), { status: 400 });
  }
  const now = new Date().toISOString();
  const params = new URLSearchParams({ network, station, location: '*', channel: '*', level: 'channel', format: 'text',
    includerestricted: 'false', startbefore: now, endafter: now, nodata: '404' });
  const errors=[];
  for (const provider of METADATA_PROVIDERS) {
    try {
      const result = await fetchFdsnFromProviders('station', params, [provider], { timeoutMs: 12000, accept: 'text/plain' });
      const byId = new Map();
      for (const line of result.data.split(/\r?\n/)) {
        if (!line.trim() || line.trim().startsWith('#')) continue;
        const p = line.split('|').map(x => x.trim());
        if (p.length < 17 || p[0] !== network || p[1] !== station) continue;
        const code = p[3], sampleRate = Number(p[14]), lat = Number(p[4]), lon = Number(p[5]);
        if (!/^[A-Z0-9]{3}$/.test(code) || !Number.isFinite(sampleRate) || sampleRate < 20 || sampleRate > 500) continue;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const startMs = Date.parse(p[15] || '1900-01-01T00:00:00Z');
        const endMs = p[16] ? Date.parse(p[16]) : Infinity, nowMs = Date.now();
        if ((Number.isFinite(startMs) && startMs > nowMs) || (Number.isFinite(endMs) && endMs < nowMs)) continue;
        const location = p[2] || '';
        byId.set(`${location}.${code}`, { network, station, location, channel: code, sampleRate, lat, lon, units: p[13] || '', start: p[15] || '', end: p[16] || '' });
      }
      const channels = [...byId.values()].sort((a,b) => {
        const az=a.channel.endsWith('Z')?0:1, bz=b.channel.endsWith('Z')?0:1;
        return az-bz || a.channel.localeCompare(b.channel) || a.location.localeCompare(b.location);
      });
      if (!channels.length) throw new Error('Bu sağlayıcı etkin 20–500 Hz kanallı satır döndürmedi.');
      return { channels, provider: result.provider };
    } catch(error) { errors.push(`${provider.name}: ${error.message}`); }
  }
  throw Object.assign(new Error(`İstasyon için etkin kanal bulunamadı. ${errors.join(' | ')}`), { status: 502, details: errors });
}

async function probeFdsnProviders(service, providers) {
  const errors = [];
  for (const provider of providers) {
    try {
      const response = await fetch(`${provider.base}/fdsnws/${service}/1/version`, { signal: AbortSignal.timeout(6000) });
      if (response.ok) return { ok: true, provider: provider.name, httpStatus: response.status };
      errors.push(`${provider.name}: HTTP ${response.status}`);
    } catch (error) { errors.push(`${provider.name}: ${error.message}`); }
  }
  return { ok: false, provider: null, error: errors.join(' | ') };
}

async function proxyKandilli(req, res, kind) {
  const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const q = validFdsnWindow(u);
  if (q.error) return json(res, 400, { ok: false, error: q.error });
  try {
    if (kind === 'availability') {
      const result = await fetchKandilliAvailability(q);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Data-Source': result.provider });
      return res.end(result.data);
    }
    const result = await fetchKandilliMseed(q);
    res.writeHead(200, { 'Content-Type': 'application/vnd.fdsn.mseed', 'Content-Disposition': `attachment; filename="KOERI_${q.network}_${q.station}_${q.channel}.mseed"`, 'Cache-Control': 'no-store', 'X-Data-Source': result.provider });
    return res.end(result.data);
  } catch (error) {
    return json(res, error.status || 502, { ok: false, error: error.message, providers: error.details || [] });
  }
}
const evalrespCache = new AsyncTtlCache({ ttlMs: 6 * 3600e3, failTtlMs: 60e3, max: 500 });
function fetchEvalrespComplex(q, seis, sampleRate, fftLength) {
  const startMillis = seis.startTime?.toMillis ? seis.startTime.toMillis() : Date.parse(seis.startTime);
  if (!Number.isFinite(startMillis)) return Promise.reject(new Error('Evalresp için gerçek dalga başlangıç zamanı okunamadı.'));
  const time = new Date(startMillis).toISOString().replace(/\.\d{3}Z$/, '').replace(/-/g, '.');
  // Alet yanıtı epoch'u saatler boyunca sabittir; saat kovası + FFT uzunluğu anahtarı önbelleği isabetli tutar.
  const cacheKey = [q.network,q.station,q.location,q.channel,Math.floor(startMillis / 3600e3),sampleRate,fftLength].join('|');
  return evalrespCache.get(cacheKey, async () => {
    const url = buildEvalrespUrl({network:q.network,station:q.station,location:q.location,channel:q.channel,time,sampleRate,fftLength});
    const response = await fetch(url, {headers:{Accept:'text/plain'}, signal:AbortSignal.timeout(15000)});
    const body = await response.text();
    if (!response.ok) throw new Error(`EarthScope evalresp HTTP ${response.status}: ${body.slice(0,180).replace(/\s+/g,' ')}`);
    return parseEvalrespComplex(body, fftLength / 2, sampleRate / fftLength);
  });
}

async function decodeAndCorrectKandilli(q, raw) {
  const sp=await import('seisplotjs/nodeonly');
  const format=q.format || (raw[0]===0x4d && raw[1]===0x53 ? '3' : '2');
  const parser=format==='3' ? sp.mseed3 : (sp.miniseed||sp);
  const parseRecords=format==='3' ? parser?.parseMSeed3Records : parser?.parseDataRecords;
  if(typeof parseRecords!=='function'||typeof parser.merge!=='function') throw new Error(`SeisplotJS MiniSEED ${format} çözümleyicisi yüklenemedi.`);
  const ab=raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength);
  const records=parseRecords(ab);
  if(!records?.length) throw new Error('MiniSEED dosyasında çözülebilir kayıt yok.');
  const byChannel=parser.byChannel(records);
  if(byChannel.size!==1) throw new Error(`Tek kanal bekleniyordu; dosyada ${byChannel.size} kanal var. Her kanalı ayrı çözümlemek gerekiyor.`);
  const channelRecords=[...byChannel.values()][0];
  let seis=parser.merge(channelRecords);
  if(!seis) throw new Error('MiniSEED kayıtlarından zaman serisi oluşturulamadı.');
  if(!seis.isContiguous()) {
    const segments=[...seis.segments].filter(segment=>segment && segment.y && segment.y.length>=20)
      .sort((a,b)=>b.y.length-a.y.length);
    if(!segments.length) throw new Error('MiniSEED kaydında kalibrasyon için yeterli kesintisiz bölüm yok.');
    seis=new sp.seismogram.Seismogram(segments[0]);
  }
  const stationXmlResult=await fetchKandilliResponse(q);
  const {DOMParser}=await import('@xmldom/xmldom');
  const doc=new DOMParser({errorHandler:{warning:()=>{},error:(m)=>{throw new Error(m)},fatalError:(m)=>{throw new Error(m)}}}).parseFromString(stationXmlResult.xml,'application/xml');
  require('./stationxml-node').installStationXmlDomCompatibility(doc);
  const inventory=sp.stationxml.parseStationXml(doc);
  const loc=seis.locationCode||'';
  const channels=[...sp.stationxml.findChannels(inventory,q.network,q.station,loc,q.channel)];
  const ch=channels.find(x=>x.response && x.codes && x.codes()===seis.codes()
    && typeof x.isActiveAt==='function' && x.isActiveAt(seis.startTime) && x.isActiveAt(seis.endTime));
  if(!ch?.response) throw new Error('MiniSEED kaydının zaman aralığıyla eşleşen etkin StationXML kanal yanıtı bulunamadı. Kalibrasyon yapılmadı.');
  const sensitivity=Number(ch.response.instrumentSensitivity?.sensitivity);
  if(!Number.isFinite(sensitivity)||sensitivity<=0) throw new Error('StationXML toplam instrument sensitivity geçersiz.');
  const inputUnit=ch.response.instrumentSensitivity?.inputUnits;
  if(!normalizePhysicalUnit(inputUnit)) throw new Error(`StationXML fiziksel giriş birimi desteklenmiyor: ${inputUnit || 'belirsiz'}.`);
  const fs=Number(seis.sampleRate);
  if(!Number.isFinite(fs)||fs<20||fs>500) throw new Error(`Örnekleme hızı desteklenen aralıkta değil: ${fs} Hz.`);
  const nyq=fs/2, lowCut=Math.max(0.005,fs/1000), lowPass=Math.max(lowCut*2,fs/500), highPass=nyq*0.80, highCut=nyq*0.90;
  if(!(lowCut<lowPass && lowPass<highPass && highPass<highCut)) throw new Error('Kanal örnekleme hızına uygun güvenli dekonvolüsyon bandı oluşturulamadı.');
  const demeaned=sp.filter.rMean(seis);
  const tapered=sp.taper.taper(demeaned);
  const values=Array.from(tapered.y||[]);
  if(values.length<20) throw new Error('Kalibrasyon için yeterli dalga örneği yok.');
  const packed=sp.fft.calcDFT(Float32Array.from(values));
  let samples, method, responseModel, correctedUnits, timestampOffset=0, evalrespUsed=false;
  let evalrespError=null;
  try {
    const rows=await fetchEvalrespComplex(q,seis,fs,packed.length);
    const correctedPacked=deconvolvePackedSpectrum(packed,rows,fs,{lowCut,lowPass,highPass,highCut},1e-3);
    const corrected=sp.fft.inverseDFT(correctedPacked,values.length);
    for(let i=0;i<corrected.length;i++)corrected[i]*=packed.length;
    samples=Array.from(corrected);
    if(!samples.length||!samples.every(Number.isFinite))throw new Error('Evalresp dekonvolüsyon sonucu geçersiz.');
    method='EarthScope evalresp full StationXML stage response + frequency-domain deconvolution';
    responseModel='evalresp-full-stage';
    correctedUnits='m/s²';
    evalrespUsed=true;
  } catch(error) {
    evalrespError=error;
    const responseError=validateSupportedResponse(ch.response);
    if(responseError) throw new Error(`Tam çok aşamalı StationXML yanıtı EarthScope evalresp ile değerlendirilemedi (${error.message}); yerel güvenli PZ düzeltmesi de uygun değil: ${responseError}`);
    const displacement=sp.transfer.transfer(tapered,ch.response,lowCut,lowPass,highPass,highCut);
    if(!displacement||!displacement.isContiguous())throw new Error('Alet yanıtı düzeltmesinden sonra kesintisiz veri elde edilemedi.');
    const y=Array.from(displacement.y||[]);
    // SeisplotJS transfer() returns displacement in metres regardless of the
    // original StationXML input unit; convert that displacement to acceleration.
    const processed=responseToAcceleration(y,fs,displacement.yUnit,displacement.yUnit);
    samples=processed.samples;
    timestampOffset=processed.sampleOffsetSamples;
    method=processed.method;
    responseModel='PZ-first-stage-only';
    correctedUnits=displacement.yUnit;
  }
  // sp.taper varsayılanı her uçta %5'lik Hann penceresidir; en yeni örnekler sıfıra doğru bastırılır.
  // Bastırılmış uçlar yayınlanmaz: her iki uçtan %5 (+1 örnek) kırpılır.
  const trimEdge=Math.min(Math.floor(samples.length*0.05)+1,Math.floor(samples.length/4));
  if(samples.length-2*trimEdge<20) throw new Error('Kenar kırpmasından sonra kalibre pencere çok kısa kaldı.');
  samples=samples.slice(trimEdge,samples.length-trimEdge);
  timestampOffset+=trimEdge;
  const coords={lat:Number(ch.latitude),lon:Number(ch.longitude)};
  if(!Number.isFinite(coords.lat)||!Number.isFinite(coords.lon)) throw new Error('StationXML kanal koordinatı eksik; istasyon tetik hesabına alınamaz.');
  const start=seis.startTime?.toMillis ? seis.startTime.toMillis() : Date.parse(seis.startTime);
  if(!Number.isFinite(start)) throw new Error('Düzeltilmiş dalga başlangıç zamanı okunamadı.');
  const timestamp=start+timestampOffset/fs*1000;
  return {ok:true,source:'EIDA-FDSN',waveformProvider:null,format:`MiniSEED${format}`,unit:'m/s2',calibrated:true,responseCorrected:true,
    calibration:{trimmedEdgeSamples:trimEdge,method,responseModel,inputUnits:inputUnit,correctedUnits,output:'acceleration',unit:'m/s²',bandHz:[lowCut,highCut],responseChannel:ch.codes(),responseSensitivity:sensitivity,stationXMLProvider:stationXmlResult.provider,evalrespProvider:evalrespUsed?'EarthScope IRISWS evalresp':null,evalrespFallbackError:evalrespError?.message||null},
    station:{network:q.network,code:q.station,lat:coords.lat,lon:coords.lon,name:q.station},timestamp,sampleRate:fs,samples,
    rawSampleCount:values.length,processedSampleCount:samples.length,recordCount:records.length,liveStream:false};
}
async function proxyKandilliCalibrated(req,res) {
  const u=new URL(req.url,`http://${req.headers.host||'localhost'}`),q=validFdsnWindow(u);
  if(q.error)return json(res,400,{ok:false,error:q.error});
  try { const waveform=await fetchKandilliMseed(q); const out=await decodeAndCorrectKandilli(q,waveform.data); out.waveformProvider=waveform.provider; return json(res,200,out); }
  catch(err){return json(res,err.status||502,{ok:false,error:err.message,calibrated:false,responseCorrected:false,providers:err.details||[]});}
}
async function proxyKandilliResponse(req,res) {
  const u=new URL(req.url,`http://${req.headers.host||'localhost'}`),q=validFdsnWindow(u);
  if(q.error)return json(res,400,{ok:false,error:q.error});
  try { const result=await fetchKandilliResponse(q);res.writeHead(200,{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'no-store','X-Data-Source':result.provider});return res.end(result.xml); }
  catch(err){return json(res,err.status||502,{ok:false,error:err.message});}
}

async function proxyKandilliTrace(req,res) {
  const u=new URL(req.url,`http://${req.headers.host||'localhost'}`),q=validFdsnWindow(u);
  if(q.error)return json(res,400,{ok:false,error:q.error});
  try {
    const waveform=await fetchKandilliMseed(q);
    const data=waveform.data;
    const sp=await import('seisplotjs/nodeonly');
    const ms=sp.miniseed||sp;
    if(typeof ms.parseDataRecords!=='function') throw new Error('seisplotjs MiniSEED parser API bulunamadı.');
    const ab=data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);
    const records=ms.parseDataRecords(ab);
    if(!records?.length)throw new Error('MiniSEED içinde çözülebilir kayıt bulunamadı.');
    const traces=[];
    for(const rec of records){
      const decoded=rec.decompress();
      const values=Array.from(decoded||[]).filter(Number.isFinite);
      if(!values.length)continue;
      const h=rec.header||{};
      const maxPoints=6000,step=Math.max(1,Math.ceil(values.length/maxPoints));
      const display=[];for(let i=0;i<values.length;i+=step)display.push(values[i]);
      let sum=0,peak=0;for(const v of values){sum+=v*v;peak=Math.max(peak,Math.abs(v));}
      traces.push({codes:typeof rec.codes==='function'?rec.codes():`${q.network}.${q.station}..${q.channel}`,
        sampleRate:Number(h.sampleRate||h.calcSampleRate?.()||0),sampleCount:values.length,
        startTime:String(h.startTime||h.starttime||q.start),encoding:Number(h.encoding??h.dataEncoding??-1),
        peakCounts:peak,rmsCounts:Math.sqrt(sum/values.length),values:display});
    }
    if(!traces.length)throw new Error('MiniSEED kayıtları bulundu ancak örnekler çözülemedi. Dosyayı indirip sağlayıcı/kanal kodu ile incelemek gerekir.');
    return json(res,200,{ok:true,source:waveform.provider,format:'MiniSEED',unit:'raw-counts',calibrated:false,responseCorrected:false,liveStream:false,recordCount:records.length,traces,
      note:'Örnekler MiniSEED içinden çözüldü ancak ham sayımdır. StationXML alet yanıtı kaldırılmadan fiziksel ivme olarak yorumlanamaz.'});
  } catch(err) { return json(res,err.status||502,{ok:false,error:err.message,liveStream:false}); }
}


// --- Statik dosyalar: bellekte önbellek, brotli/gzip, ETag/304 (333 KB index.html her istekte diskten okunmaz) ---
const staticCache = new Map();
function getStatic(name) {
  const now = Date.now();
  let entry = staticCache.get(name);
  if (entry && now - entry.checkedAt < 3000) return entry;
  const file = path.join(__dirname, name);
  const st = fs.statSync(file);
  if (!entry || entry.mtimeMs !== st.mtimeMs || entry.size !== st.size) {
    const raw = fs.readFileSync(file);
    entry = {
      raw, mtimeMs: st.mtimeMs, size: st.size,
      gzip: zlib.gzipSync(raw, { level: 9 }),
      br: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }),
      etag: 'W/"' + crypto.createHash('sha1').update(raw).digest('base64url') + '"'
    };
  }
  entry.checkedAt = now;
  staticCache.set(name, entry);
  return entry;
}
function sendStatic(req, res, name, type, extraHeaders = {}) {
  let entry;
  try { entry = getStatic(name); }
  catch { res.writeHead(name === 'index.html' ? 500 : 404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(`${name} bulunamadı`); }
  const headers = { 'Content-Type': type, ETag: entry.etag, 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding', ...extraHeaders };
  const inm = String(req.headers['if-none-match'] || '').split(',').map(x => x.trim().replace(/^W\//, ''));
  if (inm.includes(entry.etag.replace(/^W\//, '')) || inm.includes('*')) { res.writeHead(304, headers); return res.end(); }
  const accept = String(req.headers['accept-encoding'] || '');
  let body = entry.raw;
  if (/\bbr\b/.test(accept)) { body = entry.br; headers['Content-Encoding'] = 'br'; }
  else if (/\bgzip\b/.test(accept)) { body = entry.gzip; headers['Content-Encoding'] = 'gzip'; }
  headers['Content-Length'] = body.length;
  res.writeHead(200, headers);
  return res.end(req.method === 'HEAD' ? undefined : body);
}
// Hızlı yeniden bağlanma ve istemci bellek sızıntısı koruması: SSE istemcisi yazma hatasında listeden düşer.
const SSE_MAX_CLIENTS = 2000;
const triggerRate = new Map(); // ip -> { n, resetAt }
function triggerAllowed(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim() || 'unknown';
  const now = Date.now();
  let r = triggerRate.get(ip);
  if (!r || now > r.resetAt) { r = { n: 0, resetAt: now + 60000 }; triggerRate.set(ip, r); }
  if (triggerRate.size > 5000) for (const [k, v] of triggerRate) if (now > v.resetAt) triggerRate.delete(k);
  return ++r.n <= 12;
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url.startsWith('/kandilli/availability?')) return proxyKandilli(req, res, 'availability');
  if (req.method === 'GET' && req.url.startsWith('/kandilli/waveform?')) return proxyKandilli(req, res, 'waveform');
  if (req.method === 'GET' && req.url.startsWith('/kandilli/trace?')) return proxyKandilliTrace(req, res);
  if (req.method === 'GET' && req.url.startsWith('/kandilli/calibrated?')) return proxyKandilliCalibrated(req,res);
  if (req.method === 'GET' && req.url.startsWith('/kandilli/response?')) return proxyKandilliResponse(req,res);
  if (req.method === 'GET' && req.url === '/kandilli/stations') {
    fetchStationInventory().then(result => {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Data-Source': result.provider });
      res.end(result.data);
    }).catch(error => json(res, 502, { ok: false, error: error.message, providers: error.details || [] }));
    return;
  }
  if (req.method === 'GET' && req.url.startsWith('/kandilli/channels?')) {
    const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    fetchStationChannels(u.searchParams.get('network'), u.searchParams.get('station'))
      .then(result => json(res, 200, { ok: true, station: `${u.searchParams.get('network')}.${u.searchParams.get('station')}`, provider: result.provider, channels: result.channels }))
      .catch(error => json(res, error.status || 502, { ok: false, error: error.message, providers: error.details || [] }));
    return;
  }
  if (req.method === 'GET' && req.url === '/kandilli/health') {
    Promise.all([
      probeFdsnProviders('dataselect', WAVEFORM_PROVIDERS),
      probeFdsnProviders('station', METADATA_PROVIDERS)
    ]).then(([waveform, stationMetadata]) => {
      const ok = waveform.ok || stationMetadata.ok;
      json(res, ok ? 200 : 502, {
        ok, readyForCalibration: waveform.ok && stationMetadata.ok,
        provider: 'KOERI / EIDA / EarthScope', waveformMode: 'delayed-fdsn-archive-polling', liveStream: false,
        services: { miniSEED: waveform, stationXML: stationMetadata },
        note: 'Bu kontrol servis uçlarının erişimini ölçer; belirli bir istasyonda veri bulunduğunu veya kalibrasyonun başarılı olduğunu kanıtlamaz.'
      });
    }).catch(error => json(res, 502, { ok: false, error: error.message, liveStream: false }));
    return;
  }
  // Reports real activity from the native delayed FDSN archive pollers; WS clients alone do not count as provider data.
  if (req.method === 'GET' && req.url === '/early-warning-health') {
    const readiness = assessEarlyWarningReadiness({
      now: Date.now(),
      seedLink: seedLinkState,
      stationStates: stationEngine.states,
      archiveFeeds: [...kandilliPolls.values()]
    });
    return json(res, 200, { ok: true, ...readiness });
  }
  if (req.method === 'GET' && req.url === '/regional-stations') {
    const now = Date.now();
    const stations = REGIONAL_STATIONS.map(station => regionalStationSnapshot(
      station,
      seedLinkMetrics.stations.get(station.id) || null,
      now,
      seedLinkRawStationMetrics.get(station.id) || null
    ));
    const summary = {
      stationCount: stations.length,
      measuredStationCount: stations.filter(station => station.measured).length,
      liveStationCount: stations.filter(station => station.status === 'live').length,
      delayedStationCount: stations.filter(station => station.status === 'delayed').length,
      staleStationCount: stations.filter(station => station.status === 'stale' || station.status === 'offline').length
    };
    const endpointHost = seedLinkState.endpointHost || null;
    return json(res, 200, {
      ok: true,
      updatedAt: now,
      region: REGIONAL_PROVINCES,
      source: {
        provider: seedLinkState.provider,
        transport: seedLinkTransportLabel(activeSeedLinkEndpoint()?.url),
        endpointHost,
        transportConnected: seedLinkState.transportConnected === true,
        handshakeReady: seedLinkState.handshakeReady === true,
        lastDataAt: seedLinkState.lastDataAt,
        lastRawPacketAt: seedLinkState.lastRawPacketAt,
        rawPacketAgeMs: seedLinkState.lastRawPacketAt == null ? null : Math.max(0, now - seedLinkState.lastRawPacketAt),
        rawPackets: seedLinkState.rawPackets,
        reconnects: seedLinkState.reconnects,
        providerSwitches: seedLinkState.providerSwitches,
        lastError: seedLinkState.lastError
      },
      summary,
      stations,
      note: 'Envanter ve canlı veri ayrı durumdur. Kalibre edilmiş örnek yaşı ile ham paket yaşı ayrı ölçülür. Ham paket gelmesi, alet yanıtının başarıyla düzeltildiğini kanıtlamaz.'
    });
  }
  if (req.method === 'GET' && req.url === '/station-health') {
    const now = Date.now();
    const feeds = [...kandilliPolls.values()];
    const seedDataAgeMs = seedLinkState.lastDataAt == null ? null : now - seedLinkState.lastDataAt;
    const seedRecent = seedDataAgeMs !== null && seedDataAgeMs >= 0 && seedDataAgeMs <= 5000;
    const liveMeasurements = seedLinkMetrics.snapshot(now);
    const stationSummary = summarizeStationFeeds({
      liveStations: liveMeasurements.stations,
      archiveFeeds: feeds,
      now
    });
    const lastDataAt = Math.max(...liveMeasurements.stations.map(x => x.sampleEndAt), 0) || null;
    const activeStations = stationSummary.activeStations;
    const threeComponentResearch = seedLinkThreeComponentResearch.snapshot(now);
    const {
      rawChannelCounts: _rawChannelCounts,
      channelDiagnostics: _channelDiagnostics,
      ...publicSeedLinkState
    } = seedLinkState;
    const diagnosticFields = process.env.MARMARA_DIAGNOSTICS === '1'
      ? { rawChannelCounts: _rawChannelCounts, channelDiagnostics: _channelDiagnostics }
      : {};
    const seedLink = {
      ...publicSeedLinkState,
      ...diagnosticFields,
      dataAgeMs: seedLinkState.lastDataAt == null ? null : now - seedLinkState.lastDataAt,
      measurementCount: liveMeasurements.totalMeasurements,
      stationCountMeasured: liveMeasurements.stationCount,
      underFiveSecondsStationCount: liveMeasurements.underFiveSecondsStationCount,
      stationMeasurements: liveMeasurements.stations
    };
    return json(res, 200, {
      ok: true, service: 'marmara-pulse-integrated-station-bridge',
      providerConnected: seedRecent, hasAcceptedData: activeStations.length > 0, connectedClients: stationWss.clients.size,
      activeArchiveFeeds: feeds.length, freshDataFeeds: stationSummary.freshDataFeedCount,
      activeStations, lastDataAt,
      waveformMode: seedRecent ? 'seedlink-v4-near-real-time' : stationSummary.freshDataFeedCount ? 'fdsn-archive-secondary' : 'offline',
      liveStream: seedRecent, liveMeasurementCount: liveMeasurements.totalMeasurements,
      acceptedStationCount: stationSummary.acceptedStationCount,
      liveStationCount: liveMeasurements.underFiveSecondsStationCount,
      secondaryStationCount: Math.max(0, liveMeasurements.stationCount - liveMeasurements.underFiveSecondsStationCount),
      liveUnderFiveSecondsStationCount: liveMeasurements.underFiveSecondsStationCount,
      admissionPolicy: { ...stationAdmission, decisions: stationAdmission.decisions.slice(-20) },
      seedLink,
      earlyWarning: {
        algorithmVersion: 'MARMARA-PWAVE-GRID-0.1',
        status: 'candidate-only-not-public-alert',
        waveformStationsTracked: earlyWarningEngine.picker.states.size,
        currentPicks: earlyWarningEngine.triggers.length,
        candidateCount: seedLinkState.earlyWarningCandidates,
        lastCandidate: seedLinkState.lastEarlyWarningCandidate
      },
      threeComponentResearch,
      providers: [...new Set([...stationSummary.freshArchiveFeeds.flatMap(x => [x.waveformProvider, x.stationXMLProvider]).filter(Boolean), ...(seedRecent ? [seedLinkState.provider] : [])])],
      lastErrors: [...feeds.filter(x => x.lastError).slice(0, 5).map(x => ({ station: x.station, error: x.lastError })), ...(seedLinkState.lastError ? [{ station: 'SeedLink upstream', error: seedLinkState.lastError }] : [])],
      note: seedRecent ? '5 saniye veya daha hızlı kalibre edilmiş Marmara SeedLink verisi alınıyor. 5–10 saniye yalnızca Marmara içi ikincil görüntülemedir; 10 saniye ve üzeri reddedilir.'
        : stationSummary.freshDataFeedCount ? '5–10 saniyelik Marmara içi ikincil veri var; erken uyarı değerlendirmesine katılmaz.'
          : 'Kabul koşullarını sağlayan güncel Sakarya–Düzce–Bolu SeedLink örneği yok.'
    });
  }
  if (req.method === 'POST' && req.url === '/station-ingest') {
    if (!STATION_INGEST_TOKEN || STATION_INGEST_TOKEN.length < 32) return json(res, 503, { error: 'STATION_INGEST_TOKEN en az 32 karakter olarak yapılandırılmalı.' });
    const auth = String(req.headers.authorization || '');
    const supplied = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const a = Buffer.from(supplied), b = Buffer.from(STATION_INGEST_TOKEN);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return json(res, 401, { error: 'Unauthorized' });
    let body = '', oversized = false;
    req.on('data', chunk => { body += chunk; if (body.length > 1024 * 1024) { oversized = true; body = ''; } });
    req.on('end', () => {
      try {
        if (oversized) return json(res, 413, { error: 'Payload too large' });
        const frame = JSON.parse(body || '{}');
        if (!frame || frame.type !== 'waveform') return json(res, 422, { error: 'Yalnızca normalize waveform paketi kabul edilir; katalog/trigger paketi değildir.' });
        const externalStationId = String(frame.station?.network || '').toUpperCase() + '.' + String(frame.station?.code || '').toUpperCase();
        if (!seedLinkAllowedStationIds.has(externalStationId)) return json(res, 422, { error: 'Yalnızca canlı envanter ve koordinat doğrulaması yapılmış bölgesel istasyonlar kabul edilir.' });
        const externalEndAt = Number(frame.timestamp) + (Array.isArray(frame.samples) ? frame.samples.length - 1 : 0) / Number(frame.sampleRate) * 1000;
        const externalNow = Date.now();
        const externalAgeMs = externalNow - externalEndAt;
        const externalAdmission = assessStationData(frame.station, externalAgeMs);
        recordStationAdmission(frame.station, externalAgeMs, externalAdmission, 'external-ingest');
        if (!externalAdmission.accepted) return json(res, 422, { error: 'İstasyon kabul politikası: ' + externalAdmission.reason });
        const result = externalStationEngine.ingest(frame, externalNow, { maxAgeMs: 9999, source: 'external-ingest' });
        if (result.error) return json(res, 422, { error: result.error });
        const p = result.packet;
        const waveform = { type: 'waveform', station: p.station, timestamp: p.timestamp, sampleRate: p.sampleRate,
          unit: 'g', source: 'external-ingest', calibrated: true, responseCorrected: true, samples: p.samplesG };
        const payload = JSON.stringify(waveform);
        for (const client of stationWss.clients) if (client.readyState === WebSocket.OPEN) {
          if (client.bufferedAmount > 2 * 1024 * 1024) { client.close(1013, 'client too slow'); continue; }
          client.send(payload);
        }
        if (result.candidate) {
          const event = JSON.stringify(result.candidate);
          for (const client of stationWss.clients) if (client.readyState === WebSocket.OPEN) client.send(event);
        }
        return json(res, 202, { ok: true, station: p.stationId, metrics: result.metrics, candidate: !!result.candidate });
      } catch { return json(res, 400, { error: 'Invalid JSON payload' }); }
    });
    return;
  }
  if (req.url === '/config' && req.method === 'GET') return json(res, 200, { googleClientId: GOOGLE_CLIENT_ID });
  if (req.url === '/sources' && req.method === 'GET') { ensureBackgroundSourceConnections(); return json(res, 200, { region: 'Marmara ve yakın çevresi', bounds: REGION, sources: status.sources, emscRealtime: { ...emscRealtime }, upstreamConnections: { catalogPolling: { afad: afadBusy, kandilli: kandilliBusy, emsc: emscBusy }, seedLink: { connecting: seedLinkState.connecting, connected: seedLinkState.connected, handshakeReady: seedLinkState.handshakeReady, lastDataAt: seedLinkState.lastDataAt }, emscRealtime: { connected: emscRealtime.connected, reconnects: emscRealtime.reconnects } }, note: 'Katalog yalnızca Marmara ve yakın çevresini kapsar. AFAD resmî katalog; Kandilli topluluk API aracısı; EMSC FDSN/WebSocket. Katalog verisi ham istasyon dalga biçimi veya erken uyarı değildir.' }); }
  if (req.url === '/auth/google' && req.method === 'POST') {
    let body = ''; req.on('data', c => { body += c; if (body.length > 12000) req.destroy(); });
    req.on('end', async () => {
      try {
        if (!GOOGLE_CLIENT_ID) return json(res, 503, { error: 'Google girişi sunucuda etkinleştirilmemiş. GOOGLE_CLIENT_ID ortam değişkenini tanımlayın.' });
        const { credential } = JSON.parse(body || '{}');
        if (typeof credential !== 'string' || credential.length > 10000) return json(res, 400, { error: 'Geçersiz Google kimlik bilgisi.' });
        const verify = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential), { signal: AbortSignal.timeout(8000) });
        if (!verify.ok) return json(res, 401, { error: 'Google kimlik doğrulaması başarısız.' });
        const p = await verify.json();
        if (p.aud !== GOOGLE_CLIENT_ID || p.email_verified !== 'true' || !p.sub || !p.email) return json(res, 401, { error: 'Google hesabı doğrulanamadı veya e-posta doğrulanmamış.' });
        return json(res, 200, { user: { name: p.name || p.given_name || p.email.split('@')[0], email: p.email, picture: p.picture || '', sub: p.sub } });
      } catch { return json(res, 400, { error: 'Google giriş isteği işlenemedi.' }); }
    });
    return;
  }
  if (req.url === '/stream' || req.url.startsWith('/stream?')) {
    if (clients.size >= SSE_MAX_CLIENTS) { res.writeHead(503, { 'Retry-After': '5' }); return res.end(); }
    req.socket.setNoDelay(true); req.socket.setKeepAlive(true, 15000);
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n');
    send(res, 'snapshot', quakeStore.values().sort((a, b) => b.time.localeCompare(a.time)));
    send(res, 'status', status);
    clients.add(res);
    const drop = () => clients.delete(res);
    req.on('close', drop); req.on('error', drop); res.on('error', drop); res.on('close', drop);
    return;
  }
  if (req.method === 'POST' && req.url === '/trigger') {
    if (!triggerAllowed(req)) { res.writeHead(429, { 'Retry-After': '60' }); return res.end(); }
    let b = ''; req.on('data', c => { b += c; if (b.length > 1024) req.destroy(); });
    req.on('end', () => {
      try {
        const j = JSON.parse(b), lat = +j.lat, lon = +j.lon, deviceId = String(j.deviceId || '');
        if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !/^[a-f0-9-]{32,40}$/i.test(deviceId)) throw 0;
        onTrigger({ t: Date.now(), lat, lon, deviceId }); res.writeHead(204); res.end();
      } catch { res.writeHead(400); res.end(); }
    });
    return;
  }
  if (ICONS[req.url]) { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' }); return res.end(ICONS[req.url]); }
  if (req.url === '/manifest.json') { res.writeHead(200, { 'Content-Type': 'application/manifest+json' }); return res.end(MANIFEST); }
  if (req.url === '/history') {
    loadHistory().then(d => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(d)); })
      .catch(err => { res.writeHead(502, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: err.message })); });
    return;
  }
  if (req.url === '/health') { res.writeHead(200); return res.end('ok'); }
  if (req.url === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(404); return res.end(); }
  if (req.url === '/assets/marmara-pulse-alarm.mp3' || req.url.startsWith('/assets/marmara-pulse-alarm.mp3?')) return sendStatic(req, res, 'assets/marmara-pulse-alarm.mp3', 'audio/mpeg', { 'Cache-Control': 'public, max-age=31536000, immutable' });
  if (req.url === '/sw.js') return sendStatic(req, res, 'sw.js', 'application/javascript; charset=utf-8', { 'Service-Worker-Allowed': '/' });
  if (req.url === '/interface.css' || req.url.startsWith('/interface.css?')) return sendStatic(req, res, 'interface.css', 'text/css; charset=utf-8');
  if (req.url === '/pulse-redesign.css' || req.url.startsWith('/pulse-redesign.css?')) return sendStatic(req, res, 'pulse-redesign.css', 'text/css; charset=utf-8');
  if (req.url === '/pulse-alert-ux.css' || req.url.startsWith('/pulse-alert-ux.css?')) return sendStatic(req, res, 'pulse-alert-ux.css', 'text/css; charset=utf-8');
  if (req.url === '/pulse-alert-ux.js' || req.url.startsWith('/pulse-alert-ux.js?')) return sendStatic(req, res, 'pulse-alert-ux.js', 'application/javascript; charset=utf-8');
  if (req.url === '/pulse-alert-detail.css' || req.url.startsWith('/pulse-alert-detail.css?')) return sendStatic(req, res, 'pulse-alert-detail.css', 'text/css; charset=utf-8');
  if (req.url === '/pulse-alert-detail.js' || req.url.startsWith('/pulse-alert-detail.js?')) return sendStatic(req, res, 'pulse-alert-detail.js', 'application/javascript; charset=utf-8');
  if (req.url === '/research.html' || req.url.startsWith('/research.html?')) return sendStatic(req, res, 'research.html', 'text/html; charset=utf-8');
  if (req.url === '/research.css' || req.url.startsWith('/research.css?')) return sendStatic(req, res, 'research.css', 'text/css; charset=utf-8');
  if (req.url === '/research.js' || req.url.startsWith('/research.js?')) return sendStatic(req, res, 'research.js', 'application/javascript; charset=utf-8');
  if (req.url === '/research-core.js' || req.url.startsWith('/research-core.js?')) return sendStatic(req, res, 'research-core.js', 'application/javascript; charset=utf-8');
  if (req.url === '/research-data.json' || req.url.startsWith('/research-data.json?')) return sendStatic(req, res, 'research-data.json', 'application/json; charset=utf-8', { 'Cache-Control': 'no-store' });
  if (req.url === '/station-preview' || req.url === '/station-preview.html') return sendStatic(req, res, 'station-inventory-preview.html', 'text/html; charset=utf-8');
  const pathname = req.url.split('?')[0];
  // Uzantılı bilinmeyen yollar (örn. /eksik.js) için HTML döndürme; yalnızca uygulama yollarını index.html'e düşür.
  if (pathname !== '/' && /\.[A-Za-z0-9]{1,6}$/.test(pathname) && pathname !== '/index.html') { res.writeHead(404); return res.end(); }
  return sendStatic(req, res, 'index.html', 'text/html; charset=utf-8');
});

const stationWss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });
const kandilliWss = new WebSocketServer({ noServer:true, maxPayload:16*1024, perMessageDeflate:false });
const kandilliPolls = new Map();
const seedLinkState = { connected: false, transportConnected: false, handshakeReady: false, acceptedNetworks: [], acceptedStations: [], subscribedStations: [], handshakeAt: null, connecting: false, provider: SEEDLINK_ENDPOINTS[0].name, endpointHost: new URL(SEEDLINK_ENDPOINTS[0].url).host, providerSwitches: 0, connectedAt: null, lastDataAt: null, lastRawPacketAt: null, rawPackets: 0, packets: 0, calibratedPackets: 0, stalePacketsDropped: 0, lastError: null, stations: [], reconnects: 0, hello: null, protocolMessages: [], stationCatalogCount: null, stationCatalogSample: [], infoPackets: 0, infoStationCount: 0, binaryFrames: 0, rejectedFrames: 0, binaryFrameSamples: [], rejectedNetworks: [], lastLatencyMs: null, componentSelectorWarnings: [], rawChannelCounts: {}, channelDiagnostics: {} };
seedLinkState.earlyWarningCandidates = 0;
seedLinkState.lastEarlyWarningCandidate = null;
const seedLinkMetrics = new SeedLinkMetrics();
const seedLinkRawStationMetrics = new Map();
const seedLinkBuffers = new Map();
const seedLinkChannelSelector = new SeedLinkChannelSelector();
const seedLinkPendingHorizontals = new SeedLinkComponentQueue();

function appendSeedLinkRecordBuffer({ network, station, location, channel, format, rawRecord, receivedAt = Date.now() }) {
  const key = `${network}.${station}.${location || '--'}.${channel}.M${format}`;
  let entry = seedLinkBuffers.get(key);
  if (!entry) {
    entry = { network, station, location: location || '--', channel, format, chunks: [], bytes: 0,
      firstAt: receivedAt, lastAt: receivedAt, lastReceivedAt: receivedAt, lastSentEnd: null };
    seedLinkBuffers.set(key, entry);
  }
  if (entry.bytes + rawRecord.length > 2 * 1024 * 1024) {
    entry.chunks = [];
    entry.bytes = 0;
    entry.firstAt = receivedAt;
  }
  entry.chunks.push(Buffer.from(rawRecord));
  entry.bytes += rawRecord.length;
  entry.lastAt = receivedAt;
  entry.lastReceivedAt = receivedAt;
}
const seedLinkAllowedStationIds = new Set(REGIONAL_STATION_IDS); // INFO + FDSN koordinatlarıyla doğrulanan dinamik istasyon allowlist'i.
const seedLinkThreeComponentResearch = new SeedLinkThreeComponentResearch({ allowedStations: seedLinkAllowedStationIds, windowSeconds: 10 });
let seedLinkLastErrorLogAt = 0;
let seedLinkLastSuccessLogAt = 0;
let seedLinkLastStatusLogAt = 0;
let seedLinkSocket = null;
const seedLinkSkipStations = new Set(); // yeniden bağlanmada yalnızca reddedilen tekil istasyonlar atlanır.
let seedLinkStationSubscriptions = null, seedLinkStationInventoryAt = 0, seedLinkStationInventoryPromise = null;
let seedLinkFlushTimer = null;
let seedLinkReconnectTimer = null;
let seedLinkReconnectDelay = DEFAULT_RECONNECT_DELAY_MS;

function activeSeedLinkEndpoint() {
  return SEEDLINK_ENDPOINTS[seedLinkEndpointIndex] || SEEDLINK_ENDPOINTS[0];
}
function rotateSeedLinkEndpoint(reason) {
  if (SEEDLINK_ENDPOINTS.length < 2) return;
  seedLinkEndpointIndex = nextSeedLinkEndpointIndex(seedLinkEndpointIndex, SEEDLINK_ENDPOINTS.length);
  const next = activeSeedLinkEndpoint();
  seedLinkState.provider = next.name;
  seedLinkState.endpointHost = new URL(next.url).host;
  seedLinkState.providerSwitches += 1;
  seedLinkState.lastError = `${reason}; sıradaki kaynak: ${next.name}`;
  console.warn('[SeedLink failover]', seedLinkState.lastError);
}

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname !== '/ws/stations' && url.pathname !== '/ws/kandilli-live') {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'); socket.destroy(); return;
  }
  const origin = String(req.headers.origin || '');
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  const expectedOrigin = `${forwardedProto || (req.socket.encrypted ? 'https' : 'http')}://${forwardedHost}`;
  const originAllowed = !origin || (STATION_ALLOWED_ORIGINS.length ? STATION_ALLOWED_ORIGINS.includes(origin) : origin === expectedOrigin);
  if (!originAllowed) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return;
  }
  const target=url.pathname==='/ws/stations'?stationWss:kandilliWss;
  target.handleUpgrade(req, socket, head, ws => target.emit('connection', ws, req));
});
stationWss.on('connection', ws => {
  // Protocol ping/pong keeps the transport alive and detects dead mobile clients.
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  const transportHeartbeat = setInterval(() => {
    if (ws.readyState !== WebSocket.OPEN) { clearInterval(transportHeartbeat); clearInterval(appHeartbeat); return; }
    if (!ws.isAlive) {
      console.warn('[Station WS] transport heartbeat timeout; terminating stale client');
      ws.terminate();
      return;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch { ws.terminate(); }
  }, 25000);
  // A visible application heartbeat lets browser clients detect half-open connections
  // even when no earthquake waveform packet is being relayed at that instant.
  const appHeartbeat = setInterval(() => {
    if (ws.readyState !== WebSocket.OPEN) { clearInterval(appHeartbeat); return; }
    const age = seedLinkState.lastDataAt == null ? null : Date.now() - seedLinkState.lastDataAt;
    const fresh = age !== null && age >= 0 && age <= 5000;
    const acceptedStations = seedLinkMetrics.snapshot(Date.now()).stations.map(x => x.station);
    try {
      ws.send(JSON.stringify({ type: 'bridge_heartbeat', at: Date.now(), providerConnected: fresh,
        lastDataAt: seedLinkState.lastDataAt, activeStations: acceptedStations.slice(0, 12) }));
    } catch (err) { console.warn('[Station WS] heartbeat send failed:', err.message); }
  }, 10000);
  transportHeartbeat.unref?.(); appHeartbeat.unref?.();
  ws.on('close', (code, reason) => {
    clearInterval(transportHeartbeat); clearInterval(appHeartbeat);
    console.log(`[Station WS] client disconnected code=${code} reason=${String(reason || '').slice(0, 120)}`);
  });
  ws.on('error', err => console.warn('[Station WS] client error:', err.message));
  const age = seedLinkState.lastDataAt == null ? null : Date.now() - seedLinkState.lastDataAt;
    const fresh = age !== null && age >= 0 && age <= 5000;
  ws.send(JSON.stringify({ type: 'status', ok: fresh, provider: seedLinkState.provider,
    liveStream: fresh, lastDataAt: seedLinkState.lastDataAt, activeStations: seedLinkState.stations.slice(0, 12),
    message: fresh
      ? 'Gerçek EarthScope SeedLink akışı bağlı; kalibre edilmiş istasyon dalgaları köprüye aktarılıyor.'
      : 'WebSocket köprüsü açık; gerçek SeedLink istasyon paketi bekleniyor.' }));
});
kandilliWss.on('connection',(ws,req)=>{
  const u=new URL(req.url,`http://${req.headers.host||'localhost'}`);
  const q=validFdsnWindow(new URL(`http://local/?network=${encodeURIComponent(u.searchParams.get('network')||'KO')}&station=${encodeURIComponent(u.searchParams.get('station')||'')}&location=${encodeURIComponent(u.searchParams.get('location')||'*')}&channel=${encodeURIComponent(u.searchParams.get('channel')||'HNZ')}&start=${encodeURIComponent(new Date(Date.now()-40000).toISOString())}&end=${encodeURIComponent(new Date(Date.now()-20000).toISOString())}`));
  if(q.error){ws.send(JSON.stringify({type:'status',ok:false,message:q.error}));ws.close(1008,'Invalid station subscription');return;}
  const key=`${q.network}.${q.station}.${q.location}.${q.channel}`;let lastEnd=0,busy=false;
  const feedId=crypto.randomUUID();
  const feedState={id:feedId,station:`${q.network}.${q.station}`,channel:q.channel,location:q.location,connectedAt:Date.now(),lastDataAt:null,lastError:null,waveformProvider:null,stationXMLProvider:null};
  kandilliPolls.set(feedId,feedState);
  ws.send(JSON.stringify({type:'status',ok:true,mode:'fdsn-archive-tail-polling',message:'Kandilli EIDA gecikmeli arşiv kuyruğu başlatıldı. SeedLink değildir; 10 saniyede bir yalnızca yeni arşiv örnekleri sorgulanır.'}));
  const ARCHIVE_POLL_MS=10000;
  const poll=async()=>{
    if(busy||ws.readyState!==WebSocket.OPEN)return;busy=true;
    try{
      // Önceki sürüm her 20 sn'de 5 dakikalık pencere indirip yalnızca son 10 sn'yi yolluyordu:
      // verinin yarısı hiç iletilmiyor, her turda gereksiz büyük indirme + FFT yapılıyordu.
      // Şimdi pencere yalnızca son gönderilen uçtan (30 sn örtüşmeyle) başlar.
      const endMs=Date.now()-15000;
      const startMs=lastEnd?Math.max(lastEnd-30000,endMs-150000):endMs-60000;
      const window={...q,start:new Date(startMs).toISOString(),end:new Date(endMs).toISOString()};
      const waveform=await fetchKandilliMseed(window);const out=await decodeAndCorrectKandilli(window,waveform.data);
      const dt=1000/out.sampleRate;
      const freshFrom=Date.now()-5*60*1000;
      const chunkN=Math.min(5000,Math.max(20,Math.floor(out.sampleRate*10)));
      let first=Math.max(0,Math.ceil((lastEnd-out.timestamp)/dt),Math.ceil((freshFrom-out.timestamp)/dt));
      // Bir tur ıskalanırsa biriken veri 10 sn'lik ardışık paketlere bölünür (en fazla 6 paket = 60 sn).
      first=Math.max(first,out.samples.length-chunkN*6);
      let sent=0,lastError=null,lastTimestamp=null;
      for(let at=first;at<out.samples.length&&ws.readyState===WebSocket.OPEN;at+=chunkN){
        const samples=out.samples.slice(at,at+chunkN);
        if(samples.length<20)break;
        const timestamp=out.timestamp+at*dt;
        const frame={type:'waveform',station:out.station,timestamp,sampleRate:out.sampleRate,unit:'m/s2',calibrated:true,responseCorrected:true,samples};
        const sampleEndAt=timestamp+(samples.length-1)*dt, admissionNow=Date.now(), ageMs=admissionNow-sampleEndAt;
        const admission=assessStationData(out.station,ageMs);
        recordStationAdmission(out.station,ageMs,admission,'fdsn-archive');
        if(!admission.accepted){lastError=admission.reason==='age-10-seconds-or-more'?'Arşiv örneği 10 saniye veya daha eski; uygulama kabul etmedi.':'Marmara dışı istasyon 5 saniye sınırını karşılamıyor.';continue;}
        const result=archiveStationEngine.ingest(frame,admissionNow,{maxAgeMs:9999,source:'fdsn-archive'});
        if(result.error){lastError=result.error;break;}
        lastEnd=timestamp+samples.length*dt;lastTimestamp=timestamp;sent++;
        const payload=JSON.stringify({...frame,unit:'g',source:'fdsn-archive',samples:result.packet.samplesG});
        for(const client of stationWss.clients)if(client.readyState===WebSocket.OPEN)client.send(payload);
        feedState.lastDataAt=sampleEndAt;feedState.lastError=null;feedState.waveformProvider=waveform.provider;feedState.stationXMLProvider=out.calibration.stationXMLProvider;
      }
      // Gecikmeli arşiv paketleri yalnızca gösterim/analiz içindir; tetik adayı yayınlanmaz.
      if(sent)ws.send(JSON.stringify({type:'tail_status',ok:true,station:key,sampleCount:out.samples.length-first,packets:sent,timestamp:lastTimestamp,delayMs:Math.max(0,Date.now()-lastEnd),calibrated:true,waveformProvider:waveform.provider,stationXMLProvider:out.calibration.stationXMLProvider,mode:'fdsn-archive-tail-polling'}));
      else if(lastError){feedState.lastError=lastError;ws.send(JSON.stringify({type:'tail_status',ok:false,station:key,error:lastError}));}
    }catch(e){feedState.lastError=e.message;if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({type:'tail_status',ok:false,station:key,error:e.message}));}
    finally{busy=false;}
  };
  poll();const timer=setInterval(poll,ARCHIVE_POLL_MS);ws.on('close',()=>{clearInterval(timer);kandilliPolls.delete(feedId);});ws.on('error',()=>{clearInterval(timer);kandilliPolls.delete(feedId);});
});

// Persistent upstream SeedLink v4 connection. This runs in the Node service process,
// independently of whether a browser tab is open. Only response-corrected data enter StationEngine.
function startSeedLinkBackground() {
  if (seedLinkState.connecting || (seedLinkSocket && [WebSocket.CONNECTING, WebSocket.OPEN].includes(seedLinkSocket.readyState))) return;
  seedLinkState.connecting = true;
  seedLinkState.lastError = null;
  if (!seedLinkStationSubscriptions || Date.now() - seedLinkStationInventoryAt >= 6 * 3600e3) {
    getMarmaraSeedLinkStations().then(() => { seedLinkState.connecting = false; startSeedLinkBackground(); }).catch(error => {
      seedLinkState.connecting = false;
      seedLinkState.lastError = 'Bölgesel SeedLink istasyon envanteri alınamadı: ' + error.message;
      if (Date.now() - seedLinkLastErrorLogAt > 60000) { seedLinkLastErrorLogAt = Date.now(); console.error('[SeedLink Marmara envanteri]', error.message); }
      scheduleSeedLinkReconnect();
    });
    return;
  }
  const activeSubscriptions = seedLinkStationSubscriptions.filter(station => !seedLinkSkipStations.has(station.id));
  if (!activeSubscriptions.length) {
    seedLinkState.connecting = false;
    seedLinkState.lastError = 'Sakarya–Düzce–Bolu izinli istasyonlarının hiçbiri abonelik kabul etmedi; yeniden denenecek.';
    seedLinkSkipStations.clear(); scheduleSeedLinkReconnect(); return;
  }
  seedLinkState.subscribedStations = activeSubscriptions.map(station => station.id);
  const endpoint = activeSeedLinkEndpoint();
  seedLinkState.provider = endpoint.name;
  seedLinkState.endpointHost = new URL(endpoint.url).host;
  let handshakeStarted = false;
  let handshakeTimer = null, commandTimer = null, noDataTimer = null;
  try {
    const ws = endpoint.url.startsWith('seedlink+tls://')
      ? new SeedLinkTlsTransport(endpoint.url, { connectTimeoutMs: 15000 })
      : endpoint.url.startsWith('seedlink+tcp://')
        ? new SeedLinkTcpTransport(endpoint.url, { connectTimeoutMs: 15000 })
        : new WebSocket(endpoint.url, { handshakeTimeout: 15000, perMessageDeflate: false });
    const sendSeedLinkCommand = (command) => {
      seedLinkState.protocolMessages.push({ at: Date.now(), line: `> ${command}` });
      if (seedLinkState.protocolMessages.length > 30) seedLinkState.protocolMessages.shift();
      ws.send(`${command}\r\n`);
    };
    seedLinkSocket = ws;
    // Yalnızca Marmara ve yakın çevresinde envanterden seçilmiş tekil istasyonlara abone ol.
    // Sakarya, Düzce ve Bolu dışındaki bütün istasyonlar abonelik ve paket aşamasında reddedilir.
    const plan = seedLinkHandshakePlan([], []);
    const infoNetworks = [...SEEDLINK_NETWORKS];
    let pending = [
      ...plan.header.map(command => ({ command, group: null })),
      ...infoNetworks.map(network => ({ command: `INFO STATIONS ${network}_*`, group: null, infoNetwork: network }))
    ];
    let inFlight = null;
    let awaitingCommandReply = false;
    let endSent = false;
    let stationPlanBuilt = false;
    const availableStationIds = new Set();
    const skippedGroups = new Set(), acceptedGroups = new Set();
    const sendNextHandshakeCommand = () => {
      if (awaitingCommandReply || endSent || ws.readyState !== WebSocket.OPEN) return;
      while (pending.length && pending[0].group && skippedGroups.has(pending[0].group)) pending.shift();
      if (pending.length) {
        inFlight = pending.shift();
        awaitingCommandReply = true;
        const sentCommand = inFlight;
        sendSeedLinkCommand(inFlight.command);
        if (commandTimer) clearTimeout(commandTimer);
        commandTimer = setTimeout(() => {
          if (awaitingCommandReply && inFlight === sentCommand && ws.readyState === WebSocket.OPEN) {
            seedLinkState.lastError = 'SeedLink komut yanıtı zaman aşımı: ' + sentCommand.command;
            console.error('[SeedLink handshake timeout]', sentCommand.command);
            try { ws.close(4003, 'SeedLink handshake command timeout'); } catch {}
          }
        }, 10000);
        return;
      }
      if (!stationPlanBuilt) {
        stationPlanBuilt = true;
        seedLinkState.infoStationCount = availableStationIds.size;
        console.info(`[SeedLink Marmara inventory] SeedLink available=${availableStationIds.size} sample=${[...availableStationIds].slice(0,20).join(',')} networks=${infoNetworks.join(',')}; FDSN station coordinates are being resolved.`);
        const offeredRegionIds = [...availableStationIds].filter(rawId => {
          const normalized = normalizeSeedLinkStationId(rawId);
          return SEEDLINK_NETWORKS.some(network => normalized.startsWith(network + '_'));
        });
        console.info(`[SeedLink regional inventory] offered=${offeredRegionIds.join(',') || 'none'} fromTotal=${availableStationIds.size}`);
        fetchSeedLinkStationMetadata(offeredRegionIds).then(resolvedStations => {
          const availableSubscriptions = resolvedStations.filter(station => isWithinMarmaraNearbyArea(station.lat, station.lon) && !seedLinkSkipStations.has(station.id));
          for (const station of availableSubscriptions) {
            seedLinkAllowedStationIds.add(station.id);
            seedLinkThreeComponentResearch.allowedStations.add(station.id);
          }
          console.info(`[SeedLink Marmara metadata] coordinatesFound=${availableSubscriptions.length} stations=${availableSubscriptions.map(station => station.id).join(',')}`);
          if (!availableSubscriptions.length) {
            seedLinkState.lastError = 'SeedLink canlı istasyonları için FDSN koordinat metaverisi bulunamadı; koordinatsız istasyonlar kabul edilmedi.';
            try { ws.close(4002, 'no Marmara station coordinates'); } catch {}
            return;
          }
          seedLinkState.subscribedStations = availableSubscriptions.map(station => station.id);
          seedLinkState.stationCatalogCount = availableSubscriptions.length;
          seedLinkState.stationCatalogSample = availableSubscriptions.slice(0, 12).map(station => station.id);
          // Keep the Z component for the production STA/LTA path and collect matching N/E components separately for research-only phase-picking validation.
          const stationPlan = seedLinkHandshakePlan([], availableSubscriptions, ['Z', 'N', 'E']);
          pending = stationPlan.groups.flatMap(group => group.commands.map(command => ({ command, group: group.network })));
          sendNextHandshakeCommand();
        }).catch(error => {
          seedLinkState.lastError = 'SeedLink istasyon koordinatları alınamadı: ' + error.message;
          try { ws.close(4002, 'station metadata lookup failed'); } catch {}
        });
        return;
      }
      if (!acceptedGroups.size) {
        seedLinkState.lastError = 'SeedLink: Sakarya–Düzce–Bolu bölgesindeki hiçbir izinli KO istasyon aboneliği kabul edilmedi.';
        try { ws.close(4002, 'no Marmara station accepted'); } catch {}
        return;
      }
      // END el sıkışmanın son komutudur ve metinsel OK yanıtı yoktur.
      endSent = true;
      sendSeedLinkCommand('END');
      seedLinkState.acceptedStations = [...acceptedGroups];
      seedLinkState.acceptedNetworks = [...new Set([...acceptedGroups].map(id => id.split('.')[0]))];
      seedLinkState.handshakeAt = Date.now();
      seedLinkState.lastDataAt = null;
      seedLinkState.lastRawPacketAt = null;
      seedLinkState.handshakeReady = true;
      seedLinkState.connected = true;
      const handshakeCompletedAt = seedLinkState.handshakeAt;
      noDataTimer = setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN || !seedLinkState.handshakeReady) return;
        const latestRawPacketAt = seedLinkState.lastRawPacketAt;
        const referenceAt = latestRawPacketAt == null ? handshakeCompletedAt : latestRawPacketAt;
        if (Date.now() - referenceAt > 30000) {
          seedLinkState.lastError = `${endpoint.name}: el sıkışma tamamlandı ancak 30 saniyedir hedef istasyonlardan ham MiniSEED paketi gelmedi.`;
          try { ws.close(4004, 'No fresh waveform after handshake'); } catch {}
        }
      }, 5000);
      noDataTimer.unref?.();
    };
    ws.on('open', () => {
      seedLinkState.connecting = false;
      seedLinkState.transportConnected = true;
      seedLinkState.connected = false;
      seedLinkState.handshakeReady = false;
      seedLinkState.acceptedNetworks = [];
      seedLinkState.acceptedStations = [];
      seedLinkState.connectedAt = Date.now();
      sendSeedLinkCommand('HELLO');
      handshakeTimer = setTimeout(() => {
        if (!handshakeStarted && ws.readyState === WebSocket.OPEN) {
          seedLinkState.lastError = 'SeedLink WebSocket açıldı ancak 10 saniye içinde HELLO yanıtı gelmedi.';
          ws.close(4000, 'SeedLink HELLO timeout');
        }
      }, 10000);
      if (seedLinkFlushTimer) clearInterval(seedLinkFlushTimer);
      seedLinkFlushTimer = setInterval(flushSeedLinkBuffers, SEEDLINK_FLUSH_INTERVAL_MS);
    });
    ws.on('message', (data, isBinary) => {
      const rawMessage = Buffer.from(data);
      const messagePrefix = rawMessage.subarray(0, 80).toString('utf8');
      const isHelloText = isSeedLinkHelloFrame(rawMessage);
      const isShortOk = /^OK\r?\n?$/.test(rawMessage.toString('ascii').trim());
      const isErrorText = /^ERROR\b/.test(messagePrefix);
      if (!isBinary || isHelloText || isShortOk || isErrorText) {
        const line = rawMessage.toString('utf8').replace(/[^\x09\x0A\x0D\x20-\x7E]/g, '.').trim();
        if (line) {
          seedLinkState.protocolMessages.push({ at: Date.now(), line: line.slice(0, 240) });
          if (seedLinkState.protocolMessages.length > 30) seedLinkState.protocolMessages.shift();
        }
        if (!handshakeStarted && /^SeedLink\s+v/i.test(line)) {
          handshakeStarted = true;
          seedLinkState.hello = line.slice(0, 500);
          if (handshakeTimer) { clearTimeout(handshakeTimer); handshakeTimer = null; }
          // Send one command at a time and wait for its OK. Although asynchronous
          // handshaking is permitted by the spec, strict sequencing avoids
          // provider-specific command/frame ordering issues and identifies the
          // exact command rejected by the upstream server.
          sendNextHandshakeCommand();
        } else if (isShortOk && handshakeStarted && awaitingCommandReply) {
          awaitingCommandReply = false;
          if (commandTimer) { clearTimeout(commandTimer); commandTimer = null; }
          if (inFlight && inFlight.group && inFlight.command === 'DATA') acceptedGroups.add(inFlight.group);
          sendNextHandshakeCommand();
        } else if (/^ERROR\b/i.test(line)) {
          const failed = inFlight;
          awaitingCommandReply = false;
          if (commandTimer) { clearTimeout(commandTimer); commandTimer = null; }
          if (failed && isOptionalHorizontalSelectorCommand(failed.command)) {
            // N/E are research-only. Their absence must never cancel a station's production Z stream.
            seedLinkState.componentSelectorWarnings.push({ at: Date.now(), station: failed.group, command: failed.command, reply: line.slice(0, 160) });
            if (seedLinkState.componentSelectorWarnings.length > 40) seedLinkState.componentSelectorWarnings.shift();
            sendNextHandshakeCommand();
          } else if (failed && isStationScopedHandshakeCommand(failed.command, failed.group)) {
            // STATION, required Z SELECT or DATA failure skips only this station.
            skippedGroups.add(failed.group);
            seedLinkSkipStations.add(failed.group);
            seedLinkState.rejectedNetworks.push({ at: Date.now(), station: failed.group, command: failed.command, reply: line.slice(0, 160) });
            if (seedLinkState.rejectedNetworks.length > 20) seedLinkState.rejectedNetworks.shift();
            seedLinkState.lastError = `SeedLink ${failed.group} istasyonu reddedildi (${line.slice(0, 120)}); diğer Marmara istasyonları deneniyor.`;
            sendNextHandshakeCommand();
          } else {
            if (failed && failed.group) {
              seedLinkSkipStations.add(failed.group);
              seedLinkState.rejectedNetworks.push({ at: Date.now(), network: failed.group, command: failed.command, reply: line.slice(0, 160) });
            }
            seedLinkState.lastError = `SeedLink komut yanıtı: ${line}`;
            try { ws.close(4002, 'SeedLink command rejected'); } catch {}
          }
        }
        return;
      }
      seedLinkState.binaryFrames++;
      const raw = Buffer.from(data);
      seedLinkState.binaryFrameSamples.push({
        at: Date.now(),
        length: raw.length,
        headerHex: raw.subarray(0, Math.min(24, raw.length)).toString('hex'),
        headerAscii: raw.subarray(0, Math.min(240, raw.length)).toString('ascii').replace(/[^\x20-\x7e]/g, '.')
      });
      if (seedLinkState.binaryFrameSamples.length > 8) seedLinkState.binaryFrameSamples.shift();
      // INFO packets are intentionally not requested here. The station catalog
      // is obtained through FDSN StationXML/text endpoints; this socket is kept
      // exclusively for the real-time waveform stream.
      const packet = parseSeedLinkPacket(data);
      if (packet?.format === 'J') {
        seedLinkState.infoPackets++;
        const infoCommand = inFlight?.command || 'none';
        let infoCount = 0, infoError = null;
        if (infoCommand.startsWith('INFO STATIONS ')) {
          try {
            const info = JSON.parse(packet.payload.toString('utf8'));
            if (packet.subformat === 'I' && Array.isArray(info.station)) {
              for (const item of info.station) if (typeof item?.id === 'string') availableStationIds.add(normalizeSeedLinkStationId(item.id));
              infoCount = info.station.length;
            } else {
              infoError = info.error?.message || 'INFO yanıtında beklenen station listesi yok.';
              seedLinkState.lastError = 'SeedLink INFO STATIONS: ' + infoError;
            }
          } catch (error) {
            infoError = error.message;
            seedLinkState.lastError = 'SeedLink INFO STATIONS JSON çözümlenemedi: ' + error.message;
          }
          console.info(`[SeedLink INFO] command=${infoCommand} subformat=${packet.subformat} stationsInPacket=${infoCount} accumulated=${availableStationIds.size} error=${infoError || 'none'}`);
          awaitingCommandReply = false;
          if (commandTimer) { clearTimeout(commandTimer); commandTimer = null; }
          inFlight = null;
          sendNextHandshakeCommand();
        } else {
          console.warn(`[SeedLink INFO] unexpected packet; inFlight=${infoCommand} subformat=${packet.subformat}`);
        }
        return;
      }
      if (!packet) { seedLinkState.rejectedFrames++; return; }
      seedLinkState.packets++;
      const network = ['6G_2013', ...SEEDLINK_NETWORKS.filter(code => code !== '6G_2013')].find(code => packet.stationId.startsWith(`${code}_`));
      const station = network ? packet.stationId.slice(network.length + 1) : '';
      if (!network || !station) return;
      const stationKey = `${network}.${station}`;
      if (!seedLinkAllowedStationIds.has(stationKey)) return; // Dynamic network allowlist is enforced again on every incoming packet.
      if (packet.format !== '2' && packet.format !== '3') return;
      const rawReceivedAt = Date.now();
      seedLinkState.lastRawPacketAt = rawReceivedAt;
      seedLinkState.rawPackets += 1;
      const previousRawMetric = seedLinkRawStationMetrics.get(stationKey);
      seedLinkRawStationMetrics.delete(stationKey);
      seedLinkRawStationMetrics.set(stationKey, {
        lastRawPacketAt: rawReceivedAt,
        rawPacketCount: (previousRawMetric?.rawPacketCount || 0) + 1,
        lastSequence: packet.sequence,
        format: packet.format
      });
      while (seedLinkRawStationMetrics.size > REGIONAL_STATIONS.length) {
        seedLinkRawStationMetrics.delete(seedLinkRawStationMetrics.keys().next().value);
      }
      (async () => {
        try {
          const sp = await import('seisplotjs/nodeonly');
          const parser = packet.format === '3' ? sp.mseed3 : (sp.miniseed || sp);
          const ab = packet.payload.buffer.slice(packet.payload.byteOffset, packet.payload.byteOffset + packet.payload.byteLength);
          const records = packet.format === '3' ? parser.parseMSeed3Records(ab) : parser.parseDataRecords(ab);
          if (!records?.length) throw new Error('SeedLink frame içinde MiniSEED kaydı bulunamadı.');
          let offset = 0;
          for (const record of records) {
            const recordSize = packet.format === '3' ? record.getSize() : Number(record.header?.recordSize);
            if (!Number.isInteger(recordSize) || recordSize <= 0 || offset + recordSize > packet.payload.length) {
              throw new Error('MiniSEED kayıt sınırı geçersiz veya eksik.');
            }
            const recordOffset = offset;
            offset += recordSize;
            let network, station, location, channel;
            if (packet.format === '3') {
              const sourceId = record.getSourceId();
              network = sourceId.networkCode; station = sourceId.stationCode;
              location = sourceId.locationCode; channel = sourceId.formChannelCode();
            } else {
              const codes = record.codes().split('.');
              if (codes.length < 4) continue;
              [network, station, location, channel] = codes;
            }
            const component = channel.slice(-1);
            if (!KOERI_ALLOWED_NETWORKS.has(network) || !/^[A-Z0-9]{1,8}$/.test(station) || !/^[A-Z0-9]{3}$/.test(channel) || !['Z', 'N', 'E'].includes(component)) continue;
            const stationKey = `${network}.${station}`;
            const rawRecord = packet.payload.subarray(recordOffset, recordOffset + recordSize);
            seedLinkState.rawChannelCounts[channel] = (seedLinkState.rawChannelCounts[channel] || 0) + 1;
            if (component === 'Z') {
              const selection = seedLinkChannelSelector.choose(stationKey, {channel,location:location || '--',format:packet.format});
              if (!selection.accepted) continue;
              if (selection.switched && selection.previous) {
                for (const [oldKey, oldEntry] of seedLinkBuffers) {
                  if (oldEntry.network === network && oldEntry.station === station
                      && oldEntry.location === selection.previous.location
                      && oldEntry.channel.slice(0, 2) === selection.previous.channel.slice(0, 2)) {
                    seedLinkBuffers.delete(oldKey);
                  }
                }
                seedLinkPendingHorizontals.clear(stationKey);
                seedLinkThreeComponentResearch.resetStation(stationKey);
              }
              const vertical = seedLinkChannelSelector.get(stationKey);
              const pendingHorizontals = seedLinkPendingHorizontals.takeMatching(stationKey, vertical, rawReceivedAt);
              for (const pending of pendingHorizontals) {
                appendSeedLinkRecordBuffer({ ...pending, receivedAt: pending.receivedAt });
              }
            } else {
              const preferredVertical = seedLinkChannelSelector.get(stationKey);
              if (!preferredVertical) {
                seedLinkPendingHorizontals.push(stationKey, {
                  network, station, location: location || '--', channel, format: packet.format, rawRecord
                }, rawReceivedAt);
                continue;
              }
              if (channel.slice(0, 2) !== preferredVertical.channel.slice(0, 2)
                  || (location || '--') !== preferredVertical.location) continue;
            }
            appendSeedLinkRecordBuffer({
              network, station, location: location || '--', channel, format: packet.format, rawRecord,
              receivedAt: rawReceivedAt
            });
          }
        } catch (error) { seedLinkState.lastError = `miniSEED paketi çözümlenemedi: ${error.message}`; }
      })();
    });
    ws.on('close', (code, reason) => {
      if (handshakeTimer) { clearTimeout(handshakeTimer); handshakeTimer = null; }
      if (commandTimer) { clearTimeout(commandTimer); commandTimer = null; }
      if (noDataTimer) { clearInterval(noDataTimer); noDataTimer = null; }
      seedLinkState.connected = false; seedLinkState.transportConnected = false; seedLinkState.handshakeReady = false; seedLinkState.connecting = false;
      const reasonText = `SeedLink bağlantısı kapandı (${code}${reason?.length ? `: ${reason.toString()}` : ''}).`;
      if (SEEDLINK_ENDPOINTS.length > 1) rotateSeedLinkEndpoint(`${endpoint.name}: ${reasonText}`);
      else seedLinkState.lastError = reasonText;
      scheduleSeedLinkReconnect();
    });
    ws.on('error', error => {
      if (handshakeTimer) { clearTimeout(handshakeTimer); handshakeTimer = null; }
      if (commandTimer) { clearTimeout(commandTimer); commandTimer = null; }
      if (noDataTimer) { clearInterval(noDataTimer); noDataTimer = null; }
      seedLinkState.connected = false; seedLinkState.transportConnected = false; seedLinkState.handshakeReady = false; seedLinkState.connecting = false;
      seedLinkState.lastError = `${endpoint.name} bağlantı hatası: ${error.message}`;
      try { ws.close(); } catch {}
      scheduleSeedLinkReconnect();
    });
  } catch (error) {
    seedLinkState.connecting = false;
    if (SEEDLINK_ENDPOINTS.length > 1) rotateSeedLinkEndpoint(`${endpoint.name}: ${error.message}`);
    else seedLinkState.lastError = error.message;
    scheduleSeedLinkReconnect();
  }
}

function scheduleSeedLinkReconnect() {
  if (seedLinkReconnectTimer) return;
  seedLinkState.reconnects++;
  const retry = nextSeedLinkReconnect(seedLinkReconnectDelay);
  seedLinkReconnectDelay = retry.nextDelayMs;
  seedLinkReconnectTimer = setTimeout(() => { seedLinkReconnectTimer = null; startSeedLinkBackground(); }, retry.delayMs);
  if (seedLinkFlushTimer) { clearInterval(seedLinkFlushTimer); seedLinkFlushTimer = null; }
}

let seedLinkFlushBusy = false;
async function flushSeedLinkBuffers() {
  // One flush cycle at a time; station calibration runs concurrently with a small cap.
  if (seedLinkFlushBusy) return;
  seedLinkFlushBusy = true;
  try {
    const now = Date.now();
    if (now - seedLinkLastStatusLogAt > 30000) {
      const dataAge = seedLinkState.lastDataAt == null ? null : Math.round(now - seedLinkState.lastDataAt);
      console.log(`[SeedLink status] connected=${seedLinkState.connected} handshakeReady=${seedLinkState.handshakeReady} packets=${seedLinkState.packets} frames=${seedLinkState.binaryFrames} infoPackets=${seedLinkState.infoPackets} infoStations=${seedLinkState.infoStationCount} inventory=${seedLinkState.stationCatalogCount} subscribed=${seedLinkState.subscribedStations.length} accepted=${seedLinkState.acceptedStations.length} buffers=${seedLinkBuffers.size} selectedStations=${seedLinkChannelSelector.choices.size} calibratedPackets=${seedLinkState.calibratedPackets} lastDataAgeMs=${dataAge} lastError=${seedLinkState.lastError || 'none'}`);
      seedLinkLastStatusLogAt = now;
    }

    // Remove abandoned channel buffers so disconnected stations cannot accumulate memory.
    for (const [key, entry] of seedLinkBuffers) {
      if (now - entry.lastAt > 60000) seedLinkBuffers.delete(key);
    }

    // Each chunk is already one complete MiniSEED record. Process the first usable
    // record immediately instead of waiting for a second record (often another 5 s
    // at 100 Hz). Retained overlap and lastProcessedAt prevent duplicate samples.
    const eligible = [...seedLinkBuffers.entries()].filter(([, entry]) =>
      entry.chunks.length >= 1 && entry.lastAt > (entry.lastProcessedAt || 0)
    );
    let cursor = 0;
    const worker = async () => {
      while (cursor < eligible.length) {
        const [key, entry] = eligible[cursor++];
        if (seedLinkBuffers.get(key) !== entry) continue;
        const processingLastAt = entry.lastAt;
        const receivedAtForBatch = entry.lastReceivedAt || processingLastAt;
        try {
          const raw = Buffer.concat(entry.chunks);
          const q = {
            network: entry.network, station: entry.station, location: entry.location,
            channel: entry.channel, format: entry.format,
            start: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
            end: new Date(Date.now() + 30000).toISOString()
          };
          const out = await decodeAndCorrectKandilli(q, raw);
          const dt = 1000 / out.sampleRate;
          const first = entry.lastSentEnd == null
            ? Math.max(0, out.samples.length - Math.max(20, Math.floor(out.sampleRate * 5)))
            : Math.max(0, Math.ceil((entry.lastSentEnd - out.timestamp) / dt));
          const samples = out.samples.slice(first, first + Math.min(5000, Math.max(20, Math.floor(out.sampleRate * 5))));
          entry.lastProcessedAt = processingLastAt;
          if (samples.length < 20) continue;

          const timestamp = out.timestamp + first * dt;
          const sampleEndAt = timestamp + (samples.length - 1) * dt;
          const admissionNow = Date.now();
          const admissionAgeMs = admissionNow - sampleEndAt;
          const admission = assessStationData(out.station, admissionAgeMs);
          recordStationAdmission(out.station, admissionAgeMs, admission, 'seedlink');
          seedLinkState.channelDiagnostics[entry.channel] = {
            station: `${entry.network}.${entry.station}`,
            sampleEndAt,
            dataAgeMs: Math.round(admissionAgeMs),
            sampleCount: samples.length,
            sampleRate: out.sampleRate,
            admissionAccepted: admission.accepted,
            admissionReason: admission.reason,
            inMarmara: admission.inMarmara,
            lastRecordAt: receivedAtForBatch,
            researchAppendAccepted: null,
            researchAppendReason: null,
            error: null
          };
          if (!admission.accepted) {
            // Outer-region 5–10 s samples (e.g. Bolu) stay out of the 5 s operational station engine,
            // but calibrated vertical records may feed the experimental P-wave candidate path.
            // Candidate events still require five stations and are never public alerts. 10 s+ is rejected.
            const delayedResearchOnly = admission.reason === 'outside-marmara-not-fast-enough'
              && admissionAgeMs >= 0 && admissionAgeMs < 10000;
            if (delayedResearchOnly) {
              const researchAppend = seedLinkThreeComponentResearch.append({
                network: entry.network, station: entry.station, location: entry.location,
                channel: entry.channel, timestamp, sampleRate: out.sampleRate, unit: 'm/s2',
                calibrated: true, responseCorrected: true, samples
              }, admissionNow);
              seedLinkState.channelDiagnostics[entry.channel].researchAppendAccepted = researchAppend.accepted === true;
              seedLinkState.channelDiagnostics[entry.channel].researchAppendReason = researchAppend.reason || null;
              if (entry.channel.endsWith('Z')) {
                const delayedPWave = earlyWarningEngine.ingest({
                  type: 'waveform', station: out.station, component: 'Z', timestamp,
                  sampleRate: out.sampleRate, unit: 'm/s2', calibrated: true,
                  responseCorrected: true, samples
                }, admissionNow);
                if (delayedPWave.event) {
                  seedLinkState.earlyWarningCandidates += 1;
                  seedLinkState.lastEarlyWarningCandidate = delayedPWave.event;
                  broadcast('early_warning_candidate', delayedPWave.event);
                  const earlyWarningPayload = JSON.stringify(delayedPWave.event);
                  for (const client of stationWss.clients) {
                    if (client.readyState === WebSocket.OPEN) client.send(earlyWarningPayload);
                  }
                }
              }
            } else if (entry.channel.endsWith('Z')) {
              seedLinkChannelSelector.markFailure(`${entry.network}.${entry.station}`, entry.channel, entry.location, entry.format);
            }
            entry.lastProcessedAt = processingLastAt;
            entry.lastSentEnd = timestamp + samples.length * dt;
            entry.chunks = entry.chunks.slice(-2);
            entry.bytes = entry.chunks.reduce((n, b) => n + b.length, 0);
            entry.firstAt = Date.now();
            continue;
          }
          if (!entry.channel.endsWith('Z')) {
            // N/E components never enter the production stationEngine's single-channel STA/LTA state.
            // Accepted <=5 s data are operationally fresh; 5–10 s outer-region records remain research-only.
            if (admissionAgeMs >= 0 && admissionAgeMs < 10000) {
              const researchAppend = seedLinkThreeComponentResearch.append({
                network: entry.network, station: entry.station, location: entry.location,
                channel: entry.channel, timestamp, sampleRate: out.sampleRate, unit: 'm/s2',
                calibrated: true, responseCorrected: true, samples
              }, admissionNow);
              seedLinkState.channelDiagnostics[entry.channel].researchAppendAccepted = researchAppend.accepted === true;
              seedLinkState.channelDiagnostics[entry.channel].researchAppendReason = researchAppend.reason || null;
            }
            entry.lastProcessedAt = processingLastAt;
            entry.lastSentEnd = timestamp + samples.length * dt;
            entry.chunks = entry.chunks.slice(-2);
            entry.bytes = entry.chunks.reduce((n, b) => n + b.length, 0);
            entry.firstAt = Date.now();
            continue;
          }
          const frame = {
            type: 'waveform', station: out.station, timestamp, sampleRate: out.sampleRate,
            unit: 'm/s2', calibrated: true, responseCorrected: true, samples
          };
          const result = stationEngine.ingest(frame, admissionNow, { source: 'seedlink', maxAgeMs: 9999 });
          if (result.error) throw new Error(result.error);
          // Calibrated vertical data feed the P-wave candidate engine; delayed 5–10 s samples
          // are candidate-only and never bypass the public-warning safety gate.
          const pWaveResult = admissionAgeMs >= 0 && admissionAgeMs < 10000
            ? earlyWarningEngine.ingest({ ...frame, component: 'Z' }, admissionNow)
            : { event: null };
          if (pWaveResult.event) {
            seedLinkState.earlyWarningCandidates += 1;
            seedLinkState.lastEarlyWarningCandidate = pWaveResult.event;
            broadcast('early_warning_candidate', pWaveResult.event);
            const earlyWarningPayload = JSON.stringify(pWaveResult.event);
            for (const client of stationWss.clients) {
              if (client.readyState === WebSocket.OPEN) client.send(earlyWarningPayload);
            }
          }
          // A transport open or handshake is not proof of a healthy data path.
          // Reset reconnect backoff only after a fresh, calibrated live sample is accepted.
          if (result.delayed !== true) seedLinkReconnectDelay = DEFAULT_RECONNECT_DELAY_MS;
          // Z follows the same research buffer as N/E; only <=5 s samples are live-analysis eligible.
          if (admissionAgeMs >= 0 && admissionAgeMs < 10000) {
            seedLinkThreeComponentResearch.append({
              network: entry.network, station: entry.station, location: entry.location,
              channel: entry.channel, timestamp, sampleRate: out.sampleRate, unit: 'm/s2',
              calibrated: true, responseCorrected: true, samples
            }, admissionNow);
          }
          const packet = { ...frame, unit: 'g', source: 'seedlink', delayed: result.delayed === true, dataAgeMs: result.dataAgeMs ?? Math.max(0, Date.now() - result.packet.endTime), samples: result.packet.samplesG };
          const payload = JSON.stringify(packet);
          broadcast('station_waveform', packet); // EventSource fallback keeps the browser feed alive on mobile networks.
          for (const client of stationWss.clients) {
            if (client.readyState === WebSocket.OPEN) {
              if (client.bufferedAmount > 2 * 1024 * 1024) { client.close(1013, 'client too slow'); continue; }
              client.send(payload);
            }
          }
          if (result.candidate) {
            const event = JSON.stringify(result.candidate);
            for (const client of stationWss.clients) if (client.readyState === WebSocket.OPEN) client.send(event);
          }
          seedLinkChannelSelector.markSuccess(`${entry.network}.${entry.station}`, entry.channel, entry.location, entry.format);
          const receivedAt = receivedAtForBatch; // decode sürerken gelen sonraki paketlerin zamanı bu ölçüme karışmaz
          const processedAt = Date.now();
          seedLinkState.lastDataAt = sampleEndAt;
          seedLinkState.lastLatencyMs = processedAt - sampleEndAt;
          const acceptedStationId = `${entry.network}.${entry.station}`;
          if (!seedLinkState.stations.includes(acceptedStationId)) seedLinkState.stations.push(acceptedStationId);
          if (seedLinkState.stations.length > 100) seedLinkState.stations.shift();
          const measurement = seedLinkMetrics.record({
            station: `${entry.network}.${entry.station}`,
            sampleStartAt: timestamp, sampleEndAt, receivedAt, processedAt,
            sampleCount: samples.length, sampleRate: out.sampleRate
          });
          seedLinkState.calibratedPackets++;
          if (measurement && (processedAt - seedLinkLastSuccessLogAt > 60000)) {
            const dataAgeMs = processedAt - sampleEndAt;
            console.log(`[SeedLink calibrated] ${out.station.code} ${out.sampleRate}Hz ${samples.length} samples; sampleEndAt=${new Date(sampleEndAt).toISOString()} dataAgeMs=${Math.round(dataAgeMs)} upstreamLatencyMs=${Math.round(measurement.upstreamLatencyMs)} processingMs=${Math.round(measurement.processingMs)} wsClients=${stationWss.clients.size}; calibratedPackets=${seedLinkState.calibratedPackets}`);
            seedLinkLastSuccessLogAt = processedAt;
          }
          entry.lastSentEnd = timestamp + samples.length * dt;
          seedLinkState.lastError = null;
          // Retain a small overlap; only newly arrived records are processed next time.
          entry.chunks = entry.chunks.slice(-2);
          entry.bytes = entry.chunks.reduce((n, b) => n + b.length, 0);
          entry.firstAt = Date.now();
        } catch (error) {
          entry.lastProcessedAt = processingLastAt;
          if (isStaleWaveformError(error)) {
            seedLinkState.stalePacketsDropped++;
            entry.chunks = [];
            entry.bytes = 0;
            entry.firstAt = Date.now();
            continue;
          }
          seedLinkChannelSelector.markFailure(`${entry.network}.${entry.station}`, entry.channel, entry.location, entry.format);
          seedLinkState.channelDiagnostics[entry.channel] = {
            ...(seedLinkState.channelDiagnostics[entry.channel] || {}),
            station: `${entry.network}.${entry.station}`,
            error: error.message
          };
          seedLinkState.lastError = `${key}: ${error.message}`;
          if (Date.now() - seedLinkLastErrorLogAt > 30000) {
            console.error(`[SeedLink calibration] ${key}:`, error && error.stack ? error.stack : error);
            seedLinkLastErrorLogAt = Date.now();
          }
          // Bound memory while preserving recent records for the next newly-arrived packet.
          if (entry.chunks.length > 20) {
            entry.chunks = entry.chunks.slice(-10);
            entry.bytes = entry.chunks.reduce((n, b) => n + b.length, 0);
          }
        }
      }
    };
    const workerCount = Math.min(8, eligible.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  } finally {
    seedLinkFlushBusy = false;
  }
}
server.keepAliveTimeout = 65000; // Render/nginx tipi proxy'lerin 60 sn boşta zaman aşımının üstünde
server.headersTimeout = 66000;
server.on('error', error => { console.error('[HTTP] sunucu hatası:', error.message); if (error.code === 'EADDRINUSE') process.exit(1); });
process.on('unhandledRejection', reason => console.error('[unhandledRejection]', reason && reason.stack ? reason.stack : reason));
process.on('uncaughtException', error => console.error('[uncaughtException]', error && error.stack ? error.stack : error));
server.listen(PORT, () => console.log(`MARMARA PULSE: http://localhost:${PORT} · station WS /ws/stations`));
try { getStatic('index.html'); getStatic('sw.js'); } catch (error) { console.warn('[static] ön yükleme yapılamadı:', error.message); }
if (process.env.MARMARA_TEST_MODE !== '1') {
  pollAFAD(); pollKandilli(); pollEMSC();
  startEmscRealtime();
  // Keep the Marmara SeedLink intake alive independently of browser tabs.
  startSeedLinkBackground();
  setInterval(pollAFAD, AFAD_POLL_MS);
  setInterval(pollKandilli, KANDILLI_POLL_MS);
  setInterval(pollEMSC, EMSC_POLL_MS);
  // Adlandırılmış kalp atışı: istemci EventSource yarı-açık bağlantıyı (mobil/proxy) tespit edebilsin.
  setInterval(() => broadcast('hb', { t: Date.now() }), 15000);
}
function shutdown() {
  for (const c of clients) { try { c.end(); } catch {} }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
