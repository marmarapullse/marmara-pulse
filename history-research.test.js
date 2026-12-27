'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const html = fs.readFileSync(new URL('./index.html', 'file://' + __filename), 'utf8');
const js = fs.readFileSync(new URL('./pulse-v2.js', 'file://' + __filename), 'utf8');
const researchHtml = fs.readFileSync(new URL('./research.html', 'file://' + __filename), 'utf8');
const researchJs = fs.readFileSync(new URL('./research.js', 'file://' + __filename), 'utf8');

test('historical map exposes M4+ and M5+ magnitude filters', () => {
  assert.match(html, /history-map-filter/);
  assert.match(html, /Önemli olaylar · M≥4\.0/);
  assert.match(html, /Büyük olaylar · M≥5\.0/);
});

test('historical map scales epicenter symbols with magnitude instead of a 7px cap', () => {
  assert.match(js, /3\+\(mag-2\)\*3\.4/);
  assert.match(js, /Math\.min\(19,/);
  assert.match(js, /Number\(e\.magnitude\)>=minMag/);
});

test('sequence explorer labels temporal neighbours as candidates, not confirmed foreshocks', () => {
  assert.match(html, /öncü adayı/i);
  assert.match(html, /artçı adayı/i);
  assert.match(html, /otomatik sınıflandırma bilimsel doğrulama değildir/);
  assert.match(js, /distanceKm\(main,e\)/);
  assert.match(js, /Öncü adayı/);
  assert.match(js, /Artçı adayı/);
});

test('MTA 2026 geometry is validated and displayed while branch assignment remains under review', () => {
  assert.match(researchHtml, /Geometri doğrulama raporu/);
  assert.match(researchHtml, /MTA Türkiye Diri Fay Haritası 2026/);
  assert.match(researchJs, /tdfh_24082026/);
  assert.match(researchJs, /MTA 2026 resmî fay katmanıyla birlikte gösteriliyor/);
  const report = JSON.parse(fs.readFileSync(new URL('./mta-geometry-validation.json', 'file://' + __filename), 'utf8'));
  assert.equal(report.interpretation.branchAssignment, 'not_auto_assigned');
});

test('1999 Izmit case is separated from the 2011–2026 machine-readable archive', () => {
  assert.match(researchHtml, /İzmit · Mw 7\.4/);
  assert.match(researchHtml, /44 dk/);
  assert.match(researchHtml, /M 0\.9–2\.8/);
  assert.match(researchHtml, /882 Sakarya–Düzce–Bolu kaydı içerir/);
});

test('the 2011–2026 archive contains the M5.9 Gölyaka event used as the default map example', () => {
  const archive = JSON.parse(fs.readFileSync(new URL('./research-data.json', 'file://' + __filename), 'utf8'));
  assert.equal(archive.meta.recordCount, 882);
  assert.deepEqual(archive.meta.studyProvinces, ['Sakarya', 'Düzce', 'Bolu']);
  const largest = archive.events.reduce((a, b) => Number(b.magnitude) > Number(a.magnitude) ? b : a);
  assert.equal(Number(largest.magnitude), 5.9);
  assert.match(largest.location, /Gölyaka/);
  assert.match(largest.time, /^2022-11-23/);
});

test('sequence explorer defaults to a symmetric seven-day window and exposes exact timestamps', () => {
  assert.ok(html.includes('<select id="history-after-window"><option value="7" selected>7 gün</option>'));
  assert.ok(html.includes('<th>Olay tarihi / saati</th>'));
  assert.ok(js.includes('function formatSequenceTimestamp'));
  assert.ok(js.includes("timeZone:'Europe/Istanbul'"));
  assert.ok(js.includes('formatSequenceDelta'));
  assert.ok(js.includes('colspan="6"'));
});

test('MTA geometry summary records integrity checks and three-province event distances',()=>{
  const report=JSON.parse(fs.readFileSync(new URL('./mta-geometry-validation.json','file://'+__filename),'utf8'));
  assert.equal(report.geometryQuality.featureCount,12966);
  assert.equal(report.geometryQuality.invalidCoordinateCount,0);
  assert.equal(report.geometryQuality.nullGeometryCount,1);
  assert.equal(report.eventProximity.eventCount,882);
  assert.equal(report.interpretation.branchAssignment,'not_auto_assigned');
});
test('research map shows unassigned regional events with the official MTA WMS layer',()=>{
  assert.match(researchHtml,/MTA 2026 fayları ve AFAD olayları/);
  assert.match(researchJs,/L\.tileLayer\.wms/);
  assert.match(researchJs,/!branchGeometryReady/);
});

test('research page JavaScript parses without syntax errors',()=>{
  const vm=require('node:vm');
  assert.doesNotThrow(()=>new vm.Script(researchJs));
});
