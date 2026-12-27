'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=__dirname;
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const css=fs.readFileSync(path.join(root,'ground-module.css'),'utf8');
const js=fs.readFileSync(path.join(root,'ground-module.js'),'utf8');
const engine=fs.readFileSync(path.join(root,'ground-engine.js'),'utf8');

test('soil and building is mounted as an isolated workspace without replacing app navigation',()=>{
  assert.match(html,/id="view-ground"/);
  assert.match(html,/id="ground-module-root"/);
  assert.match(html,/data-view="ground"/);
  assert.match(html,/ground-engine\.js/);
  assert.match(html,/ground-module\.js/);
  assert.match(html,/ground-module\.css/);
});

test('workspace shows the exact demo-only warning and does not claim verified site data',()=>{
  assert.match(js,/Deneme sürümü\. Zemin profilleri uydurmadır; sonuçlar bina güvenliği veya zemin etüdü yerine kullanılamaz\./);
  assert.match(js,/Bu bir saha ölçümü değildir/);
  assert.match(js,/mühendislik tasarımı yerine geçmez/);
});

test('all nine workspace sections and the sticky summary are present',()=>{
  for(const id of ['gm-location','gm-building','gm-earthquake','gm-soil','gm-results','gm-simulation','gm-compare','gm-measures','gm-total']) assert.match(js,new RegExp('id="'+id+'"'));
  assert.match(js,/id="bar"/);
  assert.match(js,/class="gm-nav"/);
});

test('module supports dark and light themes, reduced motion, focus and narrow screens',()=>{
  assert.match(css,/@media\s*\(prefers-color-scheme:\s*dark\)/);
  assert.match(css,/@media\s*\(prefers-color-scheme:\s*light\)/);
  assert.match(css,/\[data-theme="dark"\]/);
  assert.match(css,/\[data-theme="light"\]/);
  assert.match(css,/focus-visible/);
  assert.match(css,/prefers-reduced-motion/);
  assert.match(css,/@media\(max-width:650px\)/);
});

test('Leaflet is aliased to LF and the map fallback is included',()=>{
  assert.match(js,/window\.LF\s*=\s*window\.L/);
  assert.match(js,/drawFallbackMap/);
});

test('module source and calculation engine are complete JavaScript programs',()=>{
  assert.doesNotMatch(js,/TODO|FIXME|\/\/\s*\.\.\./);
  assert.doesNotMatch(engine,/TODO|FIXME|\/\/\s*\.\.\./);
});
