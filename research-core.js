'use strict';

(function attachResearchCore(root) {
  const textValue = value => String(value == null ? '' : value).trim();
  const numberValue = value => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    const raw = textValue(value).replace(',', '.');
    if (!raw || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(raw)) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  };
  const cleanKey = value => textValue(value).toLocaleLowerCase('tr-TR')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i')
    .replace(/[^a-z0-9]/g, '');

  function parseDate(value, timeValue) {
    let raw = textValue(value);
    if (!raw && timeValue) raw = textValue(timeValue);
    if (!raw) return null;
    if (/^\d{4}[/-]\d{2}[/-]\d{2}$/.test(raw) && timeValue) raw += 'T' + textValue(timeValue);
    if (/^\d{4}\/\d{2}\/\d{2}/.test(raw)) raw = raw.replace(/\//g, '-');
    if (/^\d{2}[./-]\d{2}[./-]\d{4}/.test(raw)) {
      const m = raw.match(/^(\d{2})[./-](\d{2})[./-](\d{4})(?:[ T]+(.+))?$/);
      if (m) raw = m[3] + '-' + m[2] + '-' + m[1] + 'T' + (m[4] || '00:00:00');
    }
    if (/^\d{4}-\d{2}-\d{2}T/.test(raw) && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) raw += 'Z';
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }

  function pick(object, aliases) {
    const keys = new Map(Object.keys(object || {}).map(key => [cleanKey(key), key]));
    for (const alias of aliases) {
      const original = keys.get(cleanKey(alias));
      if (original != null && object[original] != null && textValue(object[original]) !== '') return object[original];
    }
    return null;
  }

  function normalizeEvent(row, source) {
    if (!row || typeof row !== 'object') return null;
    const latitude = numberValue(pick(row, ['latitude', 'lat', 'enlem', 'y']));
    const longitude = numberValue(pick(row, ['longitude', 'lon', 'lng', 'boylam', 'x']));
    const magnitude = numberValue(pick(row, ['magnitude', 'mag', 'buyukluk', 'magnitudo', 'ml', 'mw']));
    const depth = numberValue(pick(row, ['depth', 'depthkm', 'derinlik']));
    const dateField = pick(row, ['date', 'datetime', 'origin time', 'origin_time', 'tarih', 'tarih saat']) || pick(row, ['time']);
    const separateTime = pick(row, ['hour', 'saat', 'time', 'origin time', 'origin_time']);
    const time = parseDate(dateField, separateTime);
    if (latitude == null || longitude == null || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180 || magnitude == null || !time) return null;
    const eventId = textValue(pick(row, ['eventid', 'event id', 'id', 'event_no', 'olay no'])) || null;
    const location = textValue(pick(row, ['location', 'place', 'konum', 'yer', 'lokasyon'])) || 'Konum bilgisi yok';
    const magnitudeType = textValue(pick(row, ['type', 'magtype', 'magnitude type', 'buyukluk tipi'])) || null;
    return {
      id: eventId || [time, latitude.toFixed(4), longitude.toFixed(4), magnitude.toFixed(1)].join('|'),
      eventId, time, latitude, longitude, depth, magnitude, magnitudeType,
      location, source: textValue(source || pick(row, ['source', 'agency', 'network', 'kaynak'])) || 'Bilinmiyor',
      sources: [textValue(source || pick(row, ['source', 'agency', 'network', 'kaynak'])) || 'Bilinmiyor']
    };
  }

  function parseCsv(content, source) {
    const lines = String(content || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
    if (lines.length < 2) return [];
    const first = lines[0];
    const delimiters = [',', ';', '\t'];
    const delimiter = delimiters.sort((a, b) => first.split(b).length - first.split(a).length)[0];
    function split(line) {
      const result = []; let cell = ''; let quoted = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (quoted && line[i + 1] === '"') { cell += '"'; i++; }
          else quoted = !quoted;
        } else if (ch === delimiter && !quoted) { result.push(cell); cell = ''; }
        else cell += ch;
      }
      result.push(cell);
      return result.map(v => v.trim());
    }
    const headers = split(lines[0]);
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const values = split(lines[i]);
      const row = {};
      headers.forEach((header, index) => { row[header] = values[index] == null ? '' : values[index]; });
      const event = normalizeEvent(row, source);
      if (event) rows.push(event);
    }
    return rows;
  }

  function parseGeoJson(data, source) {
    const features = data && data.type === 'FeatureCollection' ? data.features : data && data.type === 'Feature' ? [data] : [];
    return features.map(feature => {
      const coordinates = feature && feature.geometry && feature.geometry.coordinates;
      if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
      const properties = Object.assign({}, feature.properties || {}, {
        longitude: coordinates[0], latitude: coordinates[1],
        depth: coordinates.length > 2 ? coordinates[2] : (feature.properties || {}).depth
      });
      return normalizeEvent(properties, source);
    }).filter(Boolean);
  }

  function parseJson(data, source) {
    if (data && (data.type === 'FeatureCollection' || data.type === 'Feature')) return parseGeoJson(data, source);
    const rows = Array.isArray(data) ? data : Array.isArray(data && data.events) ? data.events : Array.isArray(data && data.data) ? data.data : [];
    return rows.map(row => normalizeEvent(row, source)).filter(Boolean);
  }

  function parseXml(content, source) {
    const xml = String(content || '');
    const blocks = xml.match(/<(?:event|earthquake)\b[\s\S]*?<\/(?:event|earthquake)>/gi) || [];
    const events = [];
    for (const block of blocks) {
      const row = {};
      const tags = ['eventid', 'date', 'time', 'latitude', 'longitude', 'depth', 'magnitude', 'type', 'location'];
      for (const tag of tags) {
        const match = block.match(new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)<\\/' + tag + '>', 'i'));
        if (match) row[tag] = match[1].replace(/<[^>]+>/g, '').trim();
      }
      const event = normalizeEvent(row, source);
      if (event) events.push(event);
    }
    return events;
  }

  function parseNordic(content, source) {
    const lines = String(content || '').replace(/^\uFEFF/, '').split(/\r?\n/);
    const events = [];
    for (const line of lines) {
      if (!line || line.length < 43) continue;
      const year = Number(line.slice(1, 5));
      const month = Number(line.slice(6, 8));
      const day = Number(line.slice(8, 10));
      const hour = Number(line.slice(11, 13));
      const minute = Number(line.slice(13, 15));
      const seconds = numberValue(line.slice(16, 20));
      const latitude = numberValue(line.slice(23, 30));
      const longitude = numberValue(line.slice(30, 38));
      const depth = numberValue(line.slice(38, 43));
      const magnitude = numberValue(line.slice(56, 59));
      const lineType = line.slice(79, 80);
      const validHeader = /^\d{4}$/.test(line.slice(1, 5)) &&
        month >= 1 && month <= 12 && day >= 1 && day <= 31 &&
        hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 &&
        seconds != null && latitude != null && longitude != null &&
        (lineType === '1' || magnitude != null);
      if (!validHeader || magnitude == null) continue;
      const secondText = seconds.toFixed(1).padStart(4, '0');
      const dateText = String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0') + '-' +
        String(day).padStart(2, '0') + 'T' + String(hour).padStart(2, '0') + ':' +
        String(minute).padStart(2, '0') + ':' + secondText + 'Z';
      const event = normalizeEvent({
        date: dateText, latitude, longitude, depth, magnitude,
        type: line.slice(59, 60), location: 'AFAD S-File kaydı'
      }, source);
      if (event) events.push(event);
    }
    return events;
  }

  function parseIsf(content, source) {
    const lines = String(content || '').replace(/^\uFEFF/, '').split(/\r?\n/);
    const events = [];
    let current = null;
    let inMagnitudeBlock = false;

    function finishEvent() {
      if (!current) return;
      const preferredOrigins = current.origins.filter(origin => origin.prime);
      const origins = preferredOrigins.length ? preferredOrigins : current.origins;
      for (const origin of origins) {
        const matching = current.magnitudes.filter(magnitude => !magnitude.originId || !origin.id || magnitude.originId === origin.id);
        const candidates = matching.length ? matching : current.magnitudes;
        if (!candidates.length) continue;
        candidates.sort((a, b) => {
          const rank = value => /^mw$/i.test(value.type) ? 0 : /^mb$/i.test(value.type) ? 1 : /^ms$/i.test(value.type) ? 2 : /^ml$/i.test(value.type) ? 3 : 4;
          return rank(a.type) - rank(b.type);
        });
        const selected = candidates[0];
        const event = normalizeEvent({
          eventId: current.id,
          date: origin.date,
          latitude: origin.latitude,
          longitude: origin.longitude,
          depth: origin.depth,
          magnitude: selected.value,
          type: selected.type,
          location: current.region || 'ISF katalog kaydı'
        }, source);
        if (event) events.push(event);
        break;
      }
      current = null;
      inMagnitudeBlock = false;
    }

    for (const line of lines) {
      const title = line.match(/^Event\s+(\S+)(?:\s+(.*))?$/i);
      if (title) {
        finishEvent();
        current = { id: title[1], region: textValue(title[2]), origins: [], magnitudes: [] };
        continue;
      }
      if (!current) continue;
      if (/^\s*Origin\s+Sub-block/i.test(line)) { inMagnitudeBlock = false; continue; }
      if (/^\s*Magnitude\s+Sub-block/i.test(line)) { inMagnitudeBlock = true; continue; }
      if (/^\s*Comment\s+Sub-block/i.test(line) || /^\s*Phase\s+Block/i.test(line)) { inMagnitudeBlock = false; continue; }

      const dateText = line.slice(0, 10).trim();
      const timeText = line.slice(11, 22).trim();
      const latitude = numberValue(line.slice(36, 44));
      const longitude = numberValue(line.slice(45, 54));
      const depth = numberValue(line.slice(71, 76));
      if (/^\d{4}[/-]\d{2}[/-]\d{2}$/.test(dateText) &&
          /^\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(timeText) &&
          latitude != null && longitude != null) {
        current.origins.push({
          date: dateText.replace(/\//g, '-') + 'T' + timeText + 'Z',
          latitude, longitude, depth,
          id: line.slice(128, 136).trim() || null,
          prime: false
        });
        continue;
      }

      const trimmed = line.trim();
      if (trimmed.startsWith('(') && /PRIME/i.test(trimmed)) {
        const originId = trimmed.match(/PRIME(?:\s+ORIGIN)?\s*[:=]?\s*(\S+)?/i);
        if (originId && originId[1]) {
          const origin = current.origins.find(item => item.id === originId[1]);
          if (origin) origin.prime = true;
        } else if (current.origins.length) {
          current.origins[current.origins.length - 1].prime = true;
        }
        continue;
      }

      const magType = line.slice(0, 5).trim();
      const magValue = numberValue(line.slice(6, 10));
      if (/^(?:mb|ms|ml|mw|mbmle|msmle|md|mlv|mwb)$/i.test(magType) && magValue != null) {
        current.magnitudes.push({
          type: magType,
          value: magValue,
          originId: line.slice(30, 38).trim() || null
        });
      }
    }
    finishEvent();
    return events;
  }

  function parseFileContent(filename, content, source) {
    const name = textValue(filename).toLowerCase();
    const raw = String(content || '');
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (name.endsWith('.csv') || name.endsWith('.tsv')) return parseCsv(raw, source);
    if (name.endsWith('.json') || name.endsWith('.geojson') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try { return parseJson(JSON.parse(trimmed), source); } catch { return []; }
    }
    if (name.endsWith('.xml') || trimmed.startsWith('<?xml')) return parseXml(raw, source);
    if (name.endsWith('.isf')) return parseIsf(raw, source);
    return parseNordic(raw, source);
  }

  function mergeEvents(groups) {
    const merged = [];
    const bySourceId = new Map();
    const minuteBuckets = new Map();
    const timeBucket = event => Math.floor(Date.parse(event.time) / 60000);
    const distanceKm = (a, b) => {
      const rad = degrees => degrees * Math.PI / 180;
      const dLat = rad(b.latitude - a.latitude);
      const dLon = rad(b.longitude - a.longitude);
      const lat1 = rad(a.latitude), lat2 = rad(b.latitude);
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
      return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
    };
    function mergeInto(prior, event) {
      const sources = Array.from(new Set([...(prior.sources || [prior.source]), ...(event.sources || [event.source])]));
      const preferred = event.source === 'AFAD' ? event : prior;
      const ids = [...(prior.eventIds || []), ...(event.eventId ? [{ source: event.source, id: event.eventId }] : [])];
      const uniqueIds = ids.filter((item, index, all) => all.findIndex(other => other.source === item.source && other.id === item.id) === index);
      Object.assign(prior, preferred, {
        sources,
        source: sources.join(' + '),
        eventIds: uniqueIds,
        eventId: prior.eventId || event.eventId || null
      });
    }

    for (const group of groups) {
      for (const rawEvent of group) {
        if (!rawEvent || !rawEvent.time) continue;
        const event = Object.assign({}, rawEvent, {
          sources: Array.from(new Set(rawEvent.sources || [rawEvent.source || 'Bilinmiyor'])),
          eventIds: rawEvent.eventId ? [{ source: rawEvent.source || 'Bilinmiyor', id: rawEvent.eventId }] : []
        });
        const source = event.source || 'Bilinmiyor';
        const sourceKey = event.eventId ? source + ':' + event.eventId : null;
        let prior = sourceKey ? bySourceId.get(sourceKey) : null;

        if (!prior) {
          const bucket = timeBucket(event);
          const candidates = [];
          for (const offset of [-1, 0, 1]) {
            const list = minuteBuckets.get(bucket + offset);
            if (list) candidates.push(...list);
          }
          const eventSources = new Set(event.sources);
          prior = candidates.find(candidate => {
            const distinctSource = !(candidate.sources || [candidate.source]).some(name => eventSources.has(name));
            const deltaSeconds = Math.abs(Date.parse(candidate.time) - Date.parse(event.time)) / 1000;
            const magnitudeDelta = Math.abs(candidate.magnitude - event.magnitude);
            return distinctSource && deltaSeconds <= 60 && distanceKm(candidate, event) <= 15 && magnitudeDelta <= 0.35;
          }) || null;
        }

        if (prior) {
          mergeInto(prior, event);
          if (sourceKey) bySourceId.set(sourceKey, prior);
        } else {
          merged.push(event);
          const bucket = timeBucket(event);
          if (!minuteBuckets.has(bucket)) minuteBuckets.set(bucket, []);
          minuteBuckets.get(bucket).push(event);
          if (sourceKey) bySourceId.set(sourceKey, event);
        }
      }
    }

    return merged.sort((a, b) => a.time.localeCompare(b.time));
  }

  function dateInRange(event, from, to) {
    const time = Date.parse(event.time);
    return Number.isFinite(time) && time >= Date.parse(from + 'T00:00:00Z') &&
      time <= Date.parse(to + 'T23:59:59.999Z');
  }

  function insideBox(event, box) {
    if (!box || ![box.minLat, box.maxLat, box.minLon, box.maxLon].every(Number.isFinite)) return false;
    return event.latitude >= box.minLat && event.latitude <= box.maxLat &&
      event.longitude >= box.minLon && event.longitude <= box.maxLon;
  }

  function classifyEvent(event, northBox, southBox) {
    const north = insideBox(event, northBox);
    const south = insideBox(event, southBox);
    if (north && south) return 'overlap';
    if (north) return 'north';
    if (south) return 'south';
    return 'outside';
  }

  function median(values) {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!sorted.length) return null;
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function summarize(events) {
    const magnitudes = events.map(e => e.magnitude).filter(Number.isFinite);
    const depths = events.map(e => e.depth).filter(Number.isFinite);
    const mean = magnitudes.length ? magnitudes.reduce((a, b) => a + b, 0) / magnitudes.length : null;
    const minMag = magnitudes.length ? Math.min(...magnitudes) : null;
    const maxMag = magnitudes.length ? Math.max(...magnitudes) : null;
    return {
      count: events.length, meanMagnitude: mean, minMagnitude: minMag, maxMagnitude: maxMag,
      medianDepth: median(depths), depthCount: depths.length,
      firstTime: events.length ? events[0].time : null,
      lastTime: events.length ? events[events.length - 1].time : null
    };
  }

  function boxAreaKm2(box) {
    if (!box || ![box.minLat, box.maxLat, box.minLon, box.maxLon].every(Number.isFinite)) return null;
    const radius = 6371.0088;
    const rad = value => value * Math.PI / 180;
    const width = rad(box.maxLon - box.minLon);
    const height = Math.sin(rad(box.maxLat)) - Math.sin(rad(box.minLat));
    const area = radius * radius * width * height;
    return Number.isFinite(area) && area > 0 ? area : null;
  }

  function annualizedDensity(events, box, from, to) {
    const area = boxAreaKm2(box);
    const start = Date.parse(from + 'T00:00:00Z');
    const end = Date.parse(to + 'T23:59:59.999Z');
    const years = (end - start + 1) / (365.25 * 86400000);
    if (!area || !Number.isFinite(years) || years <= 0) return null;
    return events.length / (area / 1000) / years;
  }

  function yearlyCounts(events, fromYear, toYear) {
    const result = [];
    for (let year = fromYear; year <= toYear; year++) {
      result.push({ year, count: events.filter(e => new Date(e.time).getUTCFullYear() === year).length });
    }
    return result;
  }

  function magnitudeBins(events) {
    const bins = [
      { label: '2.0–2.9', min: 2, max: 3 }, { label: '3.0–3.9', min: 3, max: 4 },
      { label: '4.0–4.9', min: 4, max: 5 }, { label: '5.0–5.9', min: 5, max: 6 },
      { label: '6.0+', min: 6, max: Infinity }
    ];
    return bins.map(bin => ({
      label: bin.label,
      count: events.filter(e => e.magnitude >= bin.min && e.magnitude < bin.max).length
    }));
  }

  function exploratoryBValue(events, completenessMagnitude) {
    const sample = events.filter(e => e.magnitude >= completenessMagnitude).map(e => e.magnitude);
    if (sample.length < 50) return { value: null, sampleCount: sample.length, reason: 'En az 50 olay gerekli; ayrıca katalog tamlık büyüklüğü doğrulanmalı.' };
    const mean = sample.reduce((sum, value) => sum + value, 0) / sample.length;
    const denominator = mean - (completenessMagnitude - 0.05);
    if (!(denominator > 0)) return { value: null, sampleCount: sample.length, reason: 'Örneklem dağılımı geçerli bir b-değeri vermiyor.' };
    return { value: Math.log10(Math.E) / denominator, sampleCount: sample.length, reason: 'Ön keşif tahmini; Mc ve katalog homojenliği doğrulanmadan bilimsel sonuç değildir.' };
  }

  const api = {
    normalizeEvent, parseCsv, parseJson, parseGeoJson, parseXml, parseNordic, parseIsf,
    parseFileContent, mergeEvents, dateInRange, insideBox, classifyEvent, summarize,
    boxAreaKm2, annualizedDensity, yearlyCounts, magnitudeBins, exploratoryBValue
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MarmaraResearchCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
