'use strict';
(() => {
  const root = document.getElementById('regionalObservatory');
  if (!root) return;

  const $ = selector => root.querySelector(selector);
  const state = { stations: [], selectedId: null, map: null, layer: null, socket: null, reconnectDelay: 2000, reconnectTimer: null, pollTimer: null, lastHealthAt: null };
  const buffers = new Map();
  const labels = {
    live: ['CANLI ÖRNEK', 'status-live'],
    delayed: ['GECİKMELİ', 'status-delayed'],
    stale: ['ESKİ VERİ', 'status-stale'],
    offline: ['AKIŞ DURDU', 'status-offline'],
    'awaiting-data': ['VERİ BEKLENİYOR', 'status-waiting'],
    'clock-skew': ['SAAT UYUMSUZLUĞU', 'status-error'],
    'invalid-time': ['ZAMAN GEÇERSİZ', 'status-error']
  };
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const fmtTime = value => {
    const date = new Date(Number(value));
    return Number.isFinite(date.getTime()) ? date.toLocaleString('tr-TR', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit', second:'2-digit' }) : 'Henüz örnek yok';
  };
  const fmtMs = value => Number.isFinite(Number(value)) ? (Number(value) < 1000 ? Math.round(Number(value)) + ' ms' : (Number(value) / 1000).toFixed(2) + ' sn') : '—';

  function setTransport(source) {
    const node = $('#regionalTransport');
    if (!node) return;
    if (source?.handshakeReady) {
      node.textContent = source?.transportConnected ? 'SeedLink el sıkışması tamam' : 'SeedLink oturumu kapalı';
      node.className = 'regional-transport ' + (source?.transportConnected ? 'transport-ok' : 'transport-warn');
    } else if (source?.transportConnected) {
      node.textContent = 'Sunucuya bağlandı · istasyon aboneliği bekleniyor';
      node.className = 'regional-transport transport-warn';
    } else {
      node.textContent = 'SeedLink taşıma bağlantısı yok';
      node.className = 'regional-transport transport-off';
    }
    $('#regionalTransportDetail').textContent = [source?.provider, source?.endpointHost, source?.lastError || 'Bağlantı, istasyon aboneliği ve gerçek örnek akışı ayrı doğrulanır.'].filter(Boolean).join(' · ');
  }

  function statusMarkup(station) {
    const [label, css] = labels[station.status] || labels['awaiting-data'];
    return '<span class="regional-status ' + css + '"><i></i>' + label + '</span>';
  }

  function renderSummary(payload) {
    const summary = payload.summary || {};
    $('#regionalLiveCount').textContent = String(summary.liveStationCount ?? 0);
    $('#regionalMeasuredCount').textContent = String(summary.measuredStationCount ?? 0);
    $('#regionalHandshake').textContent = payload.source?.handshakeReady ? 'Hazır' : 'Bekleniyor';
    $('#regionalUpdated').textContent = 'Kontrol: ' + new Date(payload.updatedAt || Date.now()).toLocaleTimeString('tr-TR', { hour:'2-digit', minute:'2-digit', second:'2-digit' });
    setTransport(payload.source);
  }

  function renderStations() {
    const list = $('#regionalStationList');
    list.innerHTML = state.stations.map(station => {
      const selected = station.id === state.selectedId;
      const [label] = labels[station.status] || labels['awaiting-data'];
      const sampleRateText = station.sampleRate ? Number(station.sampleRate) + ' Hz ölçüldü' : Number(station.expectedSampleRate) + ' Hz envanter değeri';
      const latency = station.upstreamLatencyMs == null ? 'Upstream —' : 'Upstream ' + fmtMs(station.upstreamLatencyMs);
      const age = station.dataAgeMs == null ? 'Örnek zamanı bekleniyor' : 'Veri yaşı ' + fmtMs(station.dataAgeMs);
      const rawAge = station.rawDataAgeMs == null ? 'Ham paket yok' : 'Ham paket ' + fmtMs(station.rawDataAgeMs);
      return '<button type="button" class="regional-station-card ' + (selected ? 'is-selected' : '') + '" data-station-id="' + escapeHtml(station.id) + '">' +
        '<span class="regional-station-top"><b>' + escapeHtml(station.code) + '</b>' + statusMarkup(station) + '</span>' +
        '<strong>' + escapeHtml(station.name) + '</strong><small>' + escapeHtml(station.province) + ' · ' + escapeHtml(station.tier === 'anchor' ? 'Ana istasyon' : 'Bölgesel istasyon') + '</small>' +
        '<span class="regional-station-meta"><i>' + escapeHtml(sampleRateText) + '</i><i>' + escapeHtml(latency) + '</i><i>' + escapeHtml(age) + '</i><i>' + escapeHtml(rawAge) + '</i></span></button>';
    }).join('');
    list.querySelectorAll('[data-station-id]').forEach(button => button.addEventListener('click', () => selectStation(button.dataset.stationId)));
    renderSelected();
  }

  function initMap() {
    const node = $('#regionalStationMap');
    if (!node || !window.L) {
      if (node) node.innerHTML = '<div class="regional-map-fallback">Harita servisi yüklenemedi. İstasyon koordinatları aşağıdaki listede görüntülenebilir.</div>';
      return;
    }
    state.map = L.map(node, { preferCanvas:true, scrollWheelZoom:false, zoomControl:true, fadeAnimation:false, zoomAnimation:false }).setView([40.66, 31.17], 8);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom:17, attribution:'© OpenStreetMap' }).addTo(state.map);
    state.layer = L.layerGroup().addTo(state.map);
  }

  function renderMap() {
    if (!state.layer || !state.map) return;
    state.layer.clearLayers();
    state.stations.forEach(station => {
      const color = station.status === 'live' ? '#54e0b6' : station.status === 'delayed' ? '#e8b86f' : '#8598aa';
      const marker = L.circleMarker([station.latitude, station.longitude], {
        radius: station.tier === 'anchor' ? 8 : 6,
        color, weight:2, fillColor:color, fillOpacity:.28
      }).bindTooltip(escapeHtml(station.code) + ' · ' + escapeHtml(station.province), { direction:'top' });
      marker.on('click', () => selectStation(station.id));
      marker.addTo(state.layer);
    });
  }

  function selectStation(id) {
    if (!state.stations.some(station => station.id === id)) return;
    state.selectedId = id;
    renderStations();
    const station = state.stations.find(item => item.id === id);
    if (state.map) state.map.setView([station.latitude, station.longitude], Math.max(9, state.map.getZoom()), { animate:false });
  }

  function drawWaveform() {
    const canvas = $('#regionalWaveform');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.strokeStyle = 'rgba(132,158,180,.12)';
    ctx.lineWidth = 1;
    for (let i=1;i<5;i++) {
      const y = rect.height * i / 5;
      ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(rect.width,y); ctx.stroke();
    }
    const points = buffers.get(state.selectedId) || [];
    if (!points.length) {
      $('#regionalWaveformEmpty').hidden = false;
      return;
    }
    $('#regionalWaveformEmpty').hidden = true;
    const max = Math.max(0.00001, ...points.map(value => Math.abs(value)));
    const mid = rect.height / 2;
    const amp = rect.height * .42 / max;
    ctx.beginPath();
    points.forEach((value, index) => {
      const x = points.length === 1 ? 0 : index * rect.width / (points.length - 1);
      const y = mid - value * amp;
      if (index === 0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
    });
    ctx.strokeStyle = '#64dec0';
    ctx.lineWidth = 1.4;
    ctx.lineJoin = 'round';
    ctx.stroke();
    $('#regionalWaveformScale').textContent = '±' + max.toExponential(2) + ' g';
  }

  function renderSelected() {
    const station = state.stations.find(item => item.id === state.selectedId);
    if (!station) return;
    $('#regionalSelectedName').textContent = station.name + ' · ' + station.id;
    $('#regionalSelectedStatus').innerHTML = statusMarkup(station);
    $('#regionalSampleRate').textContent = station.sampleRate ? Number(station.sampleRate) + ' Hz' : '—';
    $('#regionalSampleTime').textContent = fmtTime(station.lastSampleAt);
    $('#regionalDataAge').textContent = fmtMs(station.dataAgeMs);
    $('#regionalUpstreamLatency').textContent = fmtMs(station.upstreamLatencyMs);
    $('#regionalProcessingTime').textContent = fmtMs(station.processingMs);
    $('#regionalGapCount').textContent = station.continuityGapCount ? String(station.continuityGapCount) : '0';
    $('#regionalCalibration').textContent = buffers.has(station.id) ? 'Kalibre edilmiş SeedLink dalgası alındı' : station.rawPacketCount > 0 ? 'Ham SeedLink paketi geliyor; alet yanıtı / kalibrasyon işlemi bekleniyor.' : 'Gerçek dalga paketi bekleniyor';
    drawWaveform();
  }

  async function refreshHealth() {
    if (document.hidden || root.closest('.view')?.hidden) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6500);
    try {
      const response = await fetch('/regional-stations', { cache:'no-store', signal:controller.signal, headers:{ accept:'application/json' } });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const payload = await response.json();
      if (!Array.isArray(payload.stations)) throw new Error('İstasyon listesi alınamadı.');
      state.stations = payload.stations;
      if (!state.selectedId || !state.stations.some(station => station.id === state.selectedId)) state.selectedId = state.stations[0]?.id || null;
      state.lastHealthAt = Date.now();
      renderSummary(payload);
      renderStations();
      renderMap();
      $('#regionalHealthMessage').textContent = payload.source?.lastError || payload.note || 'Envanter ve gerçek veri akışı ayrı izleniyor.';
    } catch (error) {
      $('#regionalTransport').textContent = 'İstasyon durumu alınamadı';
      $('#regionalTransport').className = 'regional-transport transport-off';
      $('#regionalHealthMessage').textContent = 'Sunucu durum isteği başarısız: ' + (error?.message || error);
    } finally {
      clearTimeout(timeout);
    }
  }

  function handleWaveform(message) {
    if (!message || message.type !== 'waveform' || message.source !== 'seedlink' ||
        message.delayed === true || message.realtime === false || message.unit !== 'g' ||
        message.calibrated !== true || message.responseCorrected !== true ||
        !Array.isArray(message.samples) || !Number.isFinite(Number(message.sampleRate))) return;
    let stationId = '';
    if (typeof message.station === 'string') stationId = message.station;
    else if (message.station && message.station.network && message.station.code) stationId = message.station.network + '.' + message.station.code;
    if (!state.stations.some(station => station.id === stationId)) return;
    const samples = message.samples.map(Number).filter(Number.isFinite);
    if (!samples.length) return;
    const buffer = buffers.get(stationId) || [];
    buffer.push(...samples);
    if (buffer.length > 1800) buffer.splice(0, buffer.length - 1800);
    buffers.set(stationId, buffer);
    const sampleEndAt = Number(message.timestamp) + (samples.length - 1) * 1000 / Number(message.sampleRate);
    const station = state.stations.find(item => item.id === stationId);
    station.sampleRate = Number(message.sampleRate);
    station.lastSampleAt = sampleEndAt;
    station.dataAgeMs = Math.max(0, Date.now() - sampleEndAt);
    station.status = station.dataAgeMs <= 5000 ? 'live' : station.dataAgeMs <= 30000 ? 'delayed' : 'stale';
    renderStations();
    renderMap();
    if (stationId === state.selectedId) renderSelected();
  }

  function connectWaveforms() {
    if (state.socket && [WebSocket.CONNECTING, WebSocket.OPEN].includes(state.socket.readyState)) return;
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(scheme + '//' + location.host + '/ws/stations');
    state.socket = socket;
    socket.addEventListener('open', () => { state.reconnectDelay = 2000; $('#regionalSocketState').textContent = 'Tarayıcı köprüsü bağlı'; });
    socket.addEventListener('message', event => {
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'bridge_heartbeat') {
          $('#regionalSocketState').textContent = 'Tarayıcı köprüsü açık · örnek akışı ayrı denetleniyor';
          return;
        }
        if (message.type === 'status') {
          $('#regionalSocketState').textContent = message.liveStream ? 'Gerçek dalga köprüsü hazır' : 'Köprü açık · gerçek paket bekleniyor';
          return;
        }
        handleWaveform(message);
      } catch (error) {
        console.warn('[regional observatory] waveform packet parse failed', error);
      }
    });
    socket.addEventListener('close', () => {
      $('#regionalSocketState').textContent = 'Dalga bağlantısı yeniden deneniyor';
      scheduleReconnect();
    });
    socket.addEventListener('error', () => {
      $('#regionalSocketState').textContent = 'Dalga bağlantısı kullanılamıyor';
      try { socket.close(); } catch {}
    });
  }

  function scheduleReconnect() {
    if (state.reconnectTimer) return;
    const delay = state.reconnectDelay;
    state.reconnectDelay = Math.min(30000, Math.round(state.reconnectDelay * 1.8));
    state.reconnectTimer = setTimeout(() => { state.reconnectTimer = null; if (!document.hidden) connectWaveforms(); }, delay);
  }

  window.MarmaraPulseRegionalResize = () => {
    if (!state.map && window.L) initMap();
    if (state.map) state.map.invalidateSize({ animate:false });
    renderMap(); drawWaveform();
    if (!root.closest('.view')?.hidden) refreshHealth().finally(connectWaveforms);
  };

  function start() {
    if (!state.pollTimer) state.pollTimer = setInterval(refreshHealth, 5000);
    if (!root.closest('.view')?.hidden) {
      if (window.L) initMap();
      refreshHealth().finally(connectWaveforms);
    }
    window.addEventListener('resize', drawWaveform, { passive:true });
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !root.closest('.view')?.hidden) {
      refreshHealth().finally(connectWaveforms);
      if (state.map) setTimeout(() => state.map.invalidateSize(), 120);
    }
  });
  start();
})();
