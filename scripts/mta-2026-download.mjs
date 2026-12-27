import { request } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const sourceUrl = 'https://tdfh.mta.gov.tr/2026files/geojson/TDFH_2026.geojson';
const homeUrl = 'https://tdfh.mta.gov.tr/';
const dataDir = path.resolve('data');
const outDir = path.resolve('artifacts');
await fs.mkdir(dataDir, { recursive: true });
await fs.mkdir(outDir, { recursive: true });

const context = await request.newContext({ extraHTTPHeaders: { 'Accept-Encoding': 'identity' } });
try {
  // Establish the same first-party cookies the public MTA viewer receives.
  const home = await context.get(homeUrl, { timeout: 30000 });
  if (!home.ok()) throw new Error('MTA portal bootstrap failed: HTTP ' + home.status());

  const probe = await context.get(sourceUrl, {
    headers: { Range: 'bytes=0-0', 'Accept-Encoding': 'identity' },
    timeout: 30000
  });
  const rangeHeader = probe.headers()['content-range'] || '';
  const match = rangeHeader.match(/^bytes\s+0-0\/(\d+)$/i);
  if (probe.status() === 206 && match) {
    const totalBytes = Number(match[1]);
    const first = await probe.body();
    if (first.length !== 1) throw new Error('MTA range probe returned an unexpected first-byte length.');
    const chunkSize = 1024 * 1024;
    const ranges = [];
    for (let start = 0; start < totalBytes; start += chunkSize) {
      ranges.push({ start, end: Math.min(totalBytes - 1, start + chunkSize - 1) });
    }
    const chunks = new Array(ranges.length);
    // Keep concurrency modest to avoid overloading the official source.
    for (let offset = 0; offset < ranges.length; offset += 4) {
      const batch = ranges.slice(offset, offset + 4);
      const results = await Promise.all(batch.map(async (range) => {
        let lastError;
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            const response = await context.get(sourceUrl, {
              headers: { Range: `bytes=${range.start}-${range.end}`, 'Accept-Encoding': 'identity' },
              timeout: 45000
            });
            if (response.status() !== 206) throw new Error(`Range ${range.start}-${range.end} returned HTTP ${response.status()}.`);
            const contentRange = response.headers()['content-range'] || '';
            if (!contentRange.startsWith(`bytes ${range.start}-${range.end}/`)) throw new Error('Unexpected Content-Range: ' + contentRange);
            const body = await response.body();
            if (body.length !== range.end - range.start + 1) throw new Error(`Range byte count mismatch at ${range.start}: ${body.length}`);
            return body;
          } catch (error) {
            lastError = error;
            if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 1000));
          }
        }
        throw lastError;
      }));
      for (let i = 0; i < batch.length; i++) chunks[offset + i] = results[i];
      console.log(`Downloaded ${Math.min(offset + batch.length, ranges.length)} / ${ranges.length} MTA GeoJSON chunks`);
    }
    const bytes = Buffer.concat(chunks, totalBytes);
    if (bytes.length !== totalBytes) throw new Error('Reassembled MTA GeoJSON size mismatch.');
    await fs.writeFile(path.join(dataDir, 'TDFH_2026.geojson'), bytes);
  } else if (probe.status() === 200) {
    // Some servers ignore Range and return the full object; accept only if it completes.
    const bytes = await probe.body();
    if (bytes.length < 1000) throw new Error('MTA returned an unexpectedly small GeoJSON response.');
    await fs.writeFile(path.join(dataDir, 'TDFH_2026.geojson'), bytes);
  } else {
    const detail = (await probe.text().catch(() => '')).slice(0, 1000);
    throw new Error(`MTA GeoJSON range probe failed: HTTP ${probe.status()} ${detail}`);
  }

  const filePath = path.join(dataDir, 'TDFH_2026.geojson');
  const bytes = await fs.readFile(filePath);
  const collection = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  if (collection.type !== 'FeatureCollection' || !Array.isArray(collection.features)) throw new Error('Downloaded MTA file is not a GeoJSON FeatureCollection.');
  const geometryTypes = {};
  for (const feature of collection.features) {
    const type = feature?.geometry?.type || 'null';
    geometryTypes[type] = (geometryTypes[type] || 0) + 1;
  }
  const metadata = {
    source: sourceUrl,
    institution: 'MTA Genel Müdürlüğü',
    title: 'Türkiye Diri Fay Haritası 2026',
    fileBytes: bytes.length,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    featureCount: collection.features.length,
    geometryTypes,
    propertyKeys: [...new Set(collection.features.flatMap(f => Object.keys(f.properties || {})))].sort(),
    retrievedAt: new Date().toISOString(),
    note: 'Ham MTA geometrisi data/ altında geçici işlenir; artifacts/ içine yüklenmez.'
  };
  await fs.writeFile(path.join(outDir, 'mta-download-metadata.json'), JSON.stringify(metadata, null, 2) + '\n');
  console.log(JSON.stringify(metadata));
} finally {
  await context.dispose();
}
