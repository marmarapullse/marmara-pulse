'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('navigation iterates over collections, not single querySelector results', () => {
  const source = fs.readFileSync(path.join(__dirname, 'pulse-v2.js'), 'utf8');
  assert.ok(source.includes("$$('.view').forEach("));
  assert.ok(source.includes("$$('.nav-item[data-view]').forEach("));
  assert.equal(source.includes(";$('.view').forEach("), false);
  assert.equal(source.includes(";$('.nav-item[data-view]').forEach("), false);
});

test('all navigation views have matching targets and labels', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const source = fs.readFileSync(path.join(__dirname, 'pulse-v2.js'), 'utf8');
  const views = [...html.matchAll(/id="view-([a-z-]+)"/g)].map(match => match[1]);
  for (const view of views) {
    assert.ok(source.includes(view + ':'), 'missing navigation label for ' + view);
  }
  assert.ok(html.includes('data-view="stations"'));
  assert.ok(html.includes('id="view-stations"'));
});
