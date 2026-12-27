'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const http = require('node:http');

async function freePort() {
  const s = net.createServer();
  await new Promise((resolve, reject) => s.once('error', reject).listen(0, '127.0.0.1', resolve));
  const p = s.address().port;
  await new Promise(resolve => s.close(resolve));
  return p;
}
function get(url, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get(url, { headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

test('server serves compressed cached static files, ETag 304, config and SSE headers', { timeout: 20000 }, async t => {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    cwd: __dirname, env: { ...process.env, PORT: String(port), MARMARA_TEST_MODE: '1', GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com' },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });
  const base = `http://127.0.0.1:${port}`;
  const until = Date.now() + 8000;
  for (;;) {
    try { const r = await get(`${base}/health`); if (r.status === 200) break; } catch {}
    if (Date.now() > until) throw new Error('server did not start');
    await new Promise(r => setTimeout(r, 100));
  }

  const html = fs.readFileSync(path.join(__dirname, 'index.html'));
  const gz = await get(`${base}/`, { 'Accept-Encoding': 'gzip' });
  assert.equal(gz.status, 200);
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.ok(gz.body.length < html.length / 2, 'gzip should shrink index.html substantially');
  assert.deepEqual(zlib.gunzipSync(gz.body), html);

  const br = await get(`${base}/`, { 'Accept-Encoding': 'br, gzip' });
  assert.equal(br.headers['content-encoding'], 'br');
  assert.deepEqual(zlib.brotliDecompressSync(br.body), html);

  const plain = await get(`${base}/`);
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.equal(plain.body.length, html.length);

  const cond = await get(`${base}/`, { 'If-None-Match': gz.headers.etag });
  assert.equal(cond.status, 304);

  const sw = await get(`${base}/sw.js`);
  assert.equal(sw.status, 200);
  assert.equal(sw.headers['service-worker-allowed'], '/');
  assert.match(sw.headers['content-type'], /application\/javascript/);
  assert.match(sw.body.toString(), /self\.addEventListener\('fetch'/);
  assert.match(sw.body.toString(), /Never cache live catalogs, station metadata, waveforms/);
  assert.equal((await get(`${base}/favicon.ico`)).status, 204);

  const groundCss = await get(`${base}/ground-module.css?v=1`);
  assert.equal(groundCss.status, 200);
  assert.match(groundCss.headers['content-type'], /text\\/css/);
  assert.match(groundCss.body.toString(), /gm-warning/);
  const groundEngine = await get(`${base}/ground-engine.js?v=1`);
  assert.equal(groundEngine.status, 200);
  assert.match(groundEngine.headers['content-type'], /application\\/javascript/);
  assert.match(groundEngine.body.toString(), /const PROFILES/);
  const groundUi = await get(`${base}/ground-module.js?v=1`);
  assert.equal(groundUi.status, 200);
  assert.match(groundUi.headers['content-type'], /application\\/javascript/);
  assert.match(groundUi.body.toString(), /function renderShell/);

  const uxCss = await get(`${base}/pulse-alert-ux.css?v=1`);
  assert.equal(uxCss.status, 200);
  assert.match(uxCss.headers['content-type'], /text\/css/);
  assert.match(uxCss.body.toString(), /mp-verified-screen/);
  const uxJs = await get(`${base}/pulse-alert-ux.js?v=1`);
  assert.equal(uxJs.status, 200);
  assert.match(uxJs.headers['content-type'], /application\/javascript/);
  assert.match(uxJs.body.toString(), /MarmaraPulseVerifiedAlert/);

  const stationPage = await get(`${base}/station.html?embed=1`);
  assert.equal(stationPage.status, 200);
  assert.match(stationPage.headers['content-type'], /text\/html/);
  assert.match(stationPage.body.toString(), /İstasyon Ağı/);
  const researchPage = await get(`${base}/research.html`);
  assert.equal(researchPage.status, 200);
  assert.match(researchPage.headers['content-type'], /text\/html/);
  assert.match(researchPage.body.toString(), /Marmara’nın faylarını/);
  assert.match(researchPage.body.toString(), /Geometri doğrulama raporu/);
  assert.doesNotMatch(researchPage.body.toString(), /Marmara'nın nabzı/);
  const geometryReport = await get(`${base}/mta-geometry-validation.json`);
  assert.equal(geometryReport.status, 200);
  assert.equal(JSON.parse(geometryReport.body.toString()).geometryQuality.featureCount, 12966);
  const regionDefinitions = await get(`${base}/research-regions.json`);
  assert.equal(regionDefinitions.status, 200);
  assert.match(regionDefinitions.body.toString(), /awaiting_segment_level_scientific_review/);
  const researchJs = await get(`${base}/research.js?v=2`);
  assert.equal(researchJs.status, 200);
  assert.match(researchJs.body.toString(), /tdfh_24082026/);

  const stationJs = await get(`${base}/station-dashboard.js?v=1`);
  assert.equal(stationJs.status, 200);
  assert.match(stationJs.headers['content-type'], /application\/javascript/);
  assert.match(stationJs.body.toString(), /station-health/);

  const cfg = JSON.parse((await get(`${base}/config`)).body.toString());
  assert.equal(cfg.googleClientId, 'test-client-id.apps.googleusercontent.com');

  // SSE: proxy-buffering opt-out header, retry hint, then snapshot + status events.
  const sse = await new Promise((resolve, reject) => {
    const req = http.get(`${base}/stream`, res => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', c => { buf += c; if (buf.includes('event: snapshot') && buf.includes('event: status')) { req.destroy(); resolve({ headers: res.headers, buf }); } });
    });
    req.on('error', err => { if (err.code !== 'ECONNRESET') reject(err); });
    setTimeout(() => reject(new Error('SSE timeout')), 5000);
  });
  assert.equal(sse.headers['x-accel-buffering'], 'no');
  assert.match(sse.headers['content-type'], /text\/event-stream/);
  assert.ok(sse.buf.startsWith('retry: 3000'));
});

test('station waveform bridge remains available to the background processor without being shown as a public catalog feed', () => {
  const server = fs.readFileSync(path.join(__dirname,'server.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname,'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname,'pulse-v2.js'), 'utf8');
  assert.match(server, /broadcast\('station_waveform', packet\)/);
  assert.match(server, /\/station-health/);
  assert.match(html, /İstasyon Ağı/);
  assert.match(app, /fetch\('\/station-health'/);
  assert.doesNotMatch(app, /addEventListener\('station_waveform'/);
});