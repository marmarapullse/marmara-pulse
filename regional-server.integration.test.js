'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('regional station API exposes only the eight Sakarya-Duzce-Bolu inventory points without inventing live data', { timeout:20000 }, async t => {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    cwd: __dirname,
    env: { ...process.env, PORT:String(port), MARMARA_TEST_MODE:'1' },
    stdio:['ignore','ignore','pipe']
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });
  const base = 'http://127.0.0.1:' + port;
  const until = Date.now() + 8000;
  for (;;) {
    try { if ((await fetch(base + '/health')).ok) break; } catch {}
    if (Date.now() > until) throw new Error('server did not start');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const response = await fetch(base + '/regional-stations', { cache:'no-store' });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.region, ['Sakarya','Düzce','Bolu']);
  assert.equal(body.stations.length, 8);
  assert.deepEqual(body.stations.map(item => item.id), [
    'KO.SAUV','KO.UVEZ','KO.BOLI','KO.GOYN','KO.MDUB','KO.YUVA','KO.RUZG','KO.GERE'
  ]);
  assert.equal(body.source.transportConnected, false);
  assert.equal(body.summary.liveStationCount, 0);
  assert.ok(body.stations.every(item => item.status === 'awaiting-data'));
  assert.match(body.note, /ham paket yaşı ayrı ölçülür/);
  const page = await fetch(base + '/');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /KULLANICI HİZMETİ KAPALI/);
  assert.match(html, /İstasyon verisi, doğrulama koşulları sağlanana kadar kullanıcıya sunulmuyor/);
  assert.doesNotMatch(html, /id="regionalObservatory"|regional-observatory\.(?:js|css)/);
});
