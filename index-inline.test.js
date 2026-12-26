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
  const initStart = html.indexOf('function init()');
  const initEnd = html.indexOf('try { init(); }', initStart);
  assert.ok(initStart >= 0 && initEnd > initStart);
  const init = html.slice(initStart, initEnd);
  assert.doesNotMatch(init, /showWelcome\(\)/);
  assert.doesNotMatch(html, /if\s*\(!store\.get\('mp_onboarded'\)\s*&&\s*!session\)\s*showWelcome\(\)/);
});

test('service worker cache key is versioned and CSS query strings share an offline cache entry', () => {
  const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
  assert.match(sw, /marmara-pulse-shell-v25/);
  assert.match(sw, /ui-performance\.css/);
  assert.match(sw, /pulse-alert-ux\.css/);
  assert.match(sw, /pulse-alert-ux\.js/);
  assert.match(sw, /new Request\(url\.origin\+cachePath\)/);
  assert.match(sw, /cache\.put\(cacheKey,response\.clone\(\)\)/);
  assert.match(sw, /cache\.match\(cacheKey\)/);
});

test('experimental phone-sensor clusters never trigger the audible/system quake notification path', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(server, /broadcast\('warn', \{ devices: devices\.size, lat: t\.lat, lon: t\.lon, experimental: true \}\)/);
  assert.doesNotMatch(html, /addEventListener\(['"]warn['"]/);
  const candidateStart = html.indexOf("if(msg.type==='station_candidate')");
  const warningStart = html.indexOf("if(msg.type==='warning')", candidateStart);
  assert.ok(candidateStart >= 0 && warningStart > candidateStart);
  const candidate = html.slice(candidateStart, warningStart);
  assert.doesNotMatch(candidate, /handleVerifiedPublicWarning|notify\(|beep\(/);
  const notifyStart = html.indexOf('function notify(title, body)');
  const notifyEnd = html.indexOf('\n}', notifyStart);
  const notify = html.slice(notifyStart, notifyEnd);
  assert.ok(notify.includes('silent: true'));
  assert.ok(notify.includes('renotify: false'));
  assert.match(html, /id="alertSirenTest"/);
  assert.match(html, /playVerifiedSiren\(true\)/);
  const quakeStart = html.indexOf('function handleNewQuake(q)');
  const quakeEnd = html.indexOf('function scheduleStreamReconnect', quakeStart);
  assert.match(html.slice(quakeStart, quakeEnd), /if \(!nearAlerted\) beep\(\)/);
});

test('live earthquake list defaults to Marmara and mobile tabs remain touch-scrollable', () => {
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
  assert.doesNotMatch(html.slice(updateStart, updateEnd), /handleNewQuake|checkNear\(/);
});

test('stale quake events cannot start live animations or alerts and navigation exposes all restored workspaces', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const handlerStart = html.indexOf('function handleNewQuake(q)');
  const handlerEnd = html.indexOf('function scheduleStreamReconnect', handlerStart);
  assert.match(html.slice(handlerStart, handlerEnd), /eventAge > 10\*60\*1000/);
  assert.match(html, /const TABS = \['canli', 'istasyon', 'uyari', 'zemin', 'profil'\]/);
  for (const tab of ['canli', 'istasyon', 'uyari', 'zemin', 'profil']) {
    assert.ok(html.includes('id="v-' + tab + '"'));
  }
  assert.match(html, /data-go="istasyon"/);
  assert.match(html, /id="v-istasyon"/);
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
  assert.match(html, /async function playVerifiedSiren\(testOnly=false\)/);
  assert.match(html, /createOscillator\(\)/);
});

test('current navigation exposes all five implemented workspaces', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /const TABS = \['canli', 'istasyon', 'uyari', 'zemin', 'profil'\]/);
  for (const tab of ['canli', 'istasyon', 'uyari', 'zemin', 'profil']) {
    assert.ok(html.includes('data-go="' + tab + '"'));
    assert.ok(html.includes('id="v-' + tab + '"'));
  }
  assert.doesNotMatch(html, /data-go="kesfet"|id="v-kesfet"/);
});

test('Iznik geomagnetic reference is preserved as research metadata, not live seismic data', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /network:'MAG',code:'IZN'[^}]*displayName:'İznik Manyetik Gözlemevi'[^}]*stationKind:'geomagnetic',recordType:'reference'/);
  assert.match(html, /Bunlar canlı akış kaydı değildir/);
  assert.match(html, /recordType:'reference'/);
  assert.doesNotMatch(html, /data-go="kesfet"|id="v-kesfet"/);
});

