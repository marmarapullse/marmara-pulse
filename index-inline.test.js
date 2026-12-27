'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const {spawnSync}=require('node:child_process');
const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');const js=fs.readFileSync(path.join(__dirname,'pulse-v2.js'),'utf8');
test('new dashboard JavaScript parses without syntax errors',()=>{const r=spawnSync(process.execPath,['--check'],{input:js,encoding:'utf8'});assert.equal(r.status,0,r.stderr||r.stdout);});
test('the app shell contains no large inline application script',()=>{const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(x=>x[1]).filter(x=>x.trim());assert.equal(scripts.length,0);assert.ok(html.includes('src="/pulse-v2.js?v=4"'));});
test('navigation state can open each workspace directly',()=>{assert.match(js,/const labels=\{overview:/);assert.match(js,/location\.hash/);assert.match(js,/pathView=location\.pathname/);});
test('catalog stream reconnect snapshots do not create audible or system notifications',()=>{assert.match(js,/new EventSource\('\/stream'\)/);assert.doesNotMatch(js,/new Notification|playVerifiedSiren|createOscillator|navigator\.vibrate/);});
test('map and profile inputs are validated and escaped before display',()=>{assert.match(js,/Number\.isFinite\(lat\)/);assert.match(js,/const safe=/);assert.match(js,/localStorage\.setItem/);});
