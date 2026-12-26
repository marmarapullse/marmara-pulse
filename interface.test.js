const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync(new URL('./index.html', `file://${__filename}`), 'utf8');
const css = fs.readFileSync(new URL('./interface.css', `file://${__filename}`), 'utf8');

test('station workspace exposes the Sakarya-Duzce-Bolu regional observatory without old disabled UI', () => {
  assert.match(html, /id="regionalObservatory"/);
  assert.match(html, /id="regionalStationMap"/);
  assert.match(html, /id="regionalWaveform"/);
  assert.match(html, /Sakarya · Düzce · Bolu/);
  const regionalJs = fs.readFileSync(new URL('./regional-observatory.js', `file://${__filename}`), 'utf8');
  assert.match(regionalJs, /regional-stations/);
  assert.doesNotMatch(html, /KULLANICI HİZMETİ KAPALI/);
  assert.doesNotMatch(html, /id="commandLiveCount"/);
  assert.doesNotMatch(html, /id="stLiveCount"/);
  const js = fs.readFileSync(new URL('./regional-observatory.js', `file://${__filename}`), 'utf8');
  assert.match(js, /message\.source !== 'seedlink'/);
  assert.match(js, /message\.calibrated !== true/);
  assert.match(js, /message\.responseCorrected !== true/);
  assert.ok(js.includes('const rawAge = station.rawDataAgeMs'));
  const regionalCss = fs.readFileSync(new URL('./regional-observatory.css', `file://${__filename}`), 'utf8');
  assert.match(regionalCss, /regional-station-list/);
  assert.ok(regionalCss.includes('@media(max-width:760px)'));
});

test('sound and vibration are opt-in and have manual test controls', () => {
  assert.match(html, /soundEnabled:false,vibrationEnabled:false/);
  assert.match(html, /id="mpCatalogSound" type="checkbox"/);
  assert.match(html, /id="mpAlertVibration" type="checkbox"/);
  assert.match(html, /id="alertSoundTest"/);
  assert.match(html, /id="alertVibrateTest"/);
  assert.match(html, /if \(!mpAlertPrefs\.soundEnabled\) return/);
});

test('research trigger candidates cannot be represented as a verified public alarm', () => {
  const candidateStart = html.indexOf("if(msg.type==='station_candidate')");
  const warningStart = html.indexOf("if(msg.type==='warning')", candidateStart);
  assert.ok(candidateStart >= 0 && warningStart > candidateStart);
  const candidateHandler = html.slice(candidateStart, warningStart);
  assert.doesNotMatch(candidateHandler, /handleVerifiedPublicWarning|playVerifiedSiren|notify\(/);
  assert.match(html, /P-dalgası seçici henüz devrede değil/);
  const verifyStart = html.indexOf('function isVerifiedPublicWarning(msg)');
  const verifyEnd = html.indexOf('const handledVerifiedWarningIds', verifyStart);
  assert.ok(verifyStart >= 0 && verifyEnd > verifyStart);
  const gate = html.slice(verifyStart, verifyEnd);
  for (const field of ['validated','publicWarningAuthorized','pPhaseDetected','eventLocationVerified','algorithmVersion','eventId']) {
    assert.ok(gate.includes(field + '===true') || gate.includes('!!msg.' + field),
      'verified warning gate must validate ' + field);
  }
  assert.match(gate, /ids\.length>=4/);
});

test('delayed SeedLink frames are excluded from live trigger analysis', () => {
  assert.match(html, /msg\.delayed===true/);
  assert.match(html, /seedAgeMs>=10000/);
  assert.match(html, /state\.sampleTimestamp=sampleEndAt/);
});

test('siren is separate, opt-in, and accepts only a fully verified warning packet', () => {
  assert.match(html, /id="mpVerifiedSiren" type="checkbox"/);
  assert.match(html, /id="alertSirenTest"/);
  assert.match(html, /verifiedSirenEnabled:false/);
  assert.match(html, /msg\.publicWarningAuthorized===true/);
  assert.match(html, /msg\.pPhaseDetected===true/);
  assert.match(html, /msg\.eventLocationVerified===true/);
  assert.match(html, /ids\.length>=4/);
  assert.match(html, /function handleVerifiedPublicWarning/);
});

test('soil and building workspace has responsive map-first layout and simulation surfaces', () => {
  assert.match(css, /#v-zemin>\.zgrid\s*\{[\s\S]*?grid-template-columns/);
  assert.match(css, /#v-zemin \.zmapcol \.mapbox/);
  assert.match(css, /#v-zemin #sim/);
  assert.match(html, /id="zmap"/);
  assert.match(html, /id="simPlay"/);
  assert.match(html, /id="simSeek"/);
  assert.match(html, /id="bNf"/);
});

test('station map has multiple tile-provider fallbacks and preserves source-qualified station markers', () => {
  assert.match(html, /tile\.openstreetmap\.org/);
  assert.match(html, /basemaps\.cartocdn\.com/);
  assert.match(html, /tile\.openstreetmap\.fr\/hot/);
  assert.match(html, /acceptedRecords\.forEach\(st =>/);
  assert.match(html, /Kabul edilmiş dalga verisi/);
  assert.match(html, /Harita karoları gecikti/);
});

test('scenario catalog has responsive visual cards and simulation actions', () => {
  assert.match(css, /#v-katalog \.cat\{display:grid/);
  assert.match(css, /#v-katalog \.cc:hover/);
  assert.match(html, /data-pre=/);
  assert.match(html, /data-open=/);
});

test('station map has a third fallback, stable dimensions and resize recovery', () => {
  assert.match(html, /server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Street_Map/);
  assert.match(html, /stationTileTimer/);
  assert.match(html, /ResizeObserver/);
  assert.match(css, /#stationMap\.station-map\{[^}]*height:390px/);
  assert.match(css, /\.station-map-wrap\{[^}]*min-height:390px/);
});

test('delayed calibrated SeedLink packets remain visible but never enter STA/LTA triggers', () => {
  assert.match(html, /const delayed=seedAgeMs>5000\|\|msg\.delayed===true/);
  assert.match(html, /stationWaveValues=\(delayed\?vals:state\.buffer\)/);
  assert.match(html, /if\(!delayed&&state\.source==='seedlink'/);
  assert.match(html, /GECİKMELİ · GÖRÜNTÜLEME/);
  assert.match(html, /5 sn altı:/);
});

test('soil workspace presents a clear sequence and site-scale building simulation', () => {
  assert.match(html, /zsteps/);
  assert.match(html, /id="buildingScene"/);
  assert.match(html, /function drawBuildingScene\(/);
  assert.match(html, /Mahalle ölçeğinde sarsıntı/);
  assert.match(html, /Seçili yapı/);
  assert.match(html, /mühendislik analiz yazılımı değildir/);
});
test('soil map is presented before the analysis cards with responsive hierarchy', () => {
  assert.match(css, /#v-zemin>\.zgrid\{display:grid;grid-template-columns:minmax\(0,1fr\)/);
  assert.ok(css.includes('#v-zemin .zleft{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))'));
  assert.match(css, /@media\(max-width:760px\)/);
});