test('historical date filters include USGS history records and feature controls use app toast feedback', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /featureDatePreset/);
  assert.match(html, /const source=\[\.\.\.new Map\(\[\.\.\.hist,\.\.\.quakes\]/);
  assert.match(html, /toast\('Şematik fay katmanı açıldı'\)/);
  assert.match(html, /renderFeatureHistory\(\)/);
});

test('live map avoids a permanently animated radar overlay and respects reduced motion', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'interface.css'), 'utf8');
  assert.doesNotMatch(html, /class="map-radar-overlay"/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.match(html, /function ripple\(q\)/);
  assert.match(html, /requestAnimationFrame\(step\)/);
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
  assert.match(sw, /marmara-pulse-shell-v25/);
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
  assert.ok(script.includes("window.MarmaraPulseTestAlert=async function"));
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
  assert.match(server, /assessArchiveStationData\(out\.station,ageMs\)/);
  assert.match(server, /assessArchiveStationData\(decoded\.station, ageMs\)/);
  assert.match(server, /maxAgeMs:ARCHIVE_MAX_AGE_MS/);
  assert.match(server, /startBackgroundArchiveFeeds\(\)/);
  assert.match(html, /ARCHIVE_DISPLAY_MAX_AGE_MS/);
  assert.match(html, /5–10 sn/);
  assert.match(html, /10 saniye ve üzeri veri gösterilmez/);
});


test('Marmara scope and nearby-city scope use separate geographic windows', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /const MARMARA_AREA = \{ s: 39\.0, n: 42\.2, w: 25\.5, e: 32\.5 \}/);
  assert.match(html, /const b=s==='mar'\?MARMARA:MARMARA_AREA/);
  assert.ok(html.includes('<button id="t-mar" class="on" type="button">Marmara</button>'));
});


test('mobile navigation is bound before the main app bundle and survives module startup failures', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const bootstrap = html.indexOf('Fast navigation bootstrap');
  const appBundle = html.indexOf('/* ---------- Yönlendirme ---------- */');
  assert.ok(bootstrap >= 0 && appBundle > bootstrap);
  assert.match(html.slice(bootstrap, appBundle), /document\.getElementById\(id\)/);
  assert.match(html.slice(bootstrap, appBundle), /event\.stopPropagation\(\)/);
  assert.match(html.slice(bootstrap, appBundle), /fallbackNavigate\(button\.dataset\.go\)/);
});

test('maps, history and every workspace are warmed after the first screen is shown', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const start = html.indexOf('function init()');
  const end = html.indexOf('try { init(); }', start);
  const init = html.slice(start, end);
  assert.doesNotMatch(init, /run\('map'|run\('history'|run\('soil-render'|run\('soil-bindings'/);
  assert.match(init, /const warmTasks = \[/);
  for (const task of ['live-map','station-workspace','soil-workspace','sequence','history']) {
    assert.ok(init.includes("['" + task + "',"), 'missing idle warmup for ' + task);
  }
  assert.match(init, /requestIdleCallback\(deadline/);
  assert.match(init, /appBooting = false/);
  assert.match(html, /function ensureZemin\(\)/);
  assert.match(html, /if \(tab === 'zemin'\) ensureZemin\(\)/);
});
test('mobile navigation stays tappable above the modal scrim and uses reduced repaint effects', () => {
  const css = fs.readFileSync(path.join(__dirname, 'ui-performance.css'), 'utf8');
  assert.match(css, /#tabbar\s*\{[^}]*z-index:1110/s);
  assert.match(css, /#tabbar button\s*\{[^}]*touch-action:manipulation/s);
  assert.match(css, /\.view\{animation:none!important\}/);
});
