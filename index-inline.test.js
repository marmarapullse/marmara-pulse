'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('main browser application inline JavaScript parses without syntax errors', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .map(match => match[1]).filter(source => source.trim());
  assert.ok(scripts.length, 'index.html must contain its application script');
  for (let i = 0; i < scripts.length; i++) {
    const result = spawnSync(process.execPath, ['--check', '--input-type=commonjs'], {
      input: scripts[i], encoding: 'utf8'
    });
    assert.equal(result.status, 0, `inline script ${i + 1} has a syntax error:\n${result.stderr || result.stdout}`);
  }
});


test('verified Marmara reference station inventory is present and clearly marked non-live', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  for (const code of ['ADVT','YLV','YLVH','YKBL','BOZB','BUAD','KRTK','SIVR','TESV','TUZL','SIVA','3429','5906','3428','3415','5917','IZN']) {
    assert.match(html, new RegExp(`code:'${code}'`), `missing station ${code}`);
  }
  assert.match(html, /Bunlar canlı akış kaydı değildir/);
  assert.match(html, /recordType:'reference'/);
});


test('first launch does not place a full-screen welcome layer over the app controls', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /if\s*\(!store\.get\('mp_onboarded'\)\s*&&\s*!session\)\s*showWelcome\(\)/);
  assert.match(html, /<main class="wrap" id="main">/);
  assert.doesNotMatch(html, /showWelcome\(\);\s*$/m);
});

test('service worker cache key is versioned and CSS query strings share an offline cache entry', () => {
  const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
  assert.match(sw, /const CACHE='marmara-pulse-shell-v\d+'/);
  for (const asset of ['/interface.css','/pulse-redesign.css','/pulse-alert-ux.css','/pulse-alert-ux.js','/pulse-alert-detail.css','/pulse-alert-detail.js']) {
    assert.ok(sw.includes(asset), 'offline shell must include ' + asset);
  }
  assert.match(sw, /url\.pathname===\s*'\/interface\.css'/);
  assert.match(sw, /new Request\(url\.pathname\)/);
  assert.match(sw, /cache\.put\(cacheKey,response\.clone\(\)\)/);
  assert.match(sw, /cache\.match\(cacheKey\)/);
});



test('experimental phone-sensor clusters never trigger the audible/system quake notification path', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const sensorStart = html.indexOf("$('b-sens').onclick = async () =>");
  const sensorEnd = html.indexOf("$('b-sim').onclick", sensorStart);
  const sensor = html.slice(sensorStart, sensorEnd);
  assert.ok(sensorStart >= 0 && sensorEnd > sensorStart, 'experimental sensor control must be isolated');
  assert.match(sensor, /window\.addEventListener\('devicemotion', onMotion\)/);
  assert.doesNotMatch(sensor, /notify\(|handleVerifiedPublicWarning|showNotification|new Notification/,
    'sensor activation may not call any public alert or system notification path');
  const motionStart = html.indexOf('function onMotion(e)');
  const motionEnd = html.indexOf('async function stopSens', motionStart);
  const motion = html.slice(motionStart, motionEnd);
  assert.ok(motionStart >= 0 && motionEnd > motionStart, 'sensor sample handler must exist');
  assert.match(motion, /sendTrigger\(\)/);
  assert.match(motion, /bu resmî deprem uyarısı değildir/i);
  assert.doesNotMatch(motion, /notify\(|handleVerifiedPublicWarning|showNotification|new Notification/);
  const notifyStart = html.indexOf('function notify(title, body)');
  const notifyEnd = html.indexOf('\n}', notifyStart);
  const notify = html.slice(notifyStart, notifyEnd);
  assert.match(notify, /silent:\s*true/);
  assert.match(notify, /renotify:\s*false/);
});

test('live earthquake list is Marmara-scoped by default and mobile tabs remain touch-scrollable', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'interface.css'), 'utf8');
  assert.ok(html.includes("let quakes = [], scope = 'mar'"));
  assert.ok(html.includes('<button id="t-mar" class="on" type="button">Marmara</button>'));
  assert.ok(html.includes('<button id="t-all" type="button">Tümü</button>'));
  const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(server, /start: turkeyDayStartUtc\(now.getTime\(\)\)/);
  assert.match(server, /const REGION = MARMARA_STATION_SEARCH_BOUNDS/);
  assert.ok(css.includes('overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain'));
  assert.ok(css.includes('touch-action:pan-x'));
  assert.ok(css.includes('#tabbar button{flex:0 0 72px'));
});


