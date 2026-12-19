'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, 'ui-performance.css'), 'utf8');

test('loads one Leaflet stylesheet and the performance layer', () => {
  const leafletCss = [...html.matchAll(/href="https:\/\/[^"]*leaflet[^"]*\.css"/g)];
  assert.equal(leafletCss.length, 1, 'duplicate Leaflet CSS downloads waste bandwidth');
  assert.match(html, /ui-performance\.css\?v=1/);
});

test('dashboard panels avoid repeated list reconstruction and high-frequency polling', () => {
  assert.match(html, /let opsPanelSignature=''/);
  assert.match(html, /if\(signature!==opsPanelSignature\)/);
  assert.match(html, /setTimeout\(scheduleOpsPanelRefresh,10000\)/);
  assert.match(html, /if\(document\.hidden\)return/);
  assert.doesNotMatch(html, /setInterval\(updateOpsPanels,2000\)/);
});

test('performance layer limits mobile blur and respects reduced-motion preferences', () => {
  assert.match(css, /@media\(max-width:760px\)/);
  assert.match(css, /backdrop-filter:none!important/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/);
  assert.match(css, /contain:layout paint/);
});
