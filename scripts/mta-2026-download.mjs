import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';

const outDir = path.resolve('artifacts');
await fs.mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } });
try {
  await page.goto('https://tdfh.mta.gov.tr/', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(5000);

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
