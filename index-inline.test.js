'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{spawnSync}=require('node:child_process');
const html=fs.readFileSync(__dirname+'/index.html','utf8'),app=fs.readFileSync(__dirname+'/app.js','utf8');
test('new client application JavaScript parses cleanly',()=>{const r=spawnSync(process.execPath,['--check'],{input:app,encoding:'utf8'});assert.equal(r.status,0,r.stderr||r.stdout);});
test('new navigation exposes the five product sections',()=>{for(const id of ['home','sequences','stations','ground','about'])assert.ok(html.includes('id="view-'+id+'"'));});
test('product scope is Sakarya Duzce Bolu with a Marmara event map',()=>{assert.ok(html.includes('Sakarya · Düzce · Bolu'));assert.ok(html.includes('Marmara deprem haritası'));});
test('station research remains clearly non-operational and Iznik is prioritized',()=>{assert.match(html,/Yapım aşamasında/);assert.match(html,/İznik çevresi/);assert.match(html,/IZN jeomanyetik gözlemevi, sismometre değildir/);});
test('ground and building module is restricted to Sakarya and avoids unsupported damage scores',()=>{assert.match(html,/SAKARYA ODAKLI ARAŞTIRMA/);assert.match(html,/Akyazı/);assert.match(html,/hasar, göçme veya güvenlik yüzdesi üretilmez/);});
test('daily interpretation is explicitly observational, not a stress or prediction claim',()=>{assert.match(html,/fay gerilimi ölçümü değildir/i);assert.match(html,/gözlemlenmiş katalog kayıtlarını özetler/i);});
test('dark and light themes and responsive mobile navigation exist',()=>{assert.match(html,/id="themeToggle"/);assert.match(html,/class="mobile-dock"/);});
test('history begins in 1944 and includes documented Abant and Mudurnu events',()=>{assert.match(html,/Bolu – Gerede/);assert.match(html,/26 Mayıs 1957 · Ms 7.1/);assert.match(html,/22 Temmuz 1967 · Ms 6.8/);});
test('station list uses verified ORFEUS metadata codes and does not claim live data',()=>{for(const c of ['KO.ADVT','KO.GEML','KO.ARMT','KO.GULT'])assert.ok(html.includes(c));assert.match(html,/canlı akış doğrulanmadı/);assert.doesNotMatch(html,/KO.YLVH|KO.YLV/);});
test('public catalog notifications require explicit opt-in and cross-source corroboration',()=>{assert.match(html,/id="notifyToggle"/);assert.match(app,/cross-source-corroborated/);assert.match(app,/mp-notifications/);assert.match(app,/Notification.requestPermission/);});

test('client rendering is frame-batched and caps retained events and map markers',()=>{assert.match(app,/requestAnimationFrame/);assert.match(app,/MAX_EVENTS=300/);assert.match(app,/MAX_MARKERS=60/);assert.match(app,/preferCanvas:true/);assert.match(app,/markerSignature/);});
test('hidden tabs do not continuously repaint the interface',()=>{assert.match(app,/if\(!document.hidden\)render\(\)/);assert.match(app,/visibilitychange/);});