test('reconnecting catalog snapshots never replay animations or notifications', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const start = html.indexOf("es.addEventListener('snapshot'");
  const end = html.indexOf("es.addEventListener('verified-quake'", start);
  const snapshot = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(snapshot, /notifiedQuakeIds\.add\(q\.id\)/);
  assert.doesNotMatch(snapshot, /handleNewQuake|ripple\(|focusLiveQuake|notify\(/);
  const updateStart = html.indexOf("es.addEventListener('update'");
  const updateEnd = html.indexOf("es.addEventListener('status'", updateStart);
  const update = html.slice(updateStart, updateEnd);
  assert.doesNotMatch(update, /handleNewQuake|checkNear\(/);
});

test('stale quake events cannot start live animations or alerts and station module is not auto-started', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const handlerStart = html.indexOf('function handleNewQuake(q)');
  const handlerEnd = html.indexOf('function scheduleStreamReconnect', handlerStart);
  const handler = html.slice(handlerStart, handlerEnd);
  assert.match(handler, /eventAge > 10\*60\*1000/);
  const initStart = html.indexOf('function init()');
  const initEnd = html.indexOf('/* ---------- Başlat ---------- */', initStart);
  const init = html.slice(initStart, initEnd);
  assert.doesNotMatch(init, /initStationModule\(\)|connectStationStream\(/,
    'station stream must not start as a side effect of generic page startup');
  assert.match(html, /function initStationModule\(\)/);
});

test('verified public warning notifications are deduplicated and allow system sound', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /const handledVerifiedWarningIds = new Set\(\)/);
  const start = html.indexOf('async function handleVerifiedPublicWarning(msg)');
  const end = html.indexOf('let bannerTimer', start);
  const handler = html.slice(start, end);
  assert.match(handler, /handledVerifiedWarningIds\.has\(warningId\)/);
  assert.match(handler, /silent:false,renotify:true/);
  assert.match(handler, /requireInteraction:true/);
  assert.match(html, /assets\/marmara-pulse-alarm\.mp3/);
  assert.match(html, /AudioContext/);
});

test('historical feature renderers use real catalog/history records and label limitations', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'interface.css'), 'utf8');
  assert.match(html, /function renderFeatureFilters\(\)/);
  assert.match(html, /function renderFeatureHistory\(\)/);
  assert.match(html, /const source=\[\.\.\.new Map\(\[\.\.\.hist,\.\.\.quakes\]/);
  assert.match(html, /tam tarihsel envanter değildir/);
  assert.match(css, /\.feature-list-grid/);
});

test('feature filters use current catalog records without claiming unavailable AI or store integrations', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /function renderFeatureFilters\(\)/);
  assert.match(html, /const source=\[\.\.\.new Map/);
  assert.doesNotMatch(html, /Otomatik AI yorumlayıcı aktif|App Store.*yayında|Google Play.*yayında/i);
  assert.match(html, /mapLayers\.fault=true/);
});

test('historical date filters include USGS history records and feature controls use app toast feedback', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /featureDatePreset/);
  assert.match(html, /const source=\[\.\.\.new Map\(\[\.\.\.hist,\.\.\.quakes\]/);
  assert.match(html, /toast\('Şematik fay katmanı açıldı'\)/);
  assert.match(html, /renderFeatureHistory\(\)/);
});

test('live home map has a non-interactive ambient radar animation independent of earthquake events', () => {
 const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
 const css=fs.readFileSync(path.join(__dirname,'interface.css'),'utf8');
 assert.match(html, /class="map-radar-overlay"/);
 assert.match(css, /@keyframes mapRadarSweep/);
 assert.match(css, /pointer-events:none/);
 assert.match(css, /prefers-reduced-motion:reduce/);
 assert.match(css, /mapRadarPing/);
});


test('live quake map reuses markers and batches incoming catalog renders', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const start = html.indexOf('function render(newId)');
  const end = html.indexOf("$('list').onclick", start);
  const render = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(!render.includes('layer.clearLayers()'));
  assert.ok(render.includes('updateQuakeMarker'));
  assert.ok(html.includes('function scheduleQuakeRender('));
  assert.ok(html.includes('scheduleQuakeRender(q.id); handleNewQuake(q)'));
});

