import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';

const outDir = path.resolve('artifacts');
await fs.mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } });
const networkMetadata = [];
const pendingCaptures = [];
let captureIndex = 0;
page.on('response', response => {
  pendingCaptures.push((async () => {
    const url = response.url();
    const headers = response.headers();
    const contentType = headers['content-type'] || '';
    if (response.status() !== 200 || /event-stream/i.test(contentType) || !(/json|geojson|javascript|text\/javascript/i.test(contentType) || /geojson|wfs|feature|arcgis|api\//i.test(url))) return;
    try {
      const declaredBytes = Number(headers['content-length'] || 0);
      if (declaredBytes > 80 * 1024 * 1024) return;
      const body = await Promise.race([
        response.body().catch(() => null),
        new Promise(resolve => setTimeout(() => resolve(null), 5000))
      ]);
      if (!body || body.length > 80 * 1024 * 1024) {
        networkMetadata.push({ url, status: response.status(), contentType, bodyTimedOut: true });
        return;
      }
      const index = String(++captureIndex).padStart(3, '0');
      const isScript = /javascript/i.test(contentType) || /\.js(?:\?|$)/i.test(url);
      const name = `mta-resource-${index}${isScript ? '.js' : '.json'}`;
      await fs.writeFile(path.join(outDir, name), body);
      networkMetadata.push({ url, status: response.status(), contentType, bytes: body.length, file: name, preview: body.toString('utf8', 0, Math.min(body.length, 240)).replace(/\s+/g, ' ') });
    } catch {}
  })());
});
try {
  await page.goto('https://tdfh.mta.gov.tr/', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(9000);
  const resourceUrls = await page.evaluate(() => performance.getEntriesByType('resource').map(x => x.name));
  await fs.writeFile(path.join(outDir, 'mta-resource-urls.json'), JSON.stringify(resourceUrls, null, 2));
  const scriptUrls = await page.locator('script[src]').evaluateAll(nodes => nodes.map(x => x.src));
  await fs.writeFile(path.join(outDir, 'mta-script-urls.json'), JSON.stringify(scriptUrls, null, 2));
  await Promise.allSettled(pendingCaptures);
  await fs.writeFile(path.join(outDir, 'mta-network-responses.json'), JSON.stringify(networkMetadata, null, 2));

  // Probe the documented public file and the exact GeoServer layer seen in MTA's WMS requests.
  const probes = [
    { name: 'official-geojson-file', url: 'https://tdfh.mta.gov.tr/2026files/geojson/TDFH_2026.geojson' },
    { name: 'wfs-capabilities-ows', url: 'https://tdfh.mta.gov.tr/api/geoserver/mtayb/ows?service=WFS&version=2.0.0&request=GetCapabilities' },
    { name: 'wfs-capabilities-wfs', url: 'https://tdfh.mta.gov.tr/api/geoserver/mtayb/wfs?service=WFS&version=2.0.0&request=GetCapabilities' },
    { name: 'wfs-feature-ows-v2', url: 'https://tdfh.mta.gov.tr/api/geoserver/mtayb/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=mtayb%3Atdfh_24082026&outputFormat=application%2Fjson&count=20000&srsName=EPSG%3A4326' },
    { name: 'wfs-feature-wfs-v2', url: 'https://tdfh.mta.gov.tr/api/geoserver/mtayb/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=mtayb%3Atdfh_24082026&outputFormat=application%2Fjson&count=20000&srsName=EPSG%3A4326' },
    { name: 'wfs-feature-ows-v11', url: 'https://tdfh.mta.gov.tr/api/geoserver/mtayb/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=mtayb%3Atdfh_24082026&outputFormat=application%2Fjson&maxFeatures=20000&srsName=EPSG%3A4326' }
  ];
  const probeResults = await Promise.all(probes.map(async probe => {
    try {
      const response = await page.request.get(probe.url, { timeout: 20000 });
      const contentType = response.headers()['content-type'] || '';
      const declaredBytes = Number(response.headers()['content-length'] || 0);
      if (declaredBytes > 100 * 1024 * 1024) return { name: probe.name, url: probe.url, status: response.status(), contentType, skipped: 'response too large', declaredBytes };
      const body = await Promise.race([
        response.body().catch(() => null),
        new Promise(resolve => setTimeout(() => resolve(null), 20000))
      ]);
      if (!body) return { name: probe.name, url: probe.url, status: response.status(), contentType, bodyTimedOut: true };
      const file = `probe-${probe.name}.dat`;
      if (body.length < 100 * 1024 * 1024) await fs.writeFile(path.join(outDir, file), body);
      let geojson = false, featureCount = null;
      try {
        const parsed = JSON.parse(body.toString('utf8').replace(/^\uFEFF/, ''));
        geojson = parsed?.type === 'FeatureCollection' && Array.isArray(parsed.features);
        if (geojson) {
          featureCount = parsed.features.length;
          await fs.writeFile(path.join(outDir, 'TDFH_2026.geojson'), body);
        }
      } catch {}
      return { name: probe.name, url: probe.url, status: response.status(), contentType, bytes: body.length, geojson, featureCount, preview: body.toString('utf8', 0, Math.min(body.length, 500)).replace(/\s+/g, ' ') };
    } catch (error) {
      return { name: probe.name, url: probe.url, error: String(error) };
    }
  }));
  await fs.writeFile(path.join(outDir, 'mta-geoserver-probes.json'), JSON.stringify(probeResults, null, 2));

  async function clickText(pattern, timeout = 10000) {
    const locator = page.getByText(pattern).first();
    if (await locator.count() && await locator.isVisible().catch(() => false)) {
      await locator.click({ timeout });
      await page.waitForTimeout(1200);
      return true;
    }
    return false;
  }

  await clickText(/Menü/i);
  await clickText(/Harita\s*\(TDFH-2026\)/i);
  await page.waitForTimeout(1800);
  // The map opens with its left rail collapsed to icon-only controls.
  if (!(await page.getByText(/Harita\s*\(TDFH-2026\)/i).count())) {
    const chevron = page.locator('button').filter({ hasText: /[›»⟩❯]/ }).first();
    if (await chevron.count() && await chevron.isVisible().catch(() => false)) await chevron.click().catch(() => {});
  }
  await page.waitForTimeout(1800);
  const exportButton = page.getByRole('button', { name: /Dışa aktar/i }).first();
  if (await exportButton.count() && await exportButton.isVisible().catch(() => false)) {
    await exportButton.click({ timeout: 10000 });
    await page.waitForTimeout(900);
  }
  const controls = await page.locator('button,[role="button"],a').evaluateAll(nodes => nodes.map((el, index) => ({
    index, tag: el.tagName, text: (el.innerText || el.textContent || '').trim().slice(0,120),
    title: el.getAttribute('title'), aria: el.getAttribute('aria-label'),
    tooltip: el.getAttribute('data-tooltip') || el.getAttribute('data-bs-title'),
    href: el.getAttribute('href'), html: el.outerHTML.slice(0,350)
  })));
  await fs.writeFile(path.join(outDir, 'mta-controls-diagnostic.json'), JSON.stringify(controls, null, 2));

  let downloadPromise = page.waitForEvent('download', { timeout: 25000 }).catch(() => null);
  let clicked = await clickText(/GeoJSON/i, 12000);
  if (!clicked) {
    const geojsonButton = page.getByRole('button', { name: /GeoJSON/i }).first();
    if (await geojsonButton.count() && await geojsonButton.isVisible().catch(() => false)) {
      await geojsonButton.click({ timeout: 10000 });
      clicked = true;
    }
  }
  if (!clicked) {
    await clickText(/İndirme/i);
    downloadPromise = page.waitForEvent('download', { timeout: 25000 }).catch(() => null);
    clicked = await clickText(/GeoJSON/i, 12000);
  }

  let download = await downloadPromise;
  if (!download) {
    const links = await page.locator('a').evaluateAll(nodes => nodes.map(a => ({ text: a.innerText, href: a.href })).filter(x => /geojson|\.json/i.test(x.href + ' ' + x.text)));
    if (links.length) {
      const response = await page.request.get(links[0].href, { timeout: 90000 });
      if (!response.ok()) throw new Error('MTA GeoJSON link response: ' + response.status());
      const body = await response.body();
      if (body.length < 1000) throw new Error('MTA GeoJSON response unexpectedly small: ' + body.length);
      await fs.writeFile(path.join(outDir, 'TDFH_2026.geojson'), body);
    } else {
      await page.screenshot({ path: path.join(outDir, 'mta-download-failure.png'), fullPage: true });
      await fs.writeFile(path.join(outDir, 'mta-page-diagnostic.txt'), (await page.locator('body').innerText()).slice(0, 20000));
      throw new Error('MTA portal did not expose a visible GeoJSON download control. Diagnostic screenshot and page text saved.');
    }
  } else {
    const failure = await download.failure();
    if (failure) throw new Error('MTA GeoJSON download failed: ' + failure);
    await download.saveAs(path.join(outDir, 'TDFH_2026.geojson'));
  }

  const stat = await fs.stat(path.join(outDir, 'TDFH_2026.geojson'));
  if (stat.size < 1000) throw new Error('Downloaded MTA GeoJSON is unexpectedly small.');
  console.log(JSON.stringify({ source: 'https://tdfh.mta.gov.tr/', file: 'TDFH_2026.geojson', bytes: stat.size }));
} finally {
  await browser.close();
}
