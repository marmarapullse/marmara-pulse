'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, 'zemin-redesign.css'), 'utf8');

test('soil and building redesign is loaded without removing working calculation controls', () => {
  assert.match(html, /zemin-redesign\.css\?v=1/);
  for (const id of ['zIl','zIlce','zq','zGps','zSearch','zmap','zScen','zMw','bNf','bEra','bFound','sim','simPlay','buildingScene','resBox','soilBox']) {
    assert.ok(html.includes('id="' + id + '"'), 'missing existing soil/building control: ' + id);
  }
});

test('soil workspace has responsive map-first layout and usable mobile form controls', () => {
  assert.match(css, /#v-zemin \.zgrid\{display:grid/);
  assert.match(css, /@media\(max-width:900px\)/);
  assert.match(css, /@media\(max-width:560px\)/);
  assert.match(css, /#v-zemin #zmap/);
  assert.match(css, /#v-zemin #buildingScene/);
});

test('soil and building estimates retain their engineering limitation notice', () => {
  assert.match(html, /Ön değerlendirme — mühendislik raporu değildir/);
  assert.match(html, /Bu animasyon fiziksel saha ölçümü veya mühendislik analiz yazılımı değildir/);
});
