(function () {
  'use strict';
  const core = window.MarmaraResearchCore;
  const $ = id => document.getElementById(id);
  if (!core) return;

  const state = {
    archive: { meta: {}, events: [] },
    filtered: [], north: [], south: [], overlap: [], outside: [],
    northBox: null, southBox: null, map: null, markers: null, bounds: null,
    playTimer: null, playing: false
  };
  const settingsKey = 'marmara-pulse-research-selection-v1';

  function validBox(value) {
    if (!value || typeof value !== 'object') return null;
    const box = {
      minLat: Number(value.minLat), maxLat: Number(value.maxLat),
      minLon: Number(value.minLon), maxLon: Number(value.maxLon)
    };
    if (!Object.values(box).every(Number.isFinite) ||
        box.minLat < -90 || box.maxLat > 90 || box.minLon < -180 || box.maxLon > 180 ||
        box.minLat >= box.maxLat || box.minLon >= box.maxLon) return null;
    return box;
  }

  function loadSettings() {
    try {
      const settings = JSON.parse(localStorage.getItem(settingsKey) || '{}');
      if (['compare', 'north', 'south'].includes(settings.regionChoice)) $('regionChoice').value = settings.regionChoice;
    } catch (_) {}
  }

  function saveSettings() {
    try { localStorage.setItem(settingsKey, JSON.stringify({ regionChoice: $('regionChoice').value })); } catch (_) {}
  }

  function resolveStudyAreas() {
    const configured = state.archive.meta && state.archive.meta.studyAreas || {};
    const choice = $('regionChoice').value;
    state.northBox = choice === 'south' ? null : validBox(configured.north && configured.north.bounds);
    state.southBox = choice === 'north' ? null : validBox(configured.south && configured.south.bounds);
    return {
      northReady: choice !== 'south' && Boolean(state.northBox),
      southReady: choice !== 'north' && Boolean(state.southBox)
    };
  }

  function setArchiveState(kind, title, message, count) {
    const banner = $('archiveBanner');
    banner.classList.remove('ready', 'error');
    if (kind) banner.classList.add(kind);
    $('archiveTitle').textContent = title;
    $('archiveMessage').textContent = message;
    $('archiveCount').textContent = count;
  }

  async function loadArchive() {
    try {
      const response = await fetch('/research-data.json?v=1', { cache: 'no-store' });
      if (!response.ok) throw new Error('Arşiv dosyası HTTP ' + response.status);
      const archive = await response.json();
      if (!archive || !Array.isArray(archive.events)) throw new Error('Arşiv biçimi beklenen yapıda değil.');
      state.archive = archive;
      if (!archive.events.length) {
        setArchiveState('', 'Hazır araştırma veri paketi henüz yayımlanmadı',
          'Kullanıcı dosya yüklemez. AFAD ve Kandilli katalogları proje ekibi tarafından hazırlanıp uygulamanın içine eklenecek; hazır paket yayımlandığında buradan seçilebilecek.',
          'Paket bekleniyor');
        $('catalogPackage').disabled = true;
        $('packageState').classList.remove('ready');
        $('packageState').querySelector('span:last-child').textContent =
          '2011–2026 KAF Marmara arşivi henüz uygulamaya eklenmedi. Son kullanıcıdan dosya istenmez.';
      } else {
        setArchiveState('ready', 'Hazır araştırma arşivi yüklendi',
          'Bu katalog paketi uygulama tarafından sunulur. Dosyalar son kullanıcıdan istenmez; kaynak ve sürüm bilgileri arşivle birlikte tutulur.',
          Number(archive.meta && archive.meta.recordCount || archive.events.length).toLocaleString('tr-TR') + ' kayıt');
        $('catalogPackage').disabled = false;
        $('packageState').classList.add('ready');
        $('packageState').querySelector('span:last-child').textContent =
          'Uygulamadaki hazır katalog paketi kullanılabilir. Bölgeyi ve tarih aralığını seçmeniz yeterli.';
      }
      const importedAt = archive.meta && (archive.meta.importedAt || archive.meta.downloadedAt);
      $('dataStamp').textContent = importedAt ? 'İçe aktarma: ' + new Date(importedAt).toLocaleDateString('tr-TR') : 'Veri tarihi: doğrulanmadı';
      applyFilters(false);
    } catch (error) {
      setArchiveState('error', 'Araştırma arşivi okunamadı', error.message + ' Sistem katalog verisi varmış gibi davranmayacak.', 'Erişim yok');
      $('dataStamp').textContent = 'Arşiv erişilemiyor';
      applyFilters(false);
    }
  }

  function dates() {
    return { from: $('dateFrom').value || '2011-01-01', to: $('dateTo').value || '2026-12-24' };
  }

  function applyFilters(save) {
    const range = dates();
    if (range.from > range.to) {
      setArchiveState('error', 'Tarih aralığı geçersiz', 'Başlangıç tarihi bitiş tarihinden sonra olamaz.', 'Filtre hatası');
      return;
    }
    if (save !== false) saveSettings();
    const areaState = resolveStudyAreas();
    const candidates = state.archive.events
      .filter(event => event && event.magnitude >= 2.0 && core.dateInRange(event, range.from, range.to))
      .slice().sort((a, b) => a.time.localeCompare(b.time));
    state.north = []; state.south = []; state.overlap = []; state.outside = [];
    for (const event of candidates) {
      const assigned = core.classifyEvent(event, state.northBox, state.southBox);
      if (assigned === 'north') state.north.push(event);
      else if (assigned === 'south') state.south.push(event);
      else if (assigned === 'overlap') state.overlap.push(event);
      else state.outside.push(event);
    }
    const choice = $('regionChoice').value;
    state.filtered = choice === 'north' ? state.north.slice() :
      choice === 'south' ? state.south.slice() :
      state.north.concat(state.south, state.overlap).sort((a, b) => a.time.localeCompare(b.time));
    renderAll();
    $('timelineSlider').value = '100';
    updateTimeline(false);
    const missing = [];
    if (choice !== 'south' && !areaState.northReady) missing.push('kuzey kolu');
    if (choice !== 'north' && !areaState.southReady) missing.push('güney kolu');
    if (missing.length) {
      $('packageState').classList.remove('ready');
      $('packageState').querySelector('span:last-child').textContent =
        'Seçilen çalışma alanının bilimsel koordinat seti henüz arşiv paketine eklenmedi. Bu nedenle karşılaştırma sonucu üretilmiyor.';
      if (state.archive.events.length) {
        setArchiveState('', 'Araştırma alanı tanımı bekleniyor',
          missing.join(' ve ') + ' için doğrulanmış koordinat pencereleri veri paketine eklendiğinde bu seçim çalışacak.',
          state.archive.events.length.toLocaleString('tr-TR') + ' katalog kaydı');
      }
    } else if (state.archive.events.length) {
      $('packageState').classList.add('ready');
      $('packageState').querySelector('span:last-child').textContent =
        'Hazır katalog paketi ve seçilen araştırma alanları yüklendi. Dosya yüklemeniz gerekmez.';
    }
  }

  function renderAll() {
    const hasEvents = state.archive.events.length > 0;
    const hasNorth = Boolean(state.northBox), hasSouth = Boolean(state.southBox);
    $('northCount').textContent = hasNorth ? state.north.length.toLocaleString('tr-TR') : '—';
    $('southCount').textContent = hasSouth ? state.south.length.toLocaleString('tr-TR') : '—';
    const range = dates();
    const northArea = hasNorth ? core.boxAreaKm2(state.northBox) : null;
    const southArea = hasSouth ? core.boxAreaKm2(state.southBox) : null;
    const northDensity = hasNorth ? core.annualizedDensity(state.north, state.northBox, range.from, range.to) : null;
    const southDensity = hasSouth ? core.annualizedDensity(state.south, state.southBox, range.from, range.to) : null;
    $('northDensity').textContent = hasNorth ? northArea.toLocaleString('tr-TR', { maximumFractionDigits: 0 }) + ' km² · ' + northDensity.toFixed(2) + ' olay / 1.000 km² / yıl' : 'Bu seçimde incelenmiyor';
    $('southDensity').textContent = hasSouth ? southArea.toLocaleString('tr-TR', { maximumFractionDigits: 0 }) + ' km² · ' + southDensity.toFixed(2) + ' olay / 1.000 km² / yıl' : 'Bu seçimde incelenmiyor';
    $('northMean').textContent = hasNorth ? formatMean(core.summarize(state.north).meanMagnitude) : '—';
    $('southMean').textContent = hasSouth ? formatMean(core.summarize(state.south).meanMagnitude) : '—';
    $('northB').textContent = hasNorth ? formatB(core.exploratoryBValue(state.north, 2.0)) : '—';
    $('southB').textContent = hasSouth ? formatB(core.exploratoryBValue(state.south, 2.0)) : '—';
    drawYearlyChart(); drawMagnitudeChart(); drawDepthChart(); updateImpactText(); updateMap(state.filtered);
    $('mapCount').textContent = state.filtered.length.toLocaleString('tr-TR') + ' seçili katalog olayı · ' +
      state.north.length.toLocaleString('tr-TR') + ' kuzey · ' + state.south.length.toLocaleString('tr-TR') +
      ' güney · ' + state.overlap.length.toLocaleString('tr-TR') + ' ortak';
    if (!hasEvents) $('simulationExplanation').textContent =
      'Hazır 2011–2026 katalog paketi henüz uygulamaya eklenmedi. Paket yayımlandığında geçmiş olaylar tarih sırasıyla oynatılabilecek.';
  }

  function formatMean(value) { return value == null ? '—' : value.toFixed(2); }
  function formatB(result) { return result.value == null ? '—' : result.value.toFixed(2); }

  function canvasContext(id) {
    const canvas = $(id);
    if (!canvas) return null;
    const width = Math.max(300, canvas.clientWidth || 600);
    const height = Number(canvas.getAttribute('height')) || 220;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * ratio);
    canvas.height = Math.floor(height * ratio);
    canvas.style.height = height + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return { ctx, width, height };
  }

  function chartFrame(id, title) {
    const surface = canvasContext(id);
    if (!surface) return null;
    const { ctx, width, height } = surface;
    const left = 35, right = width - 12, top = 17, bottom = height - 29;
    ctx.strokeStyle = 'rgba(154,180,205,.13)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const y = top + (bottom - top) * i / 3;
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
    }
    ctx.fillStyle = '#71869d'; ctx.font = '9px system-ui';
    ctx.fillText(title, left, 10);
    return { ctx, width, height, left, right, top, bottom };
  }

  function emptyChart(id, title) {
    const c = chartFrame(id, title);
    if (!c) return;
    c.ctx.fillStyle = '#71869d';
    c.ctx.font = '11px system-ui';
    c.ctx.textAlign = 'center';
    c.ctx.fillText('Gerçek katalog verisi bekleniyor', c.width / 2, (c.top + c.bottom) / 2);
    c.ctx.textAlign = 'left';
  }

  function drawYearlyChart() {
    if ((!state.northBox && !state.southBox) || (!state.north.length && !state.south.length)) return emptyChart('yearlyChart', 'Yıllık katalog kayıtları');
    const c = chartFrame('yearlyChart', 'Yıllık deprem sayısı');
    if (!c) return;
    const range = dates(), fromYear = Number(range.from.slice(0, 4)), toYear = Number(range.to.slice(0, 4));
    const north = core.yearlyCounts(state.north, fromYear, toYear);
    const south = core.yearlyCounts(state.south, fromYear, toYear);
    const max = Math.max(1, ...north.map(x => x.count), ...south.map(x => x.count));
    const groupWidth = (c.right - c.left) / north.length;
    const barWidth = Math.max(2, Math.min(13, groupWidth * .32));
    north.forEach((entry, index) => {
      const x = c.left + index * groupWidth + groupWidth / 2;
      const hN = entry.count / max * (c.bottom - c.top);
      const hS = south[index].count / max * (c.bottom - c.top);
      c.ctx.fillStyle = '#5dd6ff'; c.ctx.fillRect(x - barWidth - 1, c.bottom - hN, barWidth, hN);
      c.ctx.fillStyle = '#c5a2ff'; c.ctx.fillRect(x + 1, c.bottom - hS, barWidth, hS);
      if (north.length <= 9 || index % 2 === 0 || index === north.length - 1) {
        c.ctx.fillStyle = '#8194a9'; c.ctx.font = '8px system-ui'; c.ctx.textAlign = 'center';
        c.ctx.fillText(String(entry.year), x, c.height - 9);
      }
    });
    c.ctx.textAlign = 'left';
  }

  function drawMagnitudeChart() {
    if ((!state.northBox && !state.southBox) || (!state.north.length && !state.south.length)) return emptyChart('magnitudeChart', 'Büyüklük sınıfları');
    const c = chartFrame('magnitudeChart', 'Deprem sayısı');
    if (!c) return;
    const n = core.magnitudeBins(state.north), s = core.magnitudeBins(state.south);
    const max = Math.max(1, ...n.map(x => x.count), ...s.map(x => x.count));
    const width = (c.right - c.left) / n.length;
    n.forEach((entry, i) => {
      const x = c.left + width * i + width / 2, bw = Math.min(15, width * .28);
      const hn = entry.count / max * (c.bottom - c.top), hs = s[i].count / max * (c.bottom - c.top);
      c.ctx.fillStyle = '#5dd6ff'; c.ctx.fillRect(x - bw - 1, c.bottom - hn, bw, hn);
      c.ctx.fillStyle = '#c5a2ff'; c.ctx.fillRect(x + 1, c.bottom - hs, bw, hs);
      c.ctx.fillStyle = '#8194a9'; c.ctx.font = '8px system-ui'; c.ctx.textAlign = 'center';
      c.ctx.fillText(entry.label, x, c.height - 9);
    });
    c.ctx.textAlign = 'left';
  }

  function drawDepthChart() {
    const available = state.north.concat(state.south).map(e => e.depth).filter(Number.isFinite);
    if ((!state.northBox && !state.southBox) || !available.length) return emptyChart('depthChart', 'Derinlik (km) · filtre uygulanmıyor');
    const c = chartFrame('depthChart', 'Derinlik dağılımı · km');
    if (!c) return;
    const bins = [{ label: '0–5', min: 0, max: 5 }, { label: '5–10', min: 5, max: 10 },
      { label: '10–20', min: 10, max: 20 }, { label: '20–35', min: 20, max: 35 },
      { label: '35–50', min: 35, max: 50 }, { label: '50+', min: 50, max: Infinity }];
    const n = bins.map(b => state.north.filter(e => Number.isFinite(e.depth) && e.depth >= b.min && e.depth < b.max).length);
    const s = bins.map(b => state.south.filter(e => Number.isFinite(e.depth) && e.depth >= b.min && e.depth < b.max).length);
    const max = Math.max(1, ...n, ...s), group = (c.right - c.left) / bins.length, bw = Math.min(13, group * .28);
    bins.forEach((b, i) => {
      const x = c.left + group * i + group / 2, hn = n[i] / max * (c.bottom - c.top), hs = s[i] / max * (c.bottom - c.top);
      c.ctx.fillStyle = '#5dd6ff'; c.ctx.fillRect(x - bw - 1, c.bottom - hn, bw, hn);
      c.ctx.fillStyle = '#c5a2ff'; c.ctx.fillRect(x + 1, c.bottom - hs, bw, hs);
      c.ctx.fillStyle = '#8194a9'; c.ctx.font = '8px system-ui'; c.ctx.textAlign = 'center'; c.ctx.fillText(b.label, x, c.height - 9);
    });
    c.ctx.textAlign = 'left';
  }

  function updateImpactText() {
    if (!state.archive.events.length) {
      $('impactText').textContent = '2011–2026 AFAD/Kandilli hazır katalog paketi henüz uygulamaya eklenmedi. Paket proje ekibi tarafından arşive konduğunda seçilen dönem ve çalışma alanı için deprem yoğunluğu, büyüklük dağılımı ve yerleşimlere uzaklıklar açıklanacaktır. Kullanıcı dosya yüklemeyecektir.';
      return;
    }
    const choice = $('regionChoice').value;
    if ((choice !== 'south' && !state.northBox) || (choice !== 'north' && !state.southBox)) {
      $('impactText').textContent = 'Seçilen araştırma alanının bilimsel olarak doğrulanmış koordinat tanımı hazır arşivde henüz bulunmuyor. Fay geometrisi ve kaynak metaverisi onaylandığında analiz açılacak; doğrulanmamış koordinatlarla sonuç üretilmeyecek.';
      return;
    }
    if (choice === 'north') {
      $('impactText').textContent = 'Seçili tarih aralığında KAF Marmara kuzey kolu çalışma alanında ' +
        state.north.length.toLocaleString('tr-TR') + ' katalog olayı sınıflandırıldı. Bu sayı yalnızca katalog gözlemidir. İnsanların maruziyeti ve olası hasar için yer hareketi, nüfus, zemin ve bina verileri ayrıca gereklidir.';
      return;
    }
    if (choice === 'south') {
      $('impactText').textContent = 'Seçili tarih aralığında KAF Marmara güney kolu çalışma alanında ' +
        state.south.length.toLocaleString('tr-TR') + ' katalog olayı sınıflandırıldı. Bu sayı yalnızca katalog gözlemidir. İnsanların maruziyeti ve olası hasar için yer hareketi, nüfus, zemin ve bina verileri ayrıca gereklidir.';
      return;
    }
    $('impactText').textContent = 'Seçili tarih aralığında kuzey kolu çalışma alanında ' + state.north.length.toLocaleString('tr-TR') +
      ', güney kolu çalışma alanında ' + state.south.length.toLocaleString('tr-TR') + ' katalog olayı sınıflandırıldı. ' +
      state.overlap.length.toLocaleString('tr-TR') + ' olay çalışma alanlarının ortak bölümünde bulunduğu için iki tarafa birden yazılmadı. Bu sayılar yalnızca katalog gözlemidir. İnsanların maruziyeti ve olası hasar için yer hareketi, nüfus, zemin ve bina verileri ayrıca gereklidir.';
  }

  function initMap() {
    const host = $('researchMap');
    if (!host) return;
    if (!window.L) {
      host.innerHTML = '<div class="map-empty">Harita kütüphanesi yüklenemedi. Grafik ve katalog analizleri haritadan bağımsız çalışmaya devam eder.</div>';
      return;
    }
    state.map = L.map(host, { zoomControl: true, preferCanvas: true }).setView([40.45, 28.8], 7);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, attribution: '&copy; OpenStreetMap'
    }).addTo(state.map);
    state.markers = L.layerGroup().addTo(state.map);
    setTimeout(() => state.map && state.map.invalidateSize(), 200);
  }

  function updateMap(events) {
    if (!state.map || !state.markers) return;
    state.markers.clearLayers();
    const eligible = events.filter(event => {
      const branch = core.classifyEvent(event, state.northBox, state.southBox);
      return branch === 'north' || branch === 'south' || branch === 'overlap';
    });
    const draw = eligible.length > 2500 ? eligible.filter((_, index) => index % Math.ceil(eligible.length / 2500) === 0) : eligible;
    if (state.northBox) {
      L.rectangle([[state.northBox.minLat, state.northBox.minLon], [state.northBox.maxLat, state.northBox.maxLon]],
        { color: '#5dd6ff', weight: 1, fillOpacity: 0.025, dashArray: '6 6' }).addTo(state.markers);
    }
    if (state.southBox) {
      L.rectangle([[state.southBox.minLat, state.southBox.minLon], [state.southBox.maxLat, state.southBox.maxLon]],
        { color: '#c5a2ff', weight: 1, fillOpacity: 0.025, dashArray: '6 6' }).addTo(state.markers);
    }
    for (const event of draw) {
      const branch = core.classifyEvent(event, state.northBox, state.southBox);
      const color = branch === 'north' ? '#5dd6ff' : branch === 'south' ? '#c5a2ff' : '#e6bb71';
      const marker = L.circleMarker([event.latitude, event.longitude], {
        radius: Math.max(3, Math.min(8, 2.5 + (event.magnitude - 2) * 1.1)),
        color, fillColor: color, fillOpacity: .72, weight: 1
      });
      marker.bindPopup('<b>M ' + event.magnitude.toFixed(1) + '</b><br>' +
        new Date(event.time).toLocaleString('tr-TR') + '<br>' + escapeHtml(event.location) +
        '<br>Derinlik: ' + (event.depth == null ? 'kayıt yok' : event.depth + ' km') +
        '<br>Kaynak: ' + escapeHtml((event.sources || [event.source]).join(' + ')));
      marker.addTo(state.markers);
    }
    if (state.northBox || state.southBox) {
      const points = [];
      for (const box of [state.northBox, state.southBox]) if (box) points.push([box.minLat, box.minLon], [box.maxLat, box.maxLon]);
      if (points.length) state.map.fitBounds(points, { padding: [20, 20], maxZoom: 8 });
    }
  }

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function updateTimeline(updateMapToo) {
    const ratio = Number($('timelineSlider').value) / 100;
    const range = dates();
    const start = Date.parse(range.from + 'T00:00:00Z');
    const end = Date.parse(range.to + 'T23:59:59.999Z');
    const cutoff = start + (end - start) * ratio;
    const visible = state.filtered.filter(event => Date.parse(event.time) <= cutoff);
    const simulatedDate = new Date(cutoff);
    $('simulationDate').textContent = simulatedDate.toLocaleDateString('tr-TR');
    $('simulationCount').textContent = visible.length.toLocaleString('tr-TR') + ' olay gösteriliyor';
    const latest = visible.length ? visible[visible.length - 1] : null;
    $('simulationExplanation').textContent = latest ?
      'Zaman çizelgesinde ' + new Date(latest.time).toLocaleString('tr-TR') + ' tarihine kadar ' +
      visible.length.toLocaleString('tr-TR') + ' katalog olayı gösteriliyor. Bu, geçmiş kayıtların oynatımıdır; öngörü veya erken uyarı değildir.' :
      'Bu tarihe kadar seçili koordinat pencerelerinde M≥2.0 katalog kaydı bulunmuyor veya veri arşivi henüz yüklenmemiş.';
    if (updateMapToo !== false) updateMap(visible);
  }

  function stopPlayback() {
    if (state.playTimer) clearInterval(state.playTimer);
    state.playTimer = null;
    state.playing = false;
    $('playTimeline').textContent = '▶ Oynat';
  }

  function togglePlayback() {
    if (state.playing) { stopPlayback(); return; }
    if (!state.filtered.length) {
      $('simulationExplanation').textContent = 'Oynatılacak gerçek katalog kaydı bulunmuyor.';
      return;
    }
    state.playing = true;
    $('playTimeline').textContent = 'Ⅱ Duraklat';
    const delay = () => Number($('playSpeed').value) || 1200;
    state.playTimer = setInterval(() => {
      const slider = $('timelineSlider');
      const next = Number(slider.value) + 1;
      if (next >= 100) { slider.value = '100'; updateTimeline(); stopPlayback(); }
      else { slider.value = String(next); updateTimeline(); }
    }, delay());
  }

  function resetAll() {
    stopPlayback();
    $('dateFrom').value = '2011-01-01';
    $('dateTo').value = '2026-12-24';
    for (const prefix of ['north', 'south']) inputs[prefix].forEach(id => { $(id).value = ''; });
    try { localStorage.removeItem(settingsKey); } catch (_) {}
    applyFilters(false);
  }

  $('applyFilters').addEventListener('click', () => applyFilters(true));
  $('regionChoice').addEventListener('change', () => applyFilters(true));
  $('catalogPackage').addEventListener('change', () => applyFilters(true));
  $('resetSettings').addEventListener('click', resetAll);
  $('timelineSlider').addEventListener('input', () => { stopPlayback(); updateTimeline(); });
  $('playTimeline').addEventListener('click', togglePlayback);
  $('resetTimeline').addEventListener('click', () => { stopPlayback(); $('timelineSlider').value = '0'; updateTimeline(); });
  $('playSpeed').addEventListener('change', () => { if (state.playing) { stopPlayback(); togglePlayback(); } });
  window.addEventListener('resize', () => { drawYearlyChart(); drawMagnitudeChart(); drawDepthChart(); if (state.map) state.map.invalidateSize(); });

  loadSettings();
  initMap();
  loadArchive();
})();
