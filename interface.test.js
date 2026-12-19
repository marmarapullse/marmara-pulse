'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/index.html','utf8'),css=fs.readFileSync(__dirname+'/app.css','utf8');
test('visual system uses responsive dark-first layout with a light theme',()=>{assert.match(css,/:root\{--bg:#07111d/);assert.match(css,/body\.light/);assert.match(css,/@media\(max-width:560px\)/);});
test('live map and event list are present without hard-coded fake events',()=>{assert.match(html,/id="quakeMap"/);assert.match(html,/id="eventList"/);assert.doesNotMatch(html,/Örnek deprem/);});
test('building profile captures inputs but does not claim structural engineering analysis',()=>{for(const id of ['floors','structure','buildYear','soil','magnitude'])assert.ok(html.includes('id="'+id+'"'));assert.match(html,/mühendislik doğrulaması tamamlanana kadar/i);});
test('official and scientific references are linked in the source section',()=>{for(const u of ['deprem.afad.gov.tr','koeri.boun.edu.tr','emsc-csem.org','tdfh.mta.gov.tr','eida.koeri.boun.edu.tr'])assert.ok(html.includes(u));});
