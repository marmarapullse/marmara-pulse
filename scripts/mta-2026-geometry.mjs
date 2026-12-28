import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const STUDY_BBOX = { minLon: 29.0, maxLon: 32.6, minLat: 39.3, maxLat: 41.7 };
export const STUDY_PROVINCES = new Set(['Sakarya', 'Düzce', 'Bolu']);

export function lineStrings(geometry, output = []) {
  if (!geometry) return output;
  if (geometry.type === 'LineString') output.push(geometry.coordinates || []);
  else if (geometry.type === 'MultiLineString') output.push(...(geometry.coordinates || []));
  else if (geometry.type === 'GeometryCollection') for (const item of geometry.geometries || []) lineStrings(item, output);
  return output;
}

export function pointToSegmentKm(point, a, b) {
  const cos = Math.cos(point.lat * Math.PI / 180);
  const x1 = (a[0] - point.lon) * 111.32 * cos;
  const y1 = (a[1] - point.lat) * 110.574;
  const x2 = (b[0] - point.lon) * 111.32 * cos;
  const y2 = (b[1] - point.lat) * 110.574;
  const dx = x2 - x1, dy = y2 - y1;
  const denom = dx * dx + dy * dy;
  const t = denom ? Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / denom)) : 0;
  return Math.hypot(x1 + t * dx, y1 + t * dy);
}

export function validateFeatureCollection(collection) {
  if (!collection || collection.type !== 'FeatureCollection' || !Array.isArray(collection.features)) {
    throw new Error('MTA file is not a GeoJSON FeatureCollection.');
  }
  const stats = { featureCount: collection.features.length, lineFeatureCount: 0, coordinateCount: 0, invalidCoordinateCount: 0, degenerateLineCount: 0, duplicateAdjacentVertexCount: 0, nullGeometryCount: 0, emptyNameCount: 0, typeCounts: {}, activityCounts: {}, regionFeatureCount: 0, regionLineCount: 0, regionNames: {} };
  const regionSegments = [];
  const regionFeatures = [];
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  for (const feature of collection.features) {
    const props = feature?.properties || {};
    const name = String(props.FAY_ADI || props.fay_adi || '').trim();
    const type = String(props.FAY_TIPI ?? 'unknown');
    const activity = String(props.AKTIVITE ?? 'unknown');
    stats.typeCounts[type] = (stats.typeCounts[type] || 0) + 1;
    stats.activityCounts[activity] = (stats.activityCounts[activity] || 0) + 1;
    if (!name) stats.emptyNameCount++;
    if (feature?.geometry == null) { stats.nullGeometryCount++; continue; }
    const lines = lineStrings(feature.geometry);
    if (!lines.length) continue;
    stats.lineFeatureCount++;
    let intersectsRegion = false;
    for (const line of lines) {
      if (!Array.isArray(line) || line.length < 2) { stats.degenerateLineCount++; continue; }
      let validVertices = 0;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (!Array.isArray(c) || !Number.isFinite(c[0]) || !Number.isFinite(c[1]) || c[0] < -180 || c[0] > 180 || c[1] < -90 || c[1] > 90) {
          stats.invalidCoordinateCount++; continue;
        }
        validVertices++; stats.coordinateCount++;
        minLon = Math.min(minLon, c[0]); maxLon = Math.max(maxLon, c[0]);
        minLat = Math.min(minLat, c[1]); maxLat = Math.max(maxLat, c[1]);
        if (c[0] >= STUDY_BBOX.minLon && c[0] <= STUDY_BBOX.maxLon && c[1] >= STUDY_BBOX.minLat && c[1] <= STUDY_BBOX.maxLat) intersectsRegion = true;
        if (i && Array.isArray(line[i - 1]) && line[i - 1][0] === c[0] && line[i - 1][1] === c[1]) stats.duplicateAdjacentVertexCount++;
      }
      if (validVertices < 2) stats.degenerateLineCount++;
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1], b = line[i];
        if (!Array.isArray(a) || !Array.isArray(b) || !Number.isFinite(a[0]) || !Number.isFinite(a[1]) || !Number.isFinite(b[0]) || !Number.isFinite(b[1])) continue;
        if (Math.max(a[0], b[0]) < STUDY_BBOX.minLon || Math.min(a[0], b[0]) > STUDY_BBOX.maxLon || Math.max(a[1], b[1]) < STUDY_BBOX.minLat || Math.min(a[1], b[1]) > STUDY_BBOX.maxLat) continue;
        regionSegments.push({ a, b, name, type, activity });
        intersectsRegion = true;
      }
    }
    if (intersectsRegion) {
      stats.regionFeatureCount++;
      stats.regionLineCount += lines.length;
      stats.regionNames[name || '(adsız)'] = (stats.regionNames[name || '(adsız)'] || 0) + 1;
      regionFeatures.push({ name, type, activity });
    }
  }
  stats.bounds = Number.isFinite(minLon) ? { minLon, minLat, maxLon, maxLat } : null;
  return { stats, regionSegments, regionFeatures };
}

