(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MarmaraGroundEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PROFILES = [
    { name: 'Örnek A — gevşek siltli kum', gw: 1, layers: [[2,6,60,1],[6,7,30,0],[10,12,20,0],[15,22,15,0],[20,28,10,0]] },
    { name: 'Örnek B — orta sıkı kum', gw: 3, layers: [[3,12,15,0],[8,18,10,0],[14,24,8,0],[20,32,5,0]] },
    { name: 'Örnek C — sert kil ve sıkı çakıl', gw: 6, layers: [[5,18,80,1],[12,35,10,0],[20,45,5,0]] },
    { name: 'Örnek D — yumuşak killi-siltli alüvyon', gw: 1.5, layers: [[4,3,70,1],[9,6,60,1],[14,10,55,1],[20,18,40,0]] },
    { name: 'Örnek E — ince alüvyon üstü kaya', gw: 1.5, layers: [[2,5,15,0],[4,10,20,0],[12,50,5,0],[20,100,0,0]] },
    { name: 'Örnek F — ayrışmış kaya', gw: 8, layers: [[3,40,10,0],[10,60,5,0],[20,100,0,0]] },
    { name: 'Örnek G — sağlam kaya', gw: 15, layers: [[1,60,5,0],[20,100,0,0]] },
    { name: 'Örnek H — yapay dolgu', gw: 2, layers: [[3,4,25,0],[8,8,20,0],[20,30,10,0]] }
  ];

  const PT = [
    ["Adapazarı (merkez)","Sakarya",40.78,30.4,0,1],["Erenler","Sakarya",40.76,30.43,0,1],
    ["Serdivan","Sakarya",40.78,30.36,0,1.5],["Arifiye","Sakarya",40.72,30.36,0,1.5],
    ["Akyazı","Sakarya",40.68,30.63,0,2],["Hendek","Sakarya",40.8,30.75,0,1.5],
    ["Karasu","Sakarya",41.1,30.69,0,1],["Kaynarca","Sakarya",41.03,30.3,0,2],
    ["Ferizli","Sakarya",40.94,30.48,0,2],["Söğütlü","Sakarya",40.91,30.39,0,2],
    ["Kocaali","Sakarya",41.05,30.85,1,2],["Sapanca","Sakarya",40.69,30.27,1,3],
    ["Geyve","Sakarya",40.51,30.3,1,4],["Pamukova","Sakarya",40.51,30.16,2,6],
    ["Taraklı","Sakarya",40.4,30.49,2,8],
    ["Düzce (merkez)","Düzce",40.84,31.16,1,2.5],["Cumayeri","Düzce",40.87,30.95,1,2.5],
    ["Gümüşova","Düzce",40.86,30.94,1,2.5],["Gölyaka","Düzce",40.77,31.0,1,2],
    ["Çilimli","Düzce",40.9,31.05,1,3],["Akçakoca","Düzce",41.09,31.12,1,3],
    ["Kaynaşlı","Düzce",40.77,31.32,2,5],["Yığılca","Düzce",40.96,31.45,2,6],
    ["Bolu (merkez)","Bolu",40.74,31.61,1,4],["Mudurnu","Bolu",40.47,31.18,2,6],
    ["Göynük","Bolu",40.4,30.79,2,6],["Seben","Bolu",40.41,31.57,2,8],
    ["Gerede","Bolu",40.8,32.2,2,6],["Mengen","Bolu",40.94,32.07,2,6],
    ["İzmit","Kocaeli",40.77,29.94,1,3],["Gölcük","Kocaeli",40.72,29.82,1,2],
    ["Karamürsel","Kocaeli",40.69,29.62,1,2],["Kandıra","Kocaeli",41.07,30.15,2,5],
    ["Bilecik (merkez)","Bilecik",40.14,29.98,2,7],["Osmaneli","Bilecik",40.36,30.0,1,4],
    ["Gölpazarı","Bilecik",40.28,30.31,2,6]
  ];

  const LPI_CLASSES = [
    { name: 'Çok düşük', color: '#2e7d4f', max: 0 },
    { name: 'Düşük', color: '#8a7a12', max: 5 },
    { name: 'Yüksek', color: '#c4601a', max: 15 },
    { name: 'Çok yüksek', color: '#b3261e', max: Infinity }
  ];
  const DAMAGE_CLASSES = [
    { name: 'Hasar yok', color: '#2e7d4f' },
    { name: 'Hafif', color: '#8a7a12' },
    { name: 'Orta', color: '#c4601a' },
    { name: 'Ağır', color: '#b3261e' },
    { name: 'Çok ağır', color: '#7a0f0a' }
  ];
  const INTERVENTIONS = [
    { id: 'none', name: 'Önlem yok (referans)', options: {} },
    { id: 'drain', name: 'Drenaj', options: { dgw: 2 } },
    { id: 'compact', name: 'Zemin sıkıştırma (ilk 8 m)', options: { imp: 8 } },
    { id: 'raft', name: 'Radye temel', options: { dfm: 0.5 } },
    { id: 'pile', name: 'Kazıklı temel (sağlam tabakaya)', options: { Sm: 0.15, dfm: 0.3 } },
    { id: 'compact-raft', name: 'Sıkıştırma + radye', options: { imp: 8, dfm: 0.5 } }
  ];

  const finite = Number.isFinite;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const cloneLayers = layers => layers.map(layer => layer.slice());

  function validate(input) {
    const errors = [];
    const gw = Number(input.gw), mw = Number(input.mw), pga = Number(input.pga);
    const b = input.building || {};
    if (!finite(gw) || gw < 0) errors.push('Yeraltı su seviyesi 0 m veya daha büyük olmalı.');
    if (!finite(mw) || mw < 0 || mw > 10) errors.push('Mw 0 ile 10 arasında olmalı.');
    if (!finite(pga) || pga <= 0 || pga > 1) errors.push('PGA 0’dan büyük ve en fazla 1 g olmalı.');
    if (!Array.isArray(input.layers) || input.layers.length < 1) errors.push('En az bir zemin katmanı gerekli.');
    let previous = 0;
    (Array.isArray(input.layers) ? input.layers : []).forEach((layer, i) => {
      if (!Array.isArray(layer) || layer.length < 4) { errors.push((i + 1) + '. katman biçimi geçersiz.'); return; }
      const [bottom, n, fc, clay] = layer.map(Number);
      if (!finite(bottom) || bottom <= previous) errors.push((i + 1) + '. katmanın alt sınırı bir önceki katmandan büyük olmalı.');
      if (!finite(n) || n < 0) errors.push((i + 1) + '. katmanda N60 negatif olamaz.');
      if (!finite(fc) || fc < 0 || fc > 100) errors.push((i + 1) + '. katmanda ince dane yüzdesi 0–100 olmalı.');
      if (![0,1].includes(clay)) errors.push((i + 1) + '. katmanda kil değeri 0 veya 1 olmalı.');
      if (finite(bottom)) previous = bottom;
    });
    if (!(Number(b.bh) > 0)) errors.push('Bina yüksekliği 0’dan büyük olmalı.');
    if (!(Number(b.bw) > 0)) errors.push('Bina genişliği 0’dan büyük olmalı.');
    if (!finite(Number(b.df)) || Number(b.df) < 0 || Number(b.df) > 100) errors.push('Farklı oturma oranı 0–100 arasında olmalı.');
    return errors;
  }

  function correction(N, fc, effectiveStress) {
    if (!(effectiveStress > 0)) return null;
    const n = N * Math.min(1.7, Math.sqrt(100 / effectiveStress));
    let a = 0, b = 1;
    if (fc >= 35) { a = 5; b = 1.2; }
    else if (fc > 5) { a = Math.exp(1.76 - 190 / (fc * fc)); b = 0.99 + Math.pow(fc, 1.5) / 1000; }
    const c = a + b * n;
    return { n, a, b, c, Ncs: c };
  }

  function crr(N, fc, effectiveStress) {
    const corr = correction(N, fc, effectiveStress);
    if (!corr || corr.c >= 30) return null;
    const c = corr.c;
    const value = 1 / (34 - c) + c / 135 + 50 / Math.pow(10 * c + 45, 2) - 1 / 200;
    return finite(value) ? value : null;
  }

  function stresses(z, gw) {
    const sv = 18 * gw + 19.5 * (z - gw);
    const se = sv - 9.81 * (z - gw);
    return { sv, se };
  }

  function fsAt(z, layer, gw, mw, pga) {
    if (z <= gw || layer[3] === 1 || mw <= 0) return null;
    const { sv, se } = stresses(z, gw);
    if (!(se > 0)) return null;
    const resistance = crr(layer[1], layer[2], se);
    if (resistance === null) return null;
    const rd = z <= 9.15 ? 1 - 0.00765 * z : 1.174 - 0.0267 * z;
    const msf = Math.min(1.8, Math.pow(10, 2.24) / Math.pow(mw, 2.56));
    const csr = 0.65 * pga * (sv / se) * rd;
    if (!(csr > 0)) return null;
    const value = resistance * msf / csr;
    return finite(value) ? value : null;
  }

  function liquefaction(layers, gw, mw, pga) {
    const samples = [];
    const minima = layers.map(() => null);
    let top = 0, lpi = 0;
    layers.forEach((layer, index) => {
      const bottom = Math.min(layer[0], 20);
      for (let z = top + 0.05; z < bottom - 1e-9; z += 0.1) {
        const fs = fsAt(z, layer, gw, mw, pga);
        samples.push({ z, fs, layerIndex: index });
        if (fs !== null) minima[index] = minima[index] === null ? fs : Math.min(minima[index], fs);
        if (fs !== null && fs < 1) lpi += (1 - fs) * (10 - 0.5 * z) * 0.1;
      }
      top = layer[0];
    });
    const depth = Math.min(20, layers.length ? layers[layers.length - 1][0] : 0);
    return { samples, minima, lpi, depth };
  }

  function settle(layers, gw, mw, pga, z0 = 0) {
    let top = 0, S = 0;
    for (const layer of layers) {
      for (let z = Math.max(top, z0) + 0.05; z < Math.min(layer[0], 20) - 1e-9; z += 0.1) {
        const F = fsAt(z, layer, gw, mw, pga);
        if (F === null || F >= 2) continue;
        const { se } = stresses(z, gw);
        if (!(se > 0)) continue;
        const corr = correction(layer[1], layer[2], se);
        if (!corr) continue;
        const N = corr.a + corr.b * corr.n;
        const M = Math.max(N, 7);
        const lim = Math.max(0, 1.859 * Math.pow(Math.max(0, 1.1 - Math.sqrt(N / 46)), 3));
        const Fa = 0.032 + 0.69 * Math.sqrt(M) - 0.13 * M;
        const gm = F <= Fa ? lim : Math.min(lim, 0.035 * (2 - F) * (1 - Fa) / (F - Fa));
        S += 1.5 * Math.exp(-0.369 * Math.sqrt(N)) * Math.min(0.08, gm) * 0.1;
      }
      top = layer[0];
    }
    return S;
  }

  function lpiClass(value) {
    if (value <= 0) return LPI_CLASSES[0];
    if (value <= 5) return LPI_CLASSES[1];
    if (value <= 15) return LPI_CLASSES[2];
    return LPI_CLASSES[3];
  }

  function assess(S, df, B, dfm = 1) {
    const diff = S * df * (dfm || 1) / 100;
    const ang = Math.atan(diff / B) * 180 / Math.PI;
    const dr = Math.min(1, Math.max(S / 0.6, ang / 2.5)) * 100;
    let index;
    if (S < 0.02 && ang < 0.2) index = 0;
    else if (S < 0.1 && ang < 0.5) index = 1;
    else if (S < 0.3 && ang < 1) index = 2;
    else if (S < 0.6 && ang < 2) index = 3;
    else index = 4;
    return { S, diff, ang, dr, class: DAMAGE_CLASSES[index] };
  }

  function calculate(input) {
    const errors = validate(input);
    if (errors.length) return { valid: false, errors, lpi: 0, lp: null, settlement: 0, assessment: null };
    const { layers, gw, mw, pga, building } = input;
    const lp = liquefaction(layers, Number(gw), Number(mw), Number(pga));
    const Sm = Number.isFinite(Number(input.Sm)) ? Number(input.Sm) : 1;
    const dfm = Number.isFinite(Number(input.dfm)) ? Number(input.dfm) : 1;
    const rawSettlement = settle(layers, Number(gw), Number(mw), Number(pga));
    const settlement = rawSettlement * Sm;
    const assessment = assess(settlement, Number(building.df), Number(building.bw), dfm);
    return {
      valid: true, errors: [], lp, lpi: lp.lpi, lpiClass: lpiClass(lp.lpi),
      rawSettlement, settlement, assessment, depth: lp.depth, gw: Number(gw),
      mw: Number(mw), pga: Number(pga), building: { ...building }, dfm, Sm
    };
  }

  function improveLayers(layers, depth) {
    const improved = [];
    let top = 0;
    for (const layer of layers) {
      const [bottom, n, fc, clay] = layer;
      if (top >= depth || clay === 1) improved.push(layer.slice());
      else if (bottom <= depth) improved.push([bottom, Math.max(n, 30), fc, clay]);
      else {
        improved.push([depth, Math.max(n, 30), fc, clay]);
        improved.push([bottom, n, fc, clay]);
      }
      top = bottom;
    }
    return improved;
  }

  function applyIntervention(input, options = {}) {
    const next = { ...input, layers: cloneLayers(input.layers), gw: Number(input.gw), Sm: 1, dfm: 1 };
    if (options.dgw) next.gw = Math.min(20, next.gw + Number(options.dgw));
    if (options.imp) next.layers = improveLayers(next.layers, Number(options.imp));
    if (options.Sm) next.Sm = Number(options.Sm);
    if (options.dfm) next.dfm = Number(options.dfm);
    return calculate(next);
  }

  function layerAt(layers, depth) {
    let top = 0;
    for (const layer of layers) {
      if (depth <= layer[0]) return layer;
      top = layer[0];
    }
    return layers[layers.length - 1] || [20, 0, 0, 0];
  }

  function avgProfile(lat, lon, points = PT) {
    const nearest = points.map(point => {
      const d = Math.max(1, Math.hypot((point[2] - lat) * 111, (point[3] - lon) * 84));
      return { point, d, weight: 1 / (d * d) };
    }).sort((a, b) => a.d - b.d).slice(0, 5);
    const total = nearest.reduce((sum, item) => sum + item.weight, 0) || 1;
    const gw = nearest.reduce((sum, item) => sum + item.point[5] * item.weight, 0) / total;
    const layers = [];
    for (let depth = 2; depth <= 20; depth += 2) {
      let n = 0, fc = 0, clay = 0;
      nearest.forEach(item => {
        const profile = PROFILES[item.point[4]];
        const layer = layerAt(profile.layers, depth);
        n += Math.min(60, layer[1]) * item.weight;
        fc += layer[2] * item.weight;
        clay += (layer[3] > 0.5 ? 1 : 0) * item.weight;
      });
      layers.push([depth, Math.min(60, n / total), fc / total, clay / total > 0.5 ? 1 : 0]);
    }
    return { name: 'Çevre ortalaması', gw, layers, neighbors: nearest.map(item => ({ name: item.point[0], distanceKm: item.d, weight: item.weight / total })) };
  }

  function profileForPoint(point) {
    const profile = PROFILES[point[4]];
    return { name: profile.name, gw: point[5], layers: cloneLayers(profile.layers), profileIndex: point[4] };
  }

  function structureWarnings(structure, result, building) {
    const items = [];
    const add = (level, title, detail) => items.push({ level, title, detail });
    const levels = { danger: 0, caution: 1, info: 2 };
    const c = Number(structure.concrete), steel = structure.steel;
    const short = Number(structure.columnShort), long = Number(structure.columnLong);
    const bars = Number(structure.bars), barDia = Number(structure.barDia);
    const stirrupDia = Number(structure.stirrupDia), spacing = Number(structure.stirrupSpacing);
    const beamW = Number(structure.beamWidth), beamH = Number(structure.beamHeight);
    const steelArea = bars * Math.PI * Math.pow(barDia / 10, 2) / 4;
    const ratio = steelArea / Math.max(1, short * long) * 100;
    if (c < 25) add('danger', 'Beton sınıfı', 'C25 altında beton: TBDY 2018 açısından uzman incelemesi gerektiren önemli bir uyarı.');
    if (steel === 'S220') add('danger', 'Donatı çeliği', 'S220 donatı kullanımı sakıncalı kabul edilerek işaretlendi.');
    else if (steel === 'S420') add('caution', 'Donatı çeliği', 'S420 seçildi. Proje, üretim belgesi ve uygulama ayrıntıları ayrıca doğrulanmalı.');
    if (short < 30) add('danger', 'Kolon boyutu', 'Kolon kısa kenarı 30 cm altında.');
    if (barDia < 14 || bars < 4) add('danger', 'Boyuna donatı', 'Boyuna donatı çapı Ø14 mm altında veya adet 4’ten az.');
    if (ratio < 1 || ratio > 4) add('danger', 'Donatı oranı', 'Hesaplanan yaklaşık boyuna donatı oranı %1–%4 aralığının dışında: %' + ratio.toFixed(2) + '.');
    if (stirrupDia < Math.max(8, barDia / 3)) add('danger', 'Etriye çapı', 'Etriye çapı max(8 mm, boyuna donatı çapının üçte biri) sınırının altında.');
    const maxSpacing = Math.min(short / 3, 15, 6 * (barDia / 10));
    if (spacing < 5 || spacing > maxSpacing) add('danger', 'Etriye aralığı', 'Etriye aralığı 5 cm ile ' + maxSpacing.toFixed(1) + ' cm aralığının dışında.');
    if (beamW < 25 || beamH < 30) add('danger', 'Kiriş kesiti', 'Kiriş genişliği 25 cm veya yüksekliği 30 cm altında.');
    if (result && result.valid && result.lp && result.lp.minima.some(v => v !== null && v < 1.1)) {
      if (structure.foundation === 'pile') {
        const riskDepth = result.lp.samples.filter(s => s.fs !== null && s.fs < 1.1).reduce((m, s) => Math.max(m, s.z), 0);
        if (Number(structure.pileDepth) <= riskDepth) add('danger', 'Kazıklı temel', 'Kazık ucu ' + riskDepth.toFixed(1) + ' m derinliğindeki riskli tabakayı geçmiyor.');
        else add('caution', 'Kazıklı temel', 'Kazık ucu riskli tabakayı geçiyor görünüyor; gerçek taşıma tabakası sondajla doğrulanmalı.');
      } else add('danger', 'Yüzeysel temel', 'FS < 1,10 olan katman var. Yüzeysel temel için zemin etüdü ve geoteknik tasarım gerekli.');
    }
    if (result && result.depth < 20) add('caution', 'Veri derinliği', 'Örnek zemin profili 20 m derinliğe ulaşmıyor.');
    add('info', 'Ön kontrol sınırı', 'Bu maddeler TBDY 2018’in sınırlı bir özetidir; mevzuata uygunluk veya bina güvenliği belgesi değildir.');
    return items.sort((a, b) => levels[a.level] - levels[b.level]);
  }

  function regionSummary(building, mw, pga, customPoints = []) {
    const locations = PT.map(p => ({ name: p[0], province: p[1], lat: p[2], lon: p[3] }));
    customPoints.forEach(p => locations.push({ name: p.name, province: p.province || 'Özel nokta', lat: p.lat, lon: p.lon, special: true }));
    const results = locations.map(location => {
      const profile = avgProfile(location.lat, location.lon);
      const result = calculate({ layers: profile.layers, gw: profile.gw, mw, pga, building });
      return { ...location, profile, result };
    }).filter(x => x.result.valid);
    const mean = key => results.length ? results.reduce((sum, item) => sum + key(item), 0) / results.length : 0;
    const distribution = DAMAGE_CLASSES.map(cls => ({ name: cls.name, color: cls.color, count: results.filter(x => x.result.assessment.class.name === cls.name).length }));
    const provinces = [...new Set(results.map(x => x.province))].map(province => {
      const rows = results.filter(x => x.province === province);
      const avg = key => rows.length ? rows.reduce((sum, x) => sum + key(x), 0) / rows.length : 0;
      return { province, count: rows.length, damage: avg(x => x.result.assessment.dr), settlement: avg(x => x.result.settlement), angle: avg(x => x.result.assessment.ang) };
    }).sort((a, b) => b.damage - a.damage);
    return {
      count: results.length,
      damage: mean(x => x.result.assessment.dr),
      settlement: mean(x => x.result.settlement),
      angle: mean(x => x.result.assessment.ang),
      distribution,
      provinces,
      top: results.slice().sort((a, b) => b.result.assessment.dr - a.result.assessment.dr).slice(0, 5),
      results
    };
  }

  return {
    PROFILES, PT, LPI_CLASSES, DAMAGE_CLASSES, INTERVENTIONS,
    validate, correction, crr, stresses, fsAt, liquefaction, settle, lpiClass, assess,
    calculate, improveLayers, applyIntervention, avgProfile, profileForPoint,
    structureWarnings, regionSummary, cloneLayers
  };
});
