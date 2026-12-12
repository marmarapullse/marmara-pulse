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
  assert.match(html, /İlk açılışta tam ekran karşılama penceresi gösterilmez/);
});

test('service worker cache key is versioned and CSS query strings share an offline cache entry', () => {
  const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
  assert.match(sw, /marmara-pulse-shell-v12/);
  assert.match(sw, /pulse-alert-ux\.css/);
  assert.match(sw, /pulse-alert-ux\.js/);
  assert.match(sw, /url\.pathname==='\/interface\.css'\?new Request\('\/interface\.css'\):request/);
  assert.match(sw, /cache\.put\(cacheKey,response\.clone\(\)\)/);
  assert.match(sw, /cache\.match\(cacheKey\)/);
});



test('experimental phone-sensor clusters never trigger the audible/system quake notification path', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const warnStart = html.indexOf("es.addEventListener('warn'");
  const warnEnd = html.indexOf('es.onerror', warnStart);
  const warnHandler = html.slice(warnStart, warnEnd);
  assert.ok(warnStart >= 0 && warnEnd > warnStart, 'experimental warning handler must exist');
  assert.doesNotMatch(warnHandler, /notify\(/, 'experimental sensor cluster must not call the audible notification function');
  assert.match(warnHandler, /toast\(/, 'experimental cluster should remain visible in-app');
  const notifyStart = html.indexOf('function notify(title, body)');
  const notifyEnd = html.indexOf('\n}', notifyStart);
  const notify = html.slice(notifyStart, notifyEnd);
  assert.ok(notifyStart >= 0 && notifyEnd > notifyStart, 'nearby notification handler must exist');
  assert.ok(notify.includes('silent: true'), 'ordinary catalog alerts remain quiet by default');
  assert.ok(notify.includes('renotify: false'), 'ordinary repeated notifications must not re-alert');
  assert.match(html, /Sesli kilit ekranı testi/);
  assert.match(html, /playVerifiedSiren\(true\)/);
  assert.match(html, /silent: false, requireInteraction: true/);
  assert.match(html, /Bildirim izni verilmedi/);
  const quakeStart = html.indexOf('function handleNewQuake(q)');
  const quakeEnd = html.indexOf('function scheduleStreamReconnect', quakeStart);
  const newQuake = html.slice(quakeStart, quakeEnd);
  assert.ok(newQuake.includes('nearAlerted'));
  assert.ok(newQuake.includes('if (!nearAlerted) beep()'), 'one event must not beep twice');
});

test('live earthquake list is Marmara-scoped and mobile tabs remain touch-scrollable', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'interface.css'), 'utf8');
  assert.ok(html.includes("let quakes = [], scope = 'all'"));
  assert.ok(html.includes('<button id="t-all" class="on">Marmara çevresi</button>'));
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
  const end = html.indexOf("es.addEventListener('station_waveform'", start);
  const snapshot = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(snapshot, /notifiedQuakeIds\.add\(q\.id\)/);
  assert.doesNotMatch(snapshot, /handleNewQuake|ripple\(|focusLiveQuake|notify\(/);
  const updateStart = html.indexOf("es.addEventListener('update'");
  const updateEnd = html.indexOf("es.addEventListener('status'", updateStart);
  const update = html.slice(updateStart, updateEnd);
  assert.doesNotMatch(update, /handleNewQuake|checkNear\(/);
});

test('stale quake events cannot start live animations or alerts and station stream starts only on its tab', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const handlerStart = html.indexOf('function handleNewQuake(q)');
  const handlerEnd = html.indexOf('function scheduleStreamReconnect', handlerStart);
  const handler = html.slice(handlerStart, handlerEnd);
  assert.match(handler, /eventAge > 10\*60\*1000/);
  const initStart = html.indexOf('function init()');
  const initEnd = html.indexOf('/* ---------- Başlat ---------- */', initStart);
  const init = html.slice(initStart, initEnd);
  assert.doesNotMatch(init, /initStationModule\(\)/);
  assert.match(html, /if \(tab === 'istasyon'\) \{ initStationModule\(\)/);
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
  assert.match(html, /Özgün Japon EEW tarzından esinlenen sentetik desen/);
});

test('feature center is reachable from desktop and mobile navigation and has honest source boundaries', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'interface.css'), 'utf8');
  assert.match(html, /id="v-kesfet"/);
  assert.match(html, /const TABS = \['canli',[^;]*'kesfet'/);
  assert.match(html, /data-go="kesfet"/);
  assert.match(html, /featureApplyFilters/);
  assert.match(html, /USGS kalitesinde,[^<]*ShakeMap[^<]*şu an bu uygulamaya bağlı değil/);
  assert.match(html, /1999'dan itibaren/);
  assert.match(css, /\.feature-list-grid/);
});

test('feature filters use current catalog records and never present AI or store publication as active', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /function renderFeatureFilters\(\)/);
  assert.match(html, /const source=\[\.\.\.new Map/);
  assert.match(html, /Henüz App Store veya Google Play mağaza yayını iddia edilmemektedir/);
  assert.match(html, /Otomatik AI yorumlayıcı henüz bağlı değil/);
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


test('service worker opens the app from an audible lock-screen test notification', () => {
  const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
  assert.match(sw, /marmara-pulse-shell-v12/);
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
  assert.ok(script.includes("window.MarmaraPulseTestAlert=()=>render"));
  assert.ok(script.includes("addEventListener('click'"));
  assert.ok(css.includes("mp-test-screen"));
  const result = spawnSync(process.execPath, ['--check'], { input: script, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});


test('live station panel reports measured sub-five-second stations without changing archive polling', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(html, /5 sn altı istasyon:/);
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
  assert.match(html, /5–10 saniye arası yalnızca Marmara içindeki istasyonlarda ikincil görüntülemedir/);
});


test('Marmara scope and nearby-city scope use separate geographic windows', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /const MARMARA_AREA = \{ s: 39\.0, n: 42\.2, w: 25\.5, e: 32\.5 \}/);
  assert.match(html, /const b=s==='mar'\?MARMARA:MARMARA_AREA/);
  assert.match(html, /Marmara çevresi/);
});