export function buildReport(collection, events, sourceBytes) {
  const { stats, regionSegments, regionFeatures } = validateFeatureCollection(collection);
  const candidates = (events || []).filter(e => STUDY_PROVINCES.has(String(e.province || '').trim()) &&
    Number.isFinite(Number(e.latitude)) && Number.isFinite(Number(e.longitude)) &&
    Number(e.longitude) >= STUDY_BBOX.minLon && Number(e.longitude) <= STUDY_BBOX.maxLon &&
    Number(e.latitude) >= STUDY_BBOX.minLat && Number(e.latitude) <= STUDY_BBOX.maxLat);
  const nearest = candidates.map(event => {
    const point = { lat: Number(event.latitude), lon: Number(event.longitude) };
    let best = null;
    for (const seg of regionSegments) {
      const distanceKm = pointToSegmentKm(point, seg.a, seg.b);
      if (!best || distanceKm < best.distanceKm) best = { distanceKm, faultName: seg.name, faultType: seg.type, activity: seg.activity };
    }
    return { eventId: String(event.eventId || event.id || ''), province: event.province, location: event.location || '', time: event.time || '', magnitude: event.magnitude ?? null, latitude: point.lat, longitude: point.lon, nearestFault: best };
  });
  const distances = nearest.filter(x => x.nearestFault).map(x => x.nearestFault.distanceKm).sort((a,b)=>a-b);
  const percentile = p => distances.length ? distances[Math.min(distances.length - 1, Math.floor((distances.length - 1) * p))] : null;
  const within = km => nearest.filter(x => x.nearestFault && x.nearestFault.distanceKm <= km).length;
  const byProvince = {};
  for (const province of STUDY_PROVINCES) {
    const rows = nearest.filter(x => x.province === province);
    const d = rows.filter(x => x.nearestFault).map(x => x.nearestFault.distanceKm).sort((a,b)=>a-b);
    byProvince[province] = { eventCount: rows.length, within5km: rows.filter(x=>x.nearestFault&&x.nearestFault.distanceKm<=5).length, within10km: rows.filter(x=>x.nearestFault&&x.nearestFault.distanceKm<=10).length, medianNearestFaultKm: d.length ? d[Math.floor((d.length-1)*.5)] : null };
  }
  const names = Object.entries(stats.regionNames).sort((a,b)=>b[1]-a[1]).slice(0,30).map(([name,featureCount])=>({name,featureCount}));
  const topNearest = nearest.filter(x=>x.nearestFault).sort((a,b)=>a.nearestFault.distanceKm-b.nearestFault.distanceKm).slice(0,25);
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    source: { title: 'Türkiye Diri Fay Haritası 2026', institution: 'MTA Genel Müdürlüğü', url: 'https://tdfh.mta.gov.tr/', citation: 'Elmacı et al. (2026), MTA Özel Yayın Serisi-60, ISBN 978-625-8107-74-6', fileSha256: crypto.createHash('sha256').update(sourceBytes).digest('hex'), fileBytes: sourceBytes.length },
    studyArea: { provinces: [...STUDY_PROVINCES], bbox: STUDY_BBOX, eventCatalogSource: 'research-data.json; province and coordinates retained from AFAD export' },
    geometryQuality: { ...stats, regionSegmentCount: regionSegments.length, topRegionalFaultNames: names },
    eventProximity: { eventCount: nearest.length, distanceKm: { p10: percentile(.1), median: percentile(.5), p90: percentile(.9), within5km: within(5), within10km: within(10), within20km: within(20) }, byProvince, nearestEvents: topNearest },
    interpretation: {
      branchAssignment: 'not_auto_assigned',
      note: 'Bu rapor geometri bütünlüğünü ve katalog olaylarının MTA 2026 çizgilerine uzaklığını denetler. Kuzey/güney kol sınıflandırması yalnızca il sınırına veya en yakın çizgiye göre otomatik atanmaz; fay adları, segment sürekliliği ve uzman jeolojik yorum birlikte incelenmelidir.',
      limits: ['Bu veri envanter/araştırma amaçlıdır; mühendislik, parsel veya bina güvenliği kararı değildir.', 'BBOX çalışma filtresidir; il sınırı poligonu değildir.', 'MTA veri lisansı gereği ham geometri bu rapora kopyalanmaz.']
    }
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const geoPath = path.resolve(process.argv[2] || 'artifacts/TDFH_2026.geojson');
  const catalogPath = path.resolve(process.argv[3] || 'research-data.json');
  const outPath = path.resolve(process.argv[4] || 'artifacts/mta-geometry-validation.json');
  const bytes = fs.readFileSync(geoPath);
  const collection = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const report = buildReport(collection, catalog.events, bytes);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ features: report.geometryQuality.featureCount, regionalFeatures: report.geometryQuality.regionFeatureCount, regionalSegments: report.geometryQuality.regionSegmentCount, events: report.eventProximity.eventCount, medianDistanceKm: report.eventProximity.distanceKm.median, output: outPath }));
}
