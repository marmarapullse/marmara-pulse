const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync(new URL('./index.html', `file://${__filename}`), 'utf8');

test('custom command dashboard and accessible live status are present', () => {
  for (const id of ['commandLed','commandStateText','commandStateDetail','commandLiveCount','commandTriggerCount']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /Marmara’yı istasyonlardan izle/);
  assert.match(html, /İZNİK · ÖZEL İZLEME/);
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
  assert.match(html, /bu doğrulanmış deprem veya uyarı değildir/i);
  assert.match(html, /P-dalgası seçici henüz devrede değil|P-dalgası doğrulaması/i);
  assert.match(html, /otomatik erken uyarı, siren veya acil durum bildirimi üretmez/i);
});

test('delayed SeedLink frames are excluded from live trigger analysis', () => {
  assert.match(html, /msg\.delayed===true/);
  assert.match(html, /seedAgeMs>15000/);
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
  const css = fs.readFileSync(new URL('./interface.css', `file://${__filename}`), 'utf8');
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
  assert.match(html, /stationRecords\.forEach\(st=>/);
  assert.match(html, /canlılık doğrulanmadı/);
  assert.match(html, /Harita karoları gecikti/);
});

test('scenario catalog has responsive visual cards and simulation actions', () => {
  const css = fs.readFileSync(new URL('./interface.css', `file://${__filename}`), 'utf8');
  assert.match(css, /#v-katalog \.cat\{display:grid/);
  assert.match(css, /#v-katalog \.cc:hover/);
  assert.match(html, /data-pre=/);
  assert.match(html, /data-open=/);
});

test('station map has a third fallback, stable dimensions and resize recovery', () => {
  assert.match(html, /server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Street_Map/);
  assert.match(html, /stationTileTimer/);
  assert.match(html, /ResizeObserver/);
  const css = fs.readFileSync(new URL('./interface.css', `file://${__filename}`), 'utf8');
  assert.match(css, /#stationMap\.station-map\{[^}]*height:390px/);
  assert.match(css, /\.station-map-wrap\{[^}]*min-height:390px/);
});

test('delayed calibrated SeedLink packets remain visible but never enter STA/LTA triggers', () => {
  assert.match(html, /const delayed=msg\.source==='seedlink'/);
  assert.match(html, /stationWaveValues=\(delayed\?vals:state\.buffer\)/);
  assert.match(html, /if\(!delayed&&state\.source==='seedlink'/);
  assert.match(html, /GECİKMELİ · GÖRÜNTÜLEME/);
  assert.match(html, /Son 30 sn veri gelen istasyon/);
});

test('soil workspace presents a clear sequence and site-scale building simulation', () => {
  assert.match(html, /zsteps/);
  assert.match(html, /id="buildingScene"/);
  assert.match(html, /function drawBuildingScene\(/);
  assert.match(html, /Mahalle ölçeğinde sarsıntı/);
  assert.match(html, /Seçili yapı/);
  assert.match(html, /mühendislik analizi yazılımı değildir/);
});
test('soil map is presented before the analysis cards with responsive hierarchy', () => {
  assert.match(css, /#v-zemin>\.zgrid\{display:grid;grid-template-columns:minmax\(0,1fr\)/);
  assert.ok(css.includes('#v-zemin .zleft{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))'));
  assert.match(css, /@media\(max-width:760px\)/);
});
