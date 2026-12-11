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
  assert.match(sw, /marmara-pulse-shell-v3/);
  assert.match(sw, /url\.pathname==='\/interface\.css'\?new Request\('\/interface\.css'\):request/);
  assert.match(sw, /cache\.put\(cacheKey,response\.clone\(\)\)/);
  assert.match(sw, /cache\.match\(cacheKey\)/);
});


test('experimental phone-sensor clusters never trigger the audible/system quake notification path', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const warnHandler = html.match(/es\\.addEventListener\\('warn',[\\s\\S]*?\\n  es\\.onerror/);
  assert.ok(warnHandler, 'experimental warning handler must exist');
  assert.doesNotMatch(warnHandler[0], /notify\\(/, 'experimental sensor cluster must not call the audible notification function');
  assert.match(warnHandler[0], /toast\\(/, 'experimental cluster should remain visible in-app');
  const notify = html.match(/function notify\\(title, body\\) \\{[\\s\\S]*?\\n\\}/);
  assert.ok(notify, 'nearby notification handler must exist');
  assert.match(notify[0], /silent:\\s*true/, 'Android system notification must not play an OS ringtone');
  assert.match(notify[0], /renotify:\\s*false/, 'repeated notifications must not re-alert');
  const newQuake = html.match(/function handleNewQuake\\(q\\) \\{[\\s\\S]*?\\n\\}/);
  assert.ok(newQuake);
  assert.match(newQuake[0], /nearAlerted/);
  assert.match(newQuake[0], /if \\(!nearAlerted\\) beep\\(\\)/, 'one event must not beep twice');
});

test('live earthquake list starts with nationwide scope and mobile tabs remain touch-scrollable', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'interface.css'), 'utf8');
  assert.match(html, /let quakes = \\[\\], scope = 'all'/);
  assert.match(html, /<button id="t-all" class="on">Türkiye<\\/button>/);
  assert.match(css, /#tabbar\\{[^}]*overflow-x:auto[^}]*touch-action:pan-x/s);
  assert.match(css, /#tabbar button\\{flex:0 0 72px/);
});