test('station map refresh updates existing markers without clearing and rebuilding the layer', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const start = html.indexOf('function paintStationMap()');
  const end = html.indexOf('function renderStationList()', start);
  const painter = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(!painter.includes('stationLayer.clearLayers()'));
  assert.ok(painter.includes('stationMapMarkers.get'));
  assert.ok(html.includes('function scheduleStationUiRefresh('));
  assert.ok(html.includes('}},5000);'));
});


test('verified warning presentation is a separate syntax-valid asset and is called only from the verified warning handler', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(__dirname, 'pulse-alert-ux.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'pulse-alert-ux.css'), 'utf8');
  const result = spawnSync(process.execPath, ['--check', '--input-type=commonjs'], { input: script, encoding: 'utf8' });
  assert.equal(result.status, 0, `verified alert asset has a syntax error:\n${result.stderr || result.stdout}`);
  assert.match(html, /window\.MarmaraPulseVerifiedAlert\(msg\)/);
  assert.match(html, /msg\.publicWarningAuthorized===true/);
  assert.match(css, /\.mp-verified-screen/);
  assert.match(script, /alertdialog/);
  assert.match(script, /Tetik adayları, katalog kayıtları veya testler bu alarmı başlatmaz/);
});


test('alert UI test mode is manually accessible and cannot impersonate a real warning', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(__dirname, 'pulse-alert-ux.js'), 'utf8');
  assert.match(html, /id="mp-alert-test"/);
  assert.match(script, /window\.MarmaraPulseTestAlert=function\(\)/);
  assert.match(script, /TEST MODU · SİMÜLASYON/);
  assert.match(script, /Gerçek veri kullanılmadı/);
  assert.match(script, /Siren \/ titreşim/);
  assert.match(script, /Kamu bildirimi/);
  assert.doesNotMatch(script.slice(script.indexOf('window.MarmaraPulseTestAlert='), script.indexOf('const bindTestButton')), /MarmaraPulseVerifiedAlert|playVerifiedSiren|Notification/);
});


test('service worker opens the app from a lock-screen notification tap', () => {
  const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
  assert.match(sw, /marmara-pulse-shell-v\d+/);
  assert.match(sw, /addEventListener\('notificationclick'/);
  assert.match(sw, /clients\.matchAll/);
  assert.match(sw, /clients\.openWindow/);
});


test('detailed alert assets are served by the server and the test button uses the detailed module', () => {
  const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(__dirname, 'pulse-alert-detail.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'pulse-alert-detail.css'), 'utf8');
  assert.ok(server.includes("pulse-alert-detail.js"));
  assert.ok(server.includes("pulse-alert-detail.css"));
  assert.ok(html.includes("/pulse-alert-detail.js?v=2"));
  assert.ok(html.includes("/pulse-alert-detail.css?v=2"));
  assert.ok(script.includes("window.MarmaraPulseTestAlert=async function()"));
  assert.ok(script.includes("addEventListener('click'"));
  assert.ok(css.includes("mp-test-screen"));
  const result = spawnSync(process.execPath, ['--check'], { input: script, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});


test('live station panel reports measured sub-five-second stations without changing archive polling', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(html, /5 sn altı:/);
  assert.match(html, /refreshStationBridgeHealth\(\);\},3000\)/);
  assert.match(server, /const SEEDLINK_FLUSH_INTERVAL_MS = .*\|\| 50/);
  assert.match(server, /const ARCHIVE_POLL_MS=10000/);
});


test('station list and map expose only stations meeting Marmara and strict latency admission', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const start = html.indexOf('function getAcceptedStationRecords');
  const end = html.indexOf('function fitStationMap', start);
  const admission = html.slice(start, end);
  assert.match(admission, /age>=10000/);
  assert.match(admission, /return inMarmara\|\|age<=5000/);
  assert.match(html, /const acceptedRecords=getAcceptedStationRecords\(now\)/);
  assert.match(server, /assessStationData\(out\.station, admissionAgeMs\)/);
  assert.match(server, /maxAgeMs: 9999/);
  assert.match(html, /GECİKMELİ · GÖRÜNTÜLEME/);
});


test('Marmara scope and nearby-city scope use separate geographic windows', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /const MARMARA = \{ s: 39\.9, n: 41\.6, w: 26\.0, e: 30\.7 \}/);
  assert.match(html, /const MARMARA_AREA = \{ s: 39\.0, n: 42\.2, w: 25\.5, e: 32\.5 \}/);
  assert.match(html, /const b=s==='mar'\?MARMARA:MARMARA_AREA/);
  assert.match(html, /Marmara/);
});
