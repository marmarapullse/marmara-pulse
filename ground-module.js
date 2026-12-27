(function () {
  'use strict';
  const E = window.MarmaraGroundEngine;
  const root = document.getElementById('ground-module-root');
  if (!root || !E) return;

  const $ = (selector, scope = root) => scope.querySelector(selector);
  const $$ = (selector, scope = root) => Array.from(scope.querySelectorAll(selector));
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[ch]));
  const num = value => Number(value);
  const fmt = (value, digits = 2) => Number.isFinite(Number(value)) ? Number(value).toLocaleString('tr-TR',{minimumFractionDigits:digits,maximumFractionDigits:digits}) : '—';
  const colorFor = result => result && result.valid ? result.lpiClass.color : '#64748b';
  const damageColor = result => result && result.valid ? result.assessment.class.color : '#64748b';
  const provinces = ['Sakarya','Düzce','Bolu','Kocaeli','Bilecik'];
  const storageKey = 'sivC';
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const state = {
    point: E.PT[0], pointIndex: 0, temporary: false, mode: 'preset',
    profileIndex: 0, layers: E.cloneLayers(E.PROFILES[0].layers), gw: E.PT[0][5],
    mw: 7.2, pga: 0.40,
    building: { floors:3, floorHeight:3, bh:9, bw:10, df:50 },
    structure: { concrete:25, steel:'B420C', columnShort:30, columnLong:50, bars:8, barDia:16, stirrupDia:8, stirrupSpacing:9, beamWidth:25, beamHeight:50, columns:16, beams:24, foundation:'isolated', foundationDepth:1.5, pileDepth:15 },
    result:null, soilTab:'preset', compareTab:'all', compareSingle:0, compareLeft:0, compareRight:3, compareGw:3,
    simView:'3d', simProgress:0, simYaw:-0.12, simPitch:0.12, simZoom:1, autoRotate:false,
    custom:[], map:null, markerLayer:null, streetLayer:null, satelliteLayer:null, mapReady:false, mapFallback:false, mapLayer:'street',
    simFrame:0, rotateFrame:0, mapObserver:null
  };

  try { state.custom = JSON.parse(localStorage.getItem(storageKey) || '[]').map(p => Array.isArray(p) ? { name:String(p[0]||'Özel nokta'),lat:Number(p[1]),lon:Number(p[2]) } : p).filter(p => p && Number.isFinite(+p.lat) && Number.isFinite(+p.lon) && +p.lat>=35 && +p.lat<=43 && +p.lon>=25 && +p.lon<=45); } catch { state.custom = []; }

  function currentInput(extra) {
    return Object.assign({
      layers:E.cloneLayers(state.layers), gw:state.gw, mw:state.mw, pga:state.pga,
      building:{ bh:state.building.bh, bw:state.building.bw, df:state.building.df }
    }, extra || {});
  }

  function selectedProfile() {
    if (state.mode === 'average' || state.temporary || !Array.isArray(state.point)) {
      return E.avgProfile(Number(state.point.lat), Number(state.point.lon));
    }
    return E.profileForPoint(state.point);
  }

  function setProfileFromPoint() {
    if (state.point && Array.isArray(state.point)) {
      state.profileIndex = state.point[4];
      state.layers = E.cloneLayers(E.PROFILES[state.profileIndex].layers);
      state.gw = Number(state.point[5]);
      state.mode = 'preset';
    } else {
      const p = selectedProfile();
      state.layers = E.cloneLayers(p.layers);
      state.gw = p.gw;
      state.mode = 'average';
    }
  }

  function locationName() {
    return Array.isArray(state.point) ? state.point[0] : (state.point.name || 'Geçici konum');
  }

  function renderShell() {
    const locationOptions = provinces.map(province => {
      const options = E.PT.map((p,i) => p[1] === province ? '<option value="pt:'+i+'">'+esc(p[0])+'</option>' : '').join('');
      return '<optgroup label="'+province+'">'+options+'</optgroup>';
    }).join('');
    const customOptions = state.custom.map((p,i) => '<option value="custom:'+i+'">'+esc(p.name)+' · '+fmt(p.lat,4)+', '+fmt(p.lon,4)+'</option>').join('');
    root.innerHTML = [
      '<div class="gm-app" id="gm-app">',
      '<div class="gm-warning" role="alert">Deneme sürümü. Zemin profilleri uydurmadır; sonuçlar bina güvenliği veya zemin etüdü yerine kullanılamaz.</div>',
      '<div class="gm-sticky"><nav class="gm-nav" aria-label="Zemin ve bina bölümleri">',
      '<button type="button" data-gm-nav="gm-location">Konum</button><button type="button" data-gm-nav="gm-building">Bina</button><button type="button" data-gm-nav="gm-earthquake">Deprem</button><button type="button" data-gm-nav="gm-soil">Zemin</button><button type="button" data-gm-nav="gm-results">Sonuç</button><button type="button" data-gm-nav="gm-simulation">Simülasyon</button><button type="button" data-gm-nav="gm-compare">Karşılaştır</button><button type="button" data-gm-nav="gm-measures">Önlemler</button><button type="button" data-gm-nav="gm-total">Toplam</button>',
      '</nav><div id="bar" class="gm-summary" aria-live="polite"><span class="gm-summary-place">Konum seçiliyor…</span><span>Hasar: —</span><span>Oran: —</span><span>Batma: —</span><span>Eğim: —</span><span>LPI: —</span></div></div>',
      '<section class="gm-section" id="gm-location"><div class="gm-heading"><div><span class="gm-kicker">01 · KONUM</span><h2>Konum ve çevre zemini</h2><p>Listeden ilçe seçin, adres arayın veya haritadan geçici nokta belirleyin.</p></div><span class="gm-chip">36 örnek konum</span></div>',
      '<div class="gm-grid gm-location-grid"><article class="gm-card"><div class="gm-field"><label for="gm-location-select">İl / ilçe</label><select id="gm-location-select" aria-label="İl ve ilçe seçimi">'+locationOptions+'<optgroup label="★ Özel noktalarım">'+customOptions+'</optgroup></select></div>',
      '<div class="gm-search-row"><label class="gm-sr-only" for="gm-search-query">Adres veya mahalle ara</label><input id="gm-search-query" type="search" placeholder="Mahalle, köy veya adres ara" autocomplete="off"><button type="button" class="gm-btn gm-primary" data-gm-action="search">Ara</button></div>',
      '<div class="gm-actions"><button type="button" class="gm-btn" data-gm-action="gps">◎ Konumumu bul</button><button type="button" class="gm-btn" data-gm-action="custom-panel">Konumu adla kaydet / koordinat gir</button></div><p id="gm-location-status" class="gm-note" aria-live="polite">Konum seçildiğinde çevre ortalaması ve senaryo sonuçları güncellenir.</p>',
      '<details class="gm-details" id="gm-custom-details"><summary>Özel konum ekle veya sil</summary><div class="gm-form-grid"><label>Konum adı<input id="gm-custom-name" maxlength="70" placeholder="Örn. Evim"></label><label>Enlem<input id="gm-custom-lat" type="number" min="35" max="43" step="0.00001" placeholder="40.78"></label><label>Boylam<input id="gm-custom-lon" type="number" min="25" max="45" step="0.00001" placeholder="30.40"></label><button type="button" class="gm-btn gm-primary" data-gm-action="save-custom">Kaydet</button></div><div id="gm-custom-list" class="gm-custom-list"></div></details></article>',
      '<article class="gm-card gm-map-card"><div class="gm-map-head"><div><b>Örnek konum haritası</b><small>İşaret rengi hesaplanan senaryo LPI değerini gösterir.</small></div><button type="button" class="gm-btn gm-small" data-gm-action="map-layer">Uydu / Harita</button></div><div id="gm-map" class="gm-map" role="application" aria-label="Sakarya, Düzce, Bolu, Kocaeli ve Bilecik örnek konum haritası"></div><div class="gm-legend"><span><i style="background:#2e7d4f"></i>Çok düşük</span><span><i style="background:#8a7a12"></i>Düşük</span><span><i style="background:#c4601a"></i>Yüksek</span><span><i style="background:#b3261e"></i>Çok yüksek</span></div></article></div></section>',

      '<section class="gm-section" id="gm-building"><div class="gm-heading"><div><span class="gm-kicker">02 · BİNA</span><h2>Bina bilgileri ve yapısal ön kontrol</h2><p>Girdiğiniz değerler senaryo içindir; yerinde inceleme veya performans analizi değildir.</p></div></div>',
      '<article class="gm-card"><div class="gm-form-grid gm-building-grid"><label>Kat sayısı<input id="gm-floors" type="number" min="1" max="60" value="3"></label><label>Kat yüksekliği (m)<input id="gm-floor-height" type="number" min="2" max="6" step="0.1" value="3"></label><label>Bina yüksekliği (m)<input id="gm-building-height" type="number" min="1" step="0.1" value="9"></label><label>Bina genişliği (m)<input id="gm-building-width" type="number" min="0.1" step="0.1" value="10"></label><label>Farklı oturma (%)<input id="gm-differential" type="number" min="0" max="100" value="50"></label></div>',
      '<details class="gm-details"><summary>Bina detayları (beton, donatı, temel) ve yapısal kontrol</summary><div class="gm-subheading">Betonarme elemanlar</div><div class="gm-form-grid"><label>Beton sınıfı<select id="gm-concrete">'+Array.from({length:27},(_,i)=>'<option value="'+(14+i)+'" '+(14+i===25?'selected':'')+'>C'+(14+i)+'</option>').join('')+'</select></label><label>Donatı çeliği<select id="gm-steel"><option>S220</option><option>S420</option><option selected>B420C</option><option>B500C</option></select></label><label>Kolon kısa kenar (cm)<input id="gm-column-short" type="number" min="10" value="30"></label><label>Kolon uzun kenar (cm)<input id="gm-column-long" type="number" min="10" value="50"></label><label>Boyuna demir sayısı<input id="gm-bars" type="number" min="1" value="8"></label><label>Boyuna demir çapı (mm)<input id="gm-bar-dia" type="number" min="6" value="16"></label><label>Etriye çapı (mm)<input id="gm-stirrup-dia" type="number" min="4" value="8"></label><label>Sarılma aralığı (cm)<input id="gm-stirrup-spacing" type="number" min="2" value="9"></label><label>Kiriş genişliği (cm)<input id="gm-beam-width" type="number" min="10" value="25"></label><label>Kiriş yüksekliği (cm)<input id="gm-beam-height" type="number" min="10" value="50"></label><label>Bir kattaki kolon sayısı<input id="gm-columns" type="number" min="1" value="16"></label><label>Bir kattaki kiriş sayısı<input id="gm-beams" type="number" min="1" value="24"></label><label>Temel tipi<select id="gm-foundation"><option value="isolated">Tekil</option><option value="strip">Sürekli</option><option value="raft">Radye</option><option value="pile">Kazıklı</option></select></label><label>Temel derinliği (m)<input id="gm-foundation-depth" type="number" min="0" step="0.1" value="1.5"></label><label>Kazık ucu derinliği (m)<input id="gm-pile-depth" type="number" min="1" value="15"></label></div><div class="gm-subheading">TBDY 2018 özet kontrolü</div><div id="gm-structure-check" class="gm-check-list" aria-live="polite"></div><p class="gm-note">Bu kontrol yalnızca kullanıcının girdiği birkaç parametreyi tarar. TBDY uygunluk raporu, statik proje incelemesi veya bina güvenliği tespiti değildir.</p></details></article></section>',

      '<section class="gm-section" id="gm-earthquake"><div class="gm-heading"><div><span class="gm-kicker">03 · DEPREM</span><h2>Deprem senaryosu</h2><p>Mw ve PGA değerlerini girin veya örnek senaryo seçin.</p></div></div><article class="gm-card"><div class="gm-form-grid"><label>Mw büyüklüğü<input id="gm-mw" type="number" min="0" max="10" step="0.1" value="7.2"></label><label>PGA (g)<input id="gm-pga" type="number" min="0.001" max="1" step="0.01" value="0.40"></label></div><div class="gm-quick" aria-label="Hızlı deprem senaryoları"><button type="button" data-gm-quick="2,0.01">Mw 2 · 0,01g</button><button type="button" data-gm-quick="4,0.05">Mw 4 · 0,05g</button><button type="button" data-gm-quick="5.5,0.15">Mw 5,5 · 0,15g</button><button type="button" data-gm-quick="6.5,0.30">Mw 6,5 · 0,30g</button><button type="button" data-gm-quick="7.2,0.40">Mw 7,2 · 0,40g</button><button type="button" data-gm-quick="8,0.50">Mw 8 · 0,50g</button></div><p id="gm-mw-note" class="gm-note" aria-live="polite"></p></article></section>',

      '<section class="gm-section" id="gm-soil"><div class="gm-heading"><div><span class="gm-kicker">04 · ZEMİN</span><h2>Zemin profili</h2><p>Çevre ortalaması, örnek profil veya manuel katman girişi.</p></div></div><article class="gm-card"><div class="gm-tabs" role="tablist" aria-label="Zemin veri kaynağı"><button type="button" data-gm-soil-tab="average" role="tab">Çevre ortalaması</button><button type="button" data-gm-soil-tab="preset" role="tab">Zemin türü seç</button><button type="button" data-gm-soil-tab="manual" role="tab">Kendim gireyim</button></div><div id="gm-soil-controls"></div><div class="gm-form-grid gm-gw-row"><label>Yeraltı su seviyesi (gw, m)<input id="gm-gw" type="number" min="0" max="20" step="0.1"></label><span class="gm-note" id="gm-profile-note">Katmanlar 20 m derinliğe kadar örnek veri içerir.</span></div><details class="gm-details" open><summary>Katman tablosu · [alt sınır m, SPT N60, ince dane %, kil]</summary><div class="gm-table-wrap"><table class="gm-table"><thead><tr><th>Derinlik (m)</th><th>N60</th><th>İnce dane %</th><th>Kil</th><th>En düşük FS</th><th></th></tr></thead><tbody id="gm-layer-rows"></tbody></table></div><div class="gm-actions"><button type="button" class="gm-btn" data-gm-action="add-layer">+ Katman ekle</button><button type="button" class="gm-btn" data-gm-action="reset-profile">Profili sıfırla</button></div></details></article></section>',

      '<section class="gm-section" id="gm-results"><div class="gm-heading"><div><span class="gm-kicker">05 · SONUÇ</span><h2>Senaryo sonuçları</h2><p>Hesaplanan değerler yalnızca bu deneme profili ve seçilen girdiler için geçerlidir.</p></div></div><div id="gm-result-content" aria-live="polite"></div><div class="gm-grid gm-two"><article class="gm-card"><h3>Batma ve eğilme · şematik görünüm</h3><div id="gm-settlement-svg"></div><div id="gm-settlement-details"></div></article><article class="gm-card"><h3>Katman bazında sıvılaşma</h3><div id="gm-fs-summary"></div></article></div></section>',

      '<section class="gm-section" id="gm-simulation"><div class="gm-heading"><div><span class="gm-kicker">06 · SİMÜLASYON</span><h2>Zemin ve bina simülasyonu</h2><p>Saf 2D Canvas çizimiyle temsili zemin deformasyonu; WebGL kullanılmaz.</p></div></div><article class="gm-card"><div class="gm-sim-toolbar"><div class="gm-tabs"><button type="button" data-gm-sim-view="2d">2B kesit</button><button type="button" data-gm-sim-view="3d" class="is-active">3B görünüm</button></div><button type="button" class="gm-btn gm-small" data-gm-action="zoom-in" aria-label="Büyüt">＋</button><button type="button" class="gm-btn gm-small" data-gm-action="zoom-out" aria-label="Küçült">－</button><button type="button" class="gm-btn gm-small" data-gm-action="sim-reset">Sıfırla</button><label class="gm-rotate"><input id="gm-auto-rotate" type="checkbox"> Döndür</label><button type="button" class="gm-btn gm-small" data-gm-action="fullscreen">Tam ekran</button></div><div class="gm-canvas-wrap"><canvas id="gm-canvas" width="900" height="540" aria-label="Zemin ve bina sıvılaşma simülasyonu. Fareyle sürükleyerek görünümü döndürebilirsiniz." role="img"></canvas><div class="gm-canvas-caption">Sürükle: döndür · Tekerlek: yakınlaştır · Düşey deformasyon görsellik için büyütülmüştür.</div></div><div class="gm-hud"><div class="gm-hud-top"><b id="gm-phase" aria-live="polite">Deprem öncesi</b><span id="gm-progress-label">0%</span></div><div class="gm-progress"><i id="gm-progress"></i></div><div class="gm-hud-grid"><div><small>Temsili deprem kaydı</small><canvas id="gm-record" width="420" height="72" aria-label="Temsili deprem kaydı grafiği"></canvas></div><div><small>Boşluk suyu basıncı</small><div class="gm-pressure"><i id="gm-pressure"></i></div><b id="gm-pressure-label">%0</b></div></div><div class="gm-legend gm-sim-legend"><span><i style="background:#b58b58"></i>Gevşek zemin</span><span><i style="background:#858b92"></i>Sıkı tabaka</span><span><i style="background:#4ba9d9"></i>Su / sıvılaşma</span><span><i style="background:#d85c4b"></i>Çatlak / kum çıkışı</span></div></div><button type="button" class="gm-btn gm-primary gm-start" data-gm-action="simulate">Depremi başlat · 10 saniye</button></article></section>',

      '<section class="gm-section" id="gm-compare"><div class="gm-heading"><div><span class="gm-kicker">07 · KARŞILAŞTIR</span><h2>Zemin türlerini karşılaştır</h2><p>Deprem girdileri 3. bölümden, bina girdileri 2. bölümden alınır.</p></div></div><article class="gm-card"><div class="gm-tabs"><button type="button" data-gm-compare-tab="all">Tüm zeminler</button><button type="button" data-gm-compare-tab="single">Tek zemin</button><button type="button" data-gm-compare-tab="pair">İki zemin</button></div><div id="gm-compare-content"></div></article></section>',

      '<section class="gm-section" id="gm-measures"><div class="gm-heading"><div><span class="gm-kicker">08 · ÖNLEMLER</span><h2>Hasarı azaltmak için neler yapılabilir?</h2><p>Önlem senaryolarının hesap motoru üzerindeki varsayımsal etkisi.</p></div></div><div id="gm-advice"></div><article class="gm-card"><h3>Önlem senaryolarının karşılaştırması</h3><div class="gm-table-wrap"><table class="gm-table"><thead><tr><th>Senaryo</th><th>Batma (cm)</th><th>Eğim (°)</th><th>Hasar (%)</th><th>Kazanç (puan)</th></tr></thead><tbody id="gm-intervention-rows"></tbody></table></div><p class="gm-note">Drenaj, sıkıştırma, radye ve kazık etkileri bu demo motorunda katsayılarla temsil edilir; gerçek tasarım önerisi değildir.</p></article><div class="gm-grid gm-two"><article class="gm-card"><h3>Deprem öncesi · mevcut bina</h3><ul class="gm-list"><li>Yetkin inşaat mühendisine performans değerlendirmesi yaptırın.</li><li>Kolon, kiriş ve taşıyıcı sistemde izinsiz değişiklik yapmayın.</li><li>Yapısal olmayan elemanları sabitleyin; kaçış yollarını açık tutun.</li><li>Zemin ve temel belgelerini belediye ve ilgili uzmanlarla doğrulayın.</li></ul></article><article class="gm-card"><h3>Yeni bina yapılırken</h3><ul class="gm-list"><li>Parsel bazlı sondaj, SPT/CPT ve yeraltı suyu ölçümü yaptırın.</li><li>Geoteknik rapor ve TBDY 2018\'e uygun tasarım hazırlatın.</li><li>Temel ve zemin iyileştirmesini proje müellifi belirlesin.</li><li>Beton, donatı ve saha imalat kontrollerini belgeleyin.</li></ul></article></div></section>',

      '<section class="gm-section" id="gm-total"><div class="gm-heading"><div><span class="gm-kicker">09 · BÖLGESEL TOPLAM</span><h2>Bölgesel senaryo özeti</h2><p>36 örnek konum ve kaydedilmiş özel noktalar; gerçek mikrobölgeleme haritası değildir.</p></div><button type="button" class="gm-btn" data-gm-action="region-refresh">Yenile</button></div><div id="gm-region-content"></div></section>',

      '<section class="gm-section gm-extras"><div class="gm-heading"><div><span class="gm-kicker">EK BİLGİ VE ARAÇLAR</span><h2>Veri, yöntem ve dışa aktarma</h2></div></div>',
      '<details class="gm-details"><summary>Sekiz örnek zeminin güncel Mw / PGA ile LPI tablosu ve CSV indir</summary><div id="gm-example-table"></div><button type="button" class="gm-btn gm-primary" data-gm-action="csv">Türkçe Excel uyumlu CSV indir</button></details>',
      '<details class="gm-details"><summary>Zemin türleri · alüvyon ve kaya için TBDY özeti</summary><div class="gm-table-wrap"><table class="gm-table"><thead><tr><th>Genel tanım</th><th>Temsili Vs30</th><th>Örnek sınıf</th><th>Sıvılaşma notu</th></tr></thead><tbody><tr><td>Genç, gevşek alüvyon</td><td>180 m/sn altında olabilir</td><td>ZD / ZE / ZF</td><td>SPT, dane dağılımı ve su seviyesiyle ayrıca incelenir.</td></tr><tr><td>Orta sıkı zemin</td><td>180–360 m/sn</td><td>ZC / ZD</td><td>Koşullara bağlı; yalnızca isimden karar verilmez.</td></tr><tr><td>Çok sıkı zemin / ayrışmış kaya</td><td>360–760 m/sn</td><td>ZB / ZC</td><td>Yerel tabaka ve süreksizlikler önemlidir.</td></tr><tr><td>Sağlam kaya</td><td>760 m/sn üzeri</td><td>ZA / ZB</td><td>Bu durum sıvılaşma riskini tek başına sıfırlamaz.</td></tr></tbody></table></div><p class="gm-note">Vs30 değerleri bu örnek profillerden ölçülmemiştir; tablo yalnızca genel açıklamadır.</p></details>',
      '<details class="gm-details"><summary>Yöntem ve sınırlar</summary><div class="gm-method"><p><b>CRR:</b> Seed & Idriss / Youd ve arkadaşları (2001) biçiminde basitleştirilmiş SPT tabanlı yaklaşım.</p><p><b>FS ve CSR:</b> Verilen gerilme, gerilme azaltma ve büyüklük düzeltme ifadeleri.</p><p><b>LPI:</b> Iwasaki yaklaşımında 0–20 m aralığındaki FS &lt; 1 katkılarının derinlik ağırlıklı toplamı.</p><p><b>Oturma:</b> İstekte verilen Yoshimine / Idriss–Boulanger biçimindeki öğretici bağıntı.</p><p>Bu formüller burada saha verisiyle kalibre edilmemiştir. Örnek profiller uydurmadır; bölgesel ortalama, hasar oranı ve simülasyon görselleştirme amaçlı senaryolardır. Deprem tahmini, yapı güvenliği tespiti, zemin etüdü veya mühendislik tasarımı yerine geçmez.</p><p>Mw 5’in altındaki senaryolarda kullanılan yöntemlerin esas olarak Mw 5,5–8 aralığı için geliştirildiği ayrıca dikkate alınmalıdır.</p></div></details></section>',
      '</div>'
    ].join('');
    populateCustomOptions();
    populateSoilControls();
    populateComparison();
    populateCustomList();
  }

  function populateCustomOptions() {
    const select = $('#gm-location-select');
    if (!select) return;
    const group = Array.from(select.querySelectorAll('optgroup')).find(x => x.label.indexOf('Özel') >= 0);
    if (group) group.innerHTML = state.custom.map((p,i) => '<option value="custom:'+i+'">'+esc(p.name)+' · '+fmt(p.lat,4)+', '+fmt(p.lon,4)+'</option>').join('');
    if (state.point && Array.isArray(state.point)) select.value = 'pt:'+state.pointIndex;
    else if (state.point && state.point.customIndex != null) select.value = 'custom:'+state.point.customIndex;
    else select.value = '';
  }

  function populateSoilControls() {
    const host = $('#gm-soil-controls');
    if (!host) return;
    if (state.soilTab === 'average') {
      host.innerHTML = '<div class="gm-inline-panel"><b>Çevre ortalaması</b><p>Seçili koordinata en yakın 5 örnek noktanın 1 / d² ağırlıklı ortalaması alınır. Bu bir saha ölçümü değildir.</p><button type="button" class="gm-btn gm-primary" data-gm-action="use-average">Çevre ortalamasını uygula</button></div>';
    } else if (state.soilTab === 'preset') {
      host.innerHTML = '<div class="gm-field"><label for="gm-profile-select">Örnek zemin profili</label><select id="gm-profile-select">'+E.PROFILES.map((p,i) => '<option value="'+i+'" '+(i===state.profileIndex?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select></div>';
    } else {
      host.innerHTML = '<div class="gm-inline-panel"><b>Manuel zemin girişi</b><p>Katman tablosundaki her düzenleme otomatik olarak manuel moda geçer.</p></div>';
    }
    $$('[data-gm-soil-tab]').forEach(button => {
      const active = button.dataset.gmSoilTab === state.soilTab;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    });
  }

  function populateComparison() {
    const selectors = [
      ['gm-single-profile',state.compareSingle],
      ['gm-left-profile',state.compareLeft],
      ['gm-right-profile',state.compareRight]
    ];
    selectors.forEach(([id,value]) => {
      const select = $('#'+id);
      if (select) select.innerHTML = E.PROFILES.map((p,i) => '<option value="'+i+'" '+(i===value?'selected':'')+'>'+String.fromCharCode(65+i)+' · '+esc(p.name)+'</option>').join('');
    });
  }

  function populateCustomList() {
    const host = $('#gm-custom-list');
    if (!host) return;
    host.innerHTML = state.custom.length ? state.custom.map((p,i) => '<div class="gm-custom-row"><span>'+esc(p.name)+' · '+fmt(p.lat,4)+', '+fmt(p.lon,4)+'</span><button type="button" class="gm-btn gm-small" data-gm-delete-custom="'+i+'">Sil</button></div>').join('') : '<p class="gm-note">Henüz özel konum kaydedilmedi.</p>';
  }

  function renderLayerRows() {
    const host = $('#gm-layer-rows');
    if (!host) return;
    let top = 0;
    host.innerHTML = state.layers.map((layer,i) => {
      const bottom = Number(layer[0]);
      const min = state.result && state.result.lp ? state.result.lp.minima[i] : null;
      const underwater = (top + bottom) / 2 >= state.gw;
      const className = (underwater ? 'is-underwater ' : '') + (min !== null && min < 1 ? 'is-liquefied' : '');
      const fs = min === null ? '—' : min > 2 ? '&gt;2' : fmt(min,2);
      const html = '<tr class="'+className+'"><td><input aria-label="Katman '+(i+1)+' alt sınır metre" type="number" min="0.1" step="0.1" value="'+layer[0]+'" data-layer-index="'+i+'" data-layer-key="0"></td><td><input aria-label="Katman '+(i+1)+' SPT N60" type="number" min="0" step="1" value="'+layer[1]+'" data-layer-index="'+i+'" data-layer-key="1"></td><td><input aria-label="Katman '+(i+1)+' ince dane yüzdesi" type="number" min="0" max="100" step="1" value="'+layer[2]+'" data-layer-index="'+i+'" data-layer-key="2"></td><td><select aria-label="Katman '+(i+1)+' kil mi" data-layer-index="'+i+'" data-layer-key="3"><option value="0" '+(layer[3]===0?'selected':'')+'>Hayır</option><option value="1" '+(layer[3]===1?'selected':'')+'>Evet</option></select></td><td>'+fs+'</td><td><button type="button" class="gm-icon-btn" data-gm-delete-layer="'+i+'" aria-label="'+(i+1)+'. katmanı sil">×</button></td></tr>';
      top = bottom;
      return html;
    }).join('');
    $('#gm-gw').value = state.gw;
    $('#gm-profile-note').textContent = state.mode === 'manual' ? 'Manuel profil · ' + state.layers.length + ' katman' : (state.mode === 'average' ? 'En yakın 5 noktanın ağırlıklı çevre ortalaması.' : E.PROFILES[state.profileIndex].name);
  }

  function renderSummary() {
    const bar = $('#bar');
    const r = state.result;
    if (!bar || !r || !r.valid) {
      if (bar) bar.innerHTML = '<span class="gm-summary-place">'+esc(locationName())+'</span><span>Hesap bekleniyor</span>';
      return;
    }
    bar.innerHTML = '<span class="gm-summary-place">'+esc(locationName())+'</span><span>Hasar: <b style="color:'+r.assessment.class.color+'">'+r.assessment.class.name+'</b></span><span>Oran: <b>'+fmt(r.assessment.dr,1)+'%</b></span><span>Batma: <b>'+fmt(r.settlement*100,1)+' cm</b></span><span>Eğim: <b>'+fmt(r.assessment.ang,2)+'°</b></span><span>LPI: <b style="color:'+r.lpiClass.color+'">'+fmt(r.lpi,2)+'</b></span>';
  }

  function renderResults() {
    const host = $('#gm-result-content');
    if (!host) return;
    const r = state.result;
    if (!r || !r.valid) {
      host.innerHTML = '<article class="gm-card gm-error"><b>Hesaplama için girdileri kontrol edin</b><ul>'+((r && r.errors) || ['Geçerli bir profil seçin.']).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></article>';
      $('#gm-fs-summary').innerHTML = '';
      $('#gm-settlement-svg').innerHTML = '';
      $('#gm-settlement-details').innerHTML = '';
      return;
    }
    const lpiColor = r.lpiClass.color, damage = r.assessment.class;
    host.innerHTML = '<div class="gm-result-grid"><article class="gm-result-card" style="--result-color:'+lpiColor+'"><small>LPI · Sıvılaşma indeksi</small><strong>'+fmt(r.lpi,2)+'</strong><b>'+r.lpiClass.name+'</b></article><article class="gm-result-card" style="--result-color:'+damage.color+'"><small>Bina hasar göstergesi</small><strong>'+fmt(r.assessment.dr,1)+'%</strong><b>'+damage.name+'</b></article><article class="gm-result-card"><small>Toplam oturma</small><strong>'+fmt(r.settlement*100,1)+' cm</strong><b>Senaryo tahmini</b></article><article class="gm-result-card"><small>Farklı oturma eğimi</small><strong>'+fmt(r.assessment.ang,2)+'°</strong><b>Geometrik gösterge</b></article></div><div class="gm-result-note"><b>Veri derinliği:</b> '+fmt(r.depth,1)+' m / 20 m '+(r.depth<20?'· <strong>Eksik derinlik</strong> — sonuç sınırlı veriyle hesaplandı.':'· örnek profil 20 m derinliğe ulaşıyor.')+'</div>'+(state.mw<5?'<p class="gm-note gm-caution">Mw 5’in altındaki senaryolarda dikkat: bu yöntemler esas olarak Mw 5,5–8 aralığı için geliştirilmiştir.</p>':'')+'<p class="gm-note">Hasar yüzdesi ölçülmüş hasar olasılığı değildir; bu modülün basitleştirilmiş senaryo göstergesidir.</p>';
    const topRows = r.lp.minima.map((v,i)=>'<tr><td>'+(i+1)+'. katman</td><td>'+fmt(state.layers[i][0],1)+' m</td><td>'+(v===null?'—':v>2?'&gt;2':fmt(v,2))+'</td><td>'+(v!==null&&v<1?'<span class="gm-pill gm-danger">FS &lt; 1</span>':'<span class="gm-pill">—</span>')+'</td></tr>').join('');
    $('#gm-fs-summary').innerHTML = '<div class="gm-table-wrap"><table class="gm-table"><thead><tr><th>Katman</th><th>Alt sınır</th><th>En düşük FS</th><th>Durum</th></tr></thead><tbody>'+topRows+'</tbody></table></div>';
    const lean = Math.min(20,Math.max(-20,r.assessment.ang*3));
    $('#gm-settlement-svg').innerHTML = '<svg viewBox="0 0 360 190" role="img" aria-label="Bina batma ve eğim şeması"><path d="M12 142 H348" stroke="#8ca3b5" stroke-width="3"/><path d="M22 147 H338" stroke="#a78356" stroke-width="18" opacity=".25"/><g transform="translate(145 138) rotate('+lean+')"><rect x="-38" y="-92" width="76" height="88" rx="3" fill="#5b8aa6" stroke="#c5d9e4" stroke-width="2"/><path d="M-38 -63 H38 M-38 -34 H38 M-38 -5 H38 M-14 -92 V-4 M14 -92 V-4" stroke="#d7e7ef" opacity=".65"/><path d="M-43 2 H43" stroke="#d0a06b" stroke-width="6"/></g><path d="M80 143 Q100 148 120 143 T160 143 T200 143 T240 143 T280 143" fill="none" stroke="#4ba9d9" stroke-width="2" opacity=".7"/><text x="180" y="177" fill="currentColor" text-anchor="middle" font-size="10">Şematik çizim · düşey hareket ×3</text></svg>';
    $('#gm-settlement-details').innerHTML = '<div class="gm-detail-pairs"><span>Toplam oturma</span><b>'+fmt(r.settlement*100,2)+' cm</b><span>Farklı oturma</span><b>'+fmt(r.assessment.diff*100,2)+' cm</b><span>Eğim</span><b>'+fmt(r.assessment.ang,3)+'°</b><span>Hasar göstergesi</span><b>'+fmt(r.assessment.dr,1)+'%</b></div>';
  }

  function renderStructure() {
    const host = $('#gm-structure-check');
    if (!host) return;
    const items = E.structureWarnings(state.structure,state.result,state.building);
    const labels = { danger:'Sakıncalı', caution:'Dikkat', info:'Bilgi' };
    host.innerHTML = items.map(item=>'<div class="gm-check-item gm-'+item.level+'"><b>'+labels[item.level]+' · '+esc(item.title)+'</b><span>'+esc(item.detail)+'</span></div>').join('');
  }

  function renderAdvice() {
    const host = $('#gm-advice');
    if (!host) return;
    const r = state.result;
    const index = state.profileIndex;
    const tips = [
      'Gevşek siltli kum ve sığ su varsayımı nedeniyle parsel bazlı SPT/CPT ve yeraltı suyu ölçümü özellikle önemlidir.',
      'Orta sıkı kum varsayımı gerçek yoğunluk ve dane dağılımı ile doğrulanmalıdır.',
      'Sert kil ve sıkı çakıl profili, tabakalar arası geçişlerin ayrıca incelenmesi gerektiğini ortadan kaldırmaz.',
      'Yumuşak killi-siltli alüvyonda oturma ve taşıma gücü değerlendirmesi için laboratuvar deneyleri gerekir.',
      'İnce örtü altındaki kaya geçişi, temel oturması ve diferansiyel deformasyon açısından ayrıca araştırılmalıdır.',
      'Ayrışmış kaya profili süreksizlik, ayrışma derecesi ve derinlik bilgisi olmadan güvenilir sınıf vermez.',
      'Sağlam kaya varsayımı dahi parseldeki dolgu, ayrışmış zon ve yerel zemin etkilerini dışlamaz.',
      'Yapay dolgu profili için dolgu kalınlığı, sıkılık ve yapım geçmişi araştırılmalıdır.'
    ];
    const level = r && r.valid ? r.lpiClass.name : 'Hesap bekleniyor';
    const profileName = state.mode === 'average' ? 'Çevre ortalaması' : state.mode === 'manual' ? 'Manuel profil' : E.PROFILES[index].name;
    const ladv = r && r.valid && r.lpi>15 ? 'Çok yüksek LPI senaryosunda profesyonel geoteknik inceleme ve bina performans değerlendirmesi önceliklidir.' : r && r.valid && r.lpi>5 ? 'LPI yüksek sınıftaysa parsel verisiyle sıvılaşma ve oturma analizinin doğrulanması gerekir.' : 'Düşük LPI sonucu, bina güvenli olduğu anlamına gelmez; yapı ve zemin ayrı ayrı incelenmelidir.';
    host.innerHTML = '<div class="gm-advice-banner"><b>Seçili profil:</b> '+esc(profileName)+' · <b>Hesaplanan LPI:</b> '+esc(level)+'</div><div class="gm-grid gm-two"><article class="gm-card"><h3>SOILTIP · Zemin özelinde</h3><p>'+esc(state.mode==='average'?'Çevre ortalaması, gerçek zemin etüdü değildir. En yakın beş örneğin ağırlıklı değeridir.':state.mode==='manual'?'Manuel girilen katmanlar kullanıcı girdisidir; sondaj ve laboratuvar verisiyle doğrulanmalıdır.':tips[index])+'</p></article><article class="gm-card"><h3>LADV · LPI sınıfına göre</h3><p>'+esc(ladv)+'</p></article></div>';
    const base = E.calculate(currentInput());
    const rows = E.INTERVENTIONS.map(scenario=>{
      const result = E.applyIntervention(currentInput(),scenario.options);
      const gain = base && base.valid && result.valid ? base.assessment.dr - result.assessment.dr : 0;
      return '<tr><td>'+esc(scenario.name)+'</td><td>'+fmt(result.settlement*100,2)+'</td><td>'+fmt(result.assessment.ang,3)+'</td><td>'+fmt(result.assessment.dr,1)+'%</td><td>'+fmt(gain,1)+'</td></tr>';
    }).join('');
    $('#gm-intervention-rows').innerHTML = rows;
  }

  function miniBuildingSVG(result, label) {
    const angle = result && result.valid ? Math.min(20,result.assessment.ang*3) : 0;
    const sink = result && result.valid ? Math.min(14,result.settlement*100/3) : 0;
    return '<svg class="gm-mini-building" viewBox="0 0 180 120" role="img" aria-label="'+esc(label)+' bina deformasyon şeması"><path d="M8 95 H172" stroke="#a78356" stroke-width="12" opacity=".45"/><g transform="translate(90 '+(88+sink)+') rotate('+angle+')"><rect x="-25" y="-65" width="50" height="62" fill="#5487a4" stroke="#d2e5ee"/><path d="M-25 -44 H25 M-25 -23 H25 M-10 -65 V-3 M10 -65 V-3" stroke="#d8e8ef" opacity=".7"/><path d="M-29 0 H29" stroke="#d3a16a" stroke-width="4"/></g><text x="90" y="114" text-anchor="middle" fill="currentColor" font-size="9">'+esc(label)+'</text></svg>';
  }

  function profileResult(index, gw) {
    const p = E.PROFILES[index];
    return E.calculate({layers:E.cloneLayers(p.layers),gw:gw==null?p.gw:gw,mw:state.mw,pga:state.pga,building:state.building});
  }

  function renderComparison() {
    const host = $('#gm-compare-content');
    if (!host) return;
    $$('.gm-tabs [data-gm-compare-tab]').forEach(button => button.classList.toggle('is-active',button.dataset.gmCompareTab===state.compareTab));
    if (state.compareTab === 'all') {
      const rows = E.PROFILES.map((p,i)=>{
        const r = profileResult(i,p.gw);
        const diff = state.result && state.result.valid && r.valid ? r.assessment.dr-state.result.assessment.dr : 0;
        return '<tr><td>'+String.fromCharCode(65+i)+' · '+esc(p.name)+'</td><td>'+fmt(p.gw,1)+'</td><td>'+fmt(r.lpi,2)+'</td><td>'+fmt(r.settlement*100,2)+'</td><td>'+fmt(r.assessment.ang,3)+'</td><td><b style="color:'+r.assessment.class.color+'">'+r.assessment.class.name+'</b></td><td>'+fmt(diff,1)+' puan</td><td><button type="button" class="gm-btn gm-small" data-gm-select-profile="'+i+'">Seç</button></td></tr>';
      }).join('');
      host.innerHTML = '<div class="gm-table-wrap"><table class="gm-table"><thead><tr><th>Profil</th><th>gw</th><th>LPI</th><th>Batma cm</th><th>Eğim °</th><th>Hasar</th><th>Seçiliye fark</th><th></th></tr></thead><tbody>'+rows+'</tbody></table></div>';
    } else if (state.compareTab === 'single') {
      const p = E.PROFILES[state.compareSingle], r = profileResult(state.compareSingle,state.compareGw);
      host.innerHTML = '<div class="gm-form-grid"><label>Zemin profili<select id="gm-single-profile"></select></label><label>Bu karşılaştırma için gw (m)<input id="gm-compare-gw" type="number" min="0" max="20" step="0.1" value="'+state.compareGw+'"></label></div><div class="gm-grid gm-two"><div>'+miniBuildingSVG(r,p.name)+'</div><div class="gm-detail-pairs"><span>Profil</span><b>'+esc(p.name)+'</b><span>LPI</span><b>'+fmt(r.lpi,2)+'</b><span>Oturma</span><b>'+fmt(r.settlement*100,2)+' cm</b><span>Eğim</span><b>'+fmt(r.assessment.ang,3)+'°</b><span>Hasar</span><b>'+r.assessment.class.name+' · '+fmt(r.assessment.dr,1)+'%</b></div></div><p class="gm-note">Deprem 3. bölümden, bina 2. bölümden alınır.</p>';
      populateComparison();
    } else {
      const a = profileResult(state.compareLeft,E.PROFILES[state.compareLeft].gw), b = profileResult(state.compareRight,E.PROFILES[state.compareRight].gw);
      const delta = b.assessment.dr-a.assessment.dr;
      host.innerHTML = '<div class="gm-form-grid"><label>Birinci zemin<select id="gm-left-profile"></select></label><label>İkinci zemin<select id="gm-right-profile"></select></label></div><div class="gm-grid gm-two"><div>'+miniBuildingSVG(a,E.PROFILES[state.compareLeft].name)+'</div><div>'+miniBuildingSVG(b,E.PROFILES[state.compareRight].name)+'</div></div><div class="gm-table-wrap"><table class="gm-table"><thead><tr><th>Ölçüt</th><th>'+String.fromCharCode(65+state.compareLeft)+'</th><th>'+String.fromCharCode(65+state.compareRight)+'</th></tr></thead><tbody><tr><td>LPI</td><td>'+fmt(a.lpi,2)+'</td><td>'+fmt(b.lpi,2)+'</td></tr><tr><td>Batma</td><td>'+fmt(a.settlement*100,2)+' cm</td><td>'+fmt(b.settlement*100,2)+' cm</td></tr><tr><td>Eğim</td><td>'+fmt(a.assessment.ang,3)+'°</td><td>'+fmt(b.assessment.ang,3)+'°</td></tr><tr><td>Hasar göstergesi</td><td>'+fmt(a.assessment.dr,1)+'%</td><td>'+fmt(b.assessment.dr,1)+'%</td></tr></tbody></table></div><p class="gm-advice-banner">'+(delta>0?'İkinci profilin hasar göstergesi '+fmt(delta,1)+' puan daha yüksek.':delta<0?'İkinci profilin hasar göstergesi '+fmt(Math.abs(delta),1)+' puan daha düşük.':'İki profilin hasar göstergesi eşit.')+'</p>';
      populateComparison();
    }
  }

  function renderRegion() {
    const host = $('#gm-region-content');
    if (!host) return;
    const region = E.regionSummary(state.building,state.mw,state.pga,state.custom);
    const max = Math.max(1,region.count);
    const bars = region.distribution.map(item=>'<div class="gm-dist-row"><span>'+item.name+'</span><div><i style="width:'+(item.count/max*100)+'%;background:'+item.color+'"></i></div><b>'+item.count+'</b></div>').join('');
    const provincesRows = region.provinces.map(p=>'<tr><td>'+esc(p.province)+'</td><td>'+p.count+'</td><td>'+fmt(p.damage,1)+'%</td><td>'+fmt(p.settlement*100,2)+' cm</td><td>'+fmt(p.angle,3)+'°</td></tr>').join('');
    const topRows = region.top.map(p=>'<li><b>'+esc(p.name)+'</b><span>'+esc(p.province)+' · '+fmt(p.result.assessment.dr,1)+'% · '+p.result.assessment.class.name+'</span></li>').join('');
    host.innerHTML = '<div class="gm-result-grid"><article class="gm-result-card"><small>Hesaplanan konum</small><strong>'+region.count+'</strong><b>PT + özel noktalar</b></article><article class="gm-result-card"><small>Ortalama hasar göstergesi</small><strong>'+fmt(region.damage,1)+'%</strong><b>Senaryo ortalaması</b></article><article class="gm-result-card"><small>Ortalama batma</small><strong>'+fmt(region.settlement*100,2)+' cm</strong><b>Ortalama oturma</b></article><article class="gm-result-card"><small>Ortalama eğim</small><strong>'+fmt(region.angle,3)+'°</strong><b>Geometrik gösterge</b></article></div><div class="gm-grid gm-two"><article class="gm-card"><h3>Beş sınıflı dağılım</h3>'+bars+'</article><article class="gm-card"><h3>En çok hasar göstergesi çıkan 5 konum</h3><ol class="gm-top-list">'+topRows+'</ol></article></div><article class="gm-card"><h3>İl ortalamaları</h3><div class="gm-table-wrap"><table class="gm-table"><thead><tr><th>İl</th><th>Konum</th><th>Ort. hasar</th><th>Ort. batma</th><th>Ort. eğim</th></tr></thead><tbody>'+provincesRows+'</tbody></table></div></article><p class="gm-note">Bölgesel sonuçlar örnek profillerin çevre ağırlıklı ortalamasından hesaplanır; ilçe veya parsel bazında ölçülmüş hasar tahmini değildir.</p>';
  }

  function renderExampleTable() {
    const host = $('#gm-example-table');
    if (!host) return;
    const rows = E.PROFILES.map((p,i)=>{
      const r = profileResult(i,p.gw);
      return '<tr><td>'+String.fromCharCode(65+i)+' · '+esc(p.name)+'</td><td>'+fmt(p.gw,1)+'</td><td>'+fmt(r.lpi,2)+'</td><td>'+fmt(r.settlement*100,2)+' cm</td><td>'+r.assessment.class.name+'</td></tr>';
    }).join('');
    host.innerHTML = '<p class="gm-note">Sekiz örnek · güncel Mw '+fmt(state.mw,1)+' · PGA '+fmt(state.pga,2)+'g</p><div class="gm-table-wrap"><table class="gm-table"><thead><tr><th>Örnek</th><th>gw</th><th>LPI</th><th>Oturma</th><th>Hasar</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
  }

  function renderAll() {
    state.result = E.calculate(currentInput());
    renderSummary();
    renderLayerRows();
    renderResults();
    renderStructure();
    renderAdvice();
    renderComparison();
    renderRegion();
    renderExampleTable();
    $('#gm-mw-note').textContent = state.mw < 5 ? 'Mw 5’in altında: kullanılan yöntemlerin esas geliştirme aralığı Mw 5,5–8’dir.' : 'Mw / PGA senaryosu değiştiğinde tüm sonuçlar yeniden hesaplanır.';
    drawSim(state.simProgress);
    drawRecord();
    renderMapMarkers();
    if(state.mapFallback)drawFallbackMap();
  }

  function setPoint(point,index,temporary) {
    state.point = point;
    state.pointIndex = index == null ? -1 : index;
    state.temporary = !!temporary;
    setProfileFromPoint();
    state.soilTab = state.mode;
    populateSoilControls();
    populateCustomOptions();
    $('#gm-location-status').textContent = locationName()+' · '+(Array.isArray(point)?point[1]:(point.province||'Özel nokta'))+' · '+(state.mode==='average'?'çevre ortalaması':'örnek profil');
    renderAll();
    if (state.map) state.map.setView([Array.isArray(point)?point[2]:point.lat,Array.isArray(point)?point[3]:point.lon],11);
  }

  function chooseLocation(value) {
    if (!value) return;
    const parts = value.split(':');
    if (parts[0] === 'pt') {
      const index = Number(parts[1]);
      if (E.PT[index]) setPoint(E.PT[index],index,false);
    } else if (parts[0] === 'custom') {
      const index = Number(parts[1]), p = state.custom[index];
      if (p) setPoint(Object.assign({customIndex:index,province:'Özel nokta'},p),null,true);
    }
  }

  function addTemporary(lat,lon,name) {
    if (lat < 35 || lat > 43 || lon < 25 || lon > 45) {
      $('#gm-location-status').textContent = 'Koordinatlar Türkiye kontrol aralığı dışında (35–43°K, 25–45°D).';
      return;
    }
    setPoint({name:name||'Geçici nokta',lat,lon,province:'Geçici nokta'},null,true);
    $('#gm-location-status').textContent = 'Geçici nokta seçildi. Zemin profili en yakın 5 örnek noktanın çevre ortalamasıdır.';
  }

  async function searchAddress() {
    const query = $('#gm-search-query').value.trim();
    if (!query) { $('#gm-location-status').textContent = 'Önce bir adres veya mahalle yazın.'; return; }
    $('#gm-location-status').textContent = 'Adres aranıyor…';
    try {
      const url = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&q='+encodeURIComponent(query);
      const timeoutSignal = window.AbortSignal && typeof window.AbortSignal.timeout === 'function' ? window.AbortSignal.timeout(12000) : undefined;
      const response = await fetch(url,{headers:{'Accept-Language':'tr'},signal:timeoutSignal});
      if (!response.ok) throw new Error('Arama servisi yanıt vermedi.');
      const results = await response.json();
      if (!results.length) throw new Error('Adres bulunamadı.');
      addTemporary(Number(results[0].lat),Number(results[0].lon),results[0].display_name.split(',')[0]);
    } catch (error) {
      $('#gm-location-status').textContent = 'Adres aranamadı: '+(error.message||'bağlantı hatası');
    }
  }

  function useGeolocation() {
    if (!navigator.geolocation) { $('#gm-location-status').textContent = 'Bu cihaz konum paylaşımını desteklemiyor.'; return; }
    $('#gm-location-status').textContent = 'Konum izni bekleniyor…';
    navigator.geolocation.getCurrentPosition(position=>{
      addTemporary(position.coords.latitude,position.coords.longitude,'Konumum');
    },error=>{
      $('#gm-location-status').textContent = error.code===1?'Konum izni verilmedi.':'Konum alınamadı: '+error.message;
    },{enableHighAccuracy:true,timeout:12000,maximumAge:60000});
  }

  function saveCustom() {
    const name = $('#gm-custom-name').value.trim();
    const lat = Number($('#gm-custom-lat').value), lon = Number($('#gm-custom-lon').value);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon) || lat<35 || lat>43 || lon<25 || lon>45) {
      $('#gm-location-status').textContent = 'Ad girin ve Türkiye kontrol aralığında koordinat kullanın.';
      return;
    }
    const point = {name,lat,lon,province:'Özel nokta'};
    state.custom.push(point);
    try { localStorage.setItem(storageKey,JSON.stringify(state.custom)); } catch {}
    populateCustomOptions(); populateCustomList();
    setPoint(Object.assign({customIndex:state.custom.length-1},point),null,true);
    $('#gm-custom-name').value=''; $('#gm-custom-lat').value=''; $('#gm-custom-lon').value='';
    $('#gm-location-status').textContent = 'Özel nokta bu cihazda kaydedildi.';
  }

  function deleteCustom(index) {
    state.custom.splice(index,1);
    try { localStorage.setItem(storageKey,JSON.stringify(state.custom)); } catch {}
    populateCustomOptions(); populateCustomList();
    if (state.point && state.point.customIndex===index) setPoint(E.PT[0],0,false);
    else if (state.point && state.point.customIndex>index) state.point.customIndex--;
  }

  function initMap() {
    const host = $('#gm-map');
    if (!host || state.mapReady) return;
    if (window.L && !window.LF) window.LF = window.L;
    const LF = window.LF;
    if (!LF || typeof LF.map !== 'function') {
      state.mapFallback = true;
      drawFallbackMap();
      state.mapReady = true;
      return;
    }
    try {
      const map = LF.map(host,{preferCanvas:true,scrollWheelZoom:false,zoomControl:true}).setView([40.76,30.85],8);
      const street = LF.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:18,attribution:'© OpenStreetMap'});
      const satellite = LF.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:18,attribution:'Tiles © Esri'});
      street.addTo(map);
      LF.control.layers({'OpenStreetMap':street,'Esri uydu':satellite},null,{collapsed:true}).addTo(map);
      state.map=map;
      state.streetLayer=street;
      state.satelliteLayer=satellite;
      state.markerLayer=LF.layerGroup().addTo(map);
      state.mapReady=true;
      map.on('click',event=>addTemporary(event.latlng.lat,event.latlng.lng,'Haritadan seçilen nokta'));
      renderMapMarkers();
      setTimeout(()=>map.invalidateSize(),100);
    } catch {
      state.mapFallback=true; state.mapReady=true; drawFallbackMap();
    }
  }

  function drawFallbackMap() {
    const host = $('#gm-map');
    if (!host) return;
    const x = lon => 28 + (lon-29.45)/2.95*544;
    const y = lat => 28 + (41.2-lat)/1.15*390;
    const markers = E.PT.map((p,i)=>'<circle cx="'+x(p[3])+'" cy="'+y(p[2])+'" r="5" fill="'+E.lpiClass(profileResult(p[4],p[5]).lpi).color+'" stroke="#f5fbff" stroke-width="1.5" data-fallback-index="'+i+'"><title>'+esc(p[0])+'</title></circle>').join('');
    const customMarkers = state.custom.map((p,i)=>'<circle cx="'+x(p.lon)+'" cy="'+y(p.lat)+'" r="6" fill="#65dfc3" stroke="#f5fbff" stroke-width="2" data-fallback-custom="'+i+'"><title>'+esc(p.name)+'</title></circle>').join('');
    host.innerHTML = '<svg viewBox="0 0 600 450" role="img" aria-label="Örnek konumların yedek şematik haritası"><defs><pattern id="gm-grid" width="50" height="50" patternUnits="userSpaceOnUse"><path d="M50 0H0V50" fill="none" stroke="#7892a4" stroke-opacity=".18"/></pattern></defs><rect width="600" height="450" fill="#10293a"/><rect width="600" height="450" fill="url(#gm-grid)"/><path d="M0 45 Q100 25 180 70 T360 55 T600 80 V0 H0Z" fill="#18526a" opacity=".65"/><path d="M0 380 Q140 330 260 385 T600 365 V450 H0Z" fill="#18526a" opacity=".6"/><ellipse cx="145" cy="270" rx="38" ry="18" fill="#24799b" opacity=".75"/><text x="145" y="274" fill="#e2f4ff" text-anchor="middle" font-size="10">Sapanca G.</text><text x="300" y="28" fill="#b8d2df" text-anchor="middle" font-size="11">Karadeniz</text><text x="280" y="430" fill="#b8d2df" text-anchor="middle" font-size="11">Marmara</text><text x="175" y="180" fill="#d7e7ef" font-size="13">Sakarya</text><text x="365" y="165" fill="#d7e7ef" font-size="13">Düzce</text><text x="475" y="240" fill="#d7e7ef" font-size="13">Bolu</text><text x="55" y="300" fill="#d7e7ef" font-size="12">Kocaeli</text><text x="120" y="365" fill="#d7e7ef" font-size="12">Bilecik</text>'+markers+customMarkers+'</svg><p class="gm-note">Leaflet yüklenemedi. Bu şematik haritada işaretleri seçebilir veya harita üzerinde geçici nokta oluşturabilirsiniz.</p>';
    const svg=host.querySelector('svg');
    if(svg)svg.addEventListener('click',event=>{const marker=event.target.closest('[data-fallback-index]');if(marker){const index=Number(marker.getAttribute('data-fallback-index'));if(E.PT[index])setPoint(E.PT[index],index,false);return;}const custom=event.target.closest('[data-fallback-custom]');if(custom){const index=Number(custom.getAttribute('data-fallback-custom'));if(state.custom[index])setPoint(Object.assign({customIndex:index},state.custom[index]),null,true);return;}const rect=svg.getBoundingClientRect();const px=(event.clientX-rect.left)/rect.width*600;const py=(event.clientY-rect.top)/rect.height*450;addTemporary(41.2-(py-28)/390*1.15,29.45+(px-28)/544*2.95,'Haritadan seçilen nokta');});
  }

  function renderMapMarkers() {
    if (!state.map || !state.markerLayer || !window.LF) return;
    const LF = window.LF;
    state.markerLayer.clearLayers();
    E.PT.forEach((point,index)=>{
      const result = profileResult(point[4],point[5]);
      const marker = LF.circleMarker([point[2],point[3]],{radius:6,color:'#e7f2f7',weight:1,fillColor:result.lpiClass.color,fillOpacity:.9,bubblingMouseEvents:false});
      marker.bindTooltip(point[0]+' · LPI '+fmt(result.lpi,1));
      marker.on('click',()=>setPoint(point,index,false));
      marker.addTo(state.markerLayer);
    });
    state.custom.forEach((point,index)=>{
      const profile = E.avgProfile(point.lat,point.lon);
      const result = E.calculate({layers:profile.layers,gw:profile.gw,mw:state.mw,pga:state.pga,building:state.building});
      const marker = LF.circleMarker([point.lat,point.lon],{radius:7,color:'#ffffff',weight:2,fillColor:result.lpiClass.color,fillOpacity:1,bubblingMouseEvents:false});
      marker.bindTooltip(point.name+' · LPI '+fmt(result.lpi,1));
      marker.on('click',()=>setPoint(Object.assign({customIndex:index},point),null,true));
      marker.addTo(state.markerLayer);
    });
  }

  function phaseText(progress) {
    if (progress<=0) return 'Deprem öncesi';
    if (progress<.2) return '1. Sarsıntı başlıyor';
    if (progress<.5) return '2. Su basıncı artıyor';
    if (progress<.85) return '3. Sıvılaşma: bina batıyor';
    return '4. Deprem sonrası durum';
  }

  function drawRecord() {
    const canvas = $('#gm-record');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if(!ctx)return;
    const w=canvas.width,h=canvas.height;
    ctx.clearRect(0,0,w,h);
    ctx.strokeStyle='rgba(150,180,200,.18)';ctx.lineWidth=1;
    for(let i=1;i<4;i++){ctx.beginPath();ctx.moveTo(0,h*i/4);ctx.lineTo(w,h*i/4);ctx.stroke();}
    ctx.strokeStyle='#62d7c4';ctx.lineWidth=2;ctx.beginPath();
    const amplitude=state.result&&state.result.valid?Math.min(1,state.pga*1.6):.3;
    for(let x=0;x<w;x++){
      const t=x/w*14;
      const envelope=state.simProgress>0?Math.min(1,state.simProgress*5):.45;
      const value=Math.sin(t*7)*Math.sin(t*1.2)*amplitude*envelope;
      const y=h/2+value*h*.42;
      if(x===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
    }
    ctx.stroke();
  }

  function drawSimulation(progress) {
    const canvas=$('#gm-canvas');
    if(!canvas)return;
    const width=Math.max(320,canvas.clientWidth||900),height=Math.max(240,Math.round(width*.6));
    const ratio=Math.min(2,window.devicePixelRatio||1);
    if(canvas.width!==Math.round(width*ratio)||canvas.height!==Math.round(height*ratio)){canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);}
    canvas.style.height=height+'px';
    const ctx=canvas.getContext('2d');
    if(!ctx)return;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const w=width,h=height,p=progress||0;
    const r=state.result&&state.result.valid?state.result:null;
    const settlement=r?r.settlement:0,angle=r?r.assessment.ang:0,lpi=r?r.lpi:0;
    const zoom=state.simZoom;
    ctx.clearRect(0,0,w,h);
    const sky=ctx.createLinearGradient(0,0,0,h*.55);sky.addColorStop(0,'#173e61');sky.addColorStop(1,'#9bc6d8');
    ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);
    ctx.fillStyle='#ffe6a3';ctx.beginPath();ctx.arc(w*.79,h*.13,Math.max(16,w*.025),0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#547a6a';ctx.beginPath();ctx.moveTo(0,h*.42);ctx.lineTo(w*.14,h*.23);ctx.lineTo(w*.27,h*.4);ctx.lineTo(w*.4,h*.21);ctx.lineTo(w*.58,h*.41);ctx.lineTo(w*.75,h*.24);ctx.lineTo(w,h*.42);ctx.closePath();ctx.fill();
    ctx.fillStyle='#365e54';ctx.beginPath();ctx.moveTo(0,h*.47);ctx.lineTo(w*.2,h*.32);ctx.lineTo(w*.34,h*.46);ctx.lineTo(w*.57,h*.3);ctx.lineTo(w*.77,h*.46);ctx.lineTo(w,h*.34);ctx.lineTo(w,h*.52);ctx.lineTo(0,h*.52);ctx.closePath();ctx.fill();
    if(state.simView==='2d'){
      draw2DSection(ctx,w,h,p,r);
    } else {
      draw3DScene(ctx,w,h,p,r);
    }
    ctx.fillStyle='rgba(4,16,26,.72)';ctx.fillRect(12,12,160,38);
    ctx.fillStyle='#eaf5fa';ctx.font='700 12px system-ui';ctx.fillText(state.simView==='3d'?'3B · PERSPEKTİF':'2B · ZEMİN KESİTİ',22,35);
    $('#gm-phase').textContent=phaseText(p);
    $('#gm-progress-label').textContent=Math.round(p*100)+'%';
    $('#gm-progress').style.width=(p*100)+'%';
    const pressure=Math.round(100*Math.min(1,p*(.2+Math.min(1,lpi/15)*.8)));
    $('#gm-pressure').style.width=pressure+'%';
    $('#gm-pressure-label').textContent='%'+pressure;
    drawRecord();
  }

  function draw3DScene(ctx,w,h,p,r) {
    const yaw=state.simYaw+(state.autoRotate?p*.45:0),pitch=state.simPitch,zoom=state.simZoom;
    const left=w*.12,top=h*.48,frontW=w*.65,depth=h*.12*zoom,blockH=h*.32*zoom;
    const shift=Math.sin(yaw)*depth;
    const skew=Math.sin(pitch)*depth*.45;
    const bottom=top+blockH;
    const layers=state.layers;
    let layerTop=0;
    layers.forEach((layer,i)=>{
      const d0=layerTop/20,d1=Math.min(1,layer[0]/20);
      const y0=top+d0*blockH,y1=top+d1*blockH;
      const clay=layer[3]===1,liq=state.result&&state.result.lp&&state.result.lp.minima[i]!==null&&state.result.lp.minima[i]<1;
      ctx.fillStyle=clay?'#8b5d45':(layer[1]>=40?'#858b91':'#b58b58');
      ctx.beginPath();ctx.moveTo(left+skew,y0);ctx.lineTo(left+frontW+skew,y0);ctx.lineTo(left+frontW+shift,y1);ctx.lineTo(left+shift,y1);ctx.closePath();ctx.fill();
      ctx.fillStyle=liq?'rgba(56,164,218,'+(.18+.3*p)+')':'rgba(35,25,16,.08)';
      ctx.fill();
      ctx.strokeStyle='rgba(255,255,255,.2)';ctx.stroke();
      for(let n=0;n<16;n++){
        const xx=left+((n*37+i*19)%97)/97*frontW+Math.sin(p*18+n)*p*5;
        const yy=y0+((n*17+i*11)%91)/91*Math.max(2,y1-y0);
        ctx.fillStyle=clay?'#694936':'#735b3d';ctx.fillRect(xx,yy,2.2,2.2);
      }
      layerTop=layer[0];
    });
    ctx.fillStyle='#9a7851';
    ctx.beginPath();ctx.moveTo(left+skew,top);ctx.lineTo(left+frontW+skew,top-12);ctx.lineTo(left+frontW+shift,top+depth-12);ctx.lineTo(left+shift,top+depth);ctx.closePath();ctx.fill();
    ctx.fillStyle='#566e48';ctx.beginPath();ctx.moveTo(left+skew,top);ctx.lineTo(left+frontW+skew,top-12);ctx.lineTo(left+frontW+shift,top+depth-12);ctx.lineTo(left+shift,top+depth);ctx.closePath();ctx.fill();
    ctx.save();ctx.strokeStyle='rgba(145,196,123,.55)';ctx.lineWidth=1;for(let g=1;g<9;g++){const gx=left+frontW*g/9;ctx.beginPath();ctx.moveTo(gx+skew,top-1);ctx.lineTo(gx+shift,top+depth);ctx.stroke();}for(let g=1;g<4;g++){const gy=top+depth*g/4;ctx.beginPath();ctx.moveTo(left+skew+(shift-skew)*g/4,gy-depth*g/4);ctx.lineTo(left+frontW+skew+(shift-skew)*g/4,gy-depth*g/4);ctx.stroke();}ctx.restore();
    ctx.strokeStyle='#3c454b';ctx.lineWidth=12;ctx.beginPath();ctx.moveTo(left+frontW*.06,top+depth*.72);ctx.lineTo(left+frontW*.9,top+depth*.72-3);ctx.stroke();ctx.strokeStyle='#e4d7a2';ctx.lineWidth=1;ctx.setLineDash([9,7]);ctx.beginPath();ctx.moveTo(left+frontW*.06,top+depth*.72);ctx.lineTo(left+frontW*.9,top+depth*.72-3);ctx.stroke();ctx.setLineDash([]);
    const waterY=top+Math.min(1,state.gw/20)*blockH;
    ctx.strokeStyle='#58c5ed';ctx.lineWidth=2;ctx.setLineDash([8,6]);ctx.beginPath();ctx.moveTo(left,waterY);ctx.lineTo(left+frontW+shift,waterY-10);ctx.stroke();ctx.setLineDash([]);
    ctx.fillStyle='#4a5056';ctx.fillRect(left-15,top-12,frontW+35,7);
    ctx.fillStyle='#6f9a56';ctx.fillRect(left-15,top-17,frontW+35,5);
    const settleY=Math.min(30,(r?r.settlement*100:0)*.3)*p;
    const lean=Math.min(14,(r?r.assessment.ang:0)*3)*p+Math.sin(yaw)*2;
    const bx=left+frontW*.49,by=top-8+settleY;
    ctx.save();ctx.translate(bx,by);ctx.rotate(lean*Math.PI/180);
    const bw=frontW*.14,bh=h*.27;
    ctx.fillStyle='rgba(0,0,0,.2)';ctx.beginPath();ctx.ellipse(0,5,bw*.8,8,0,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#d9e4e8';ctx.fillRect(-bw/2,-bh,bw,bh);
    ctx.fillStyle='#6c94ad';ctx.fillRect(-bw/2,-bh,bw,bh);
    ctx.fillStyle='#45677b';ctx.beginPath();ctx.moveTo(-bw/2,-bh);ctx.lineTo(0,-bh-17);ctx.lineTo(bw/2,-bh);ctx.closePath();ctx.fill();
    ctx.strokeStyle='#e4f0f4';ctx.lineWidth=2;ctx.strokeRect(-bw/2,-bh,bw,bh);
    const floors=Math.max(1,state.building.floors);
    for(let i=1;i<floors;i++){const y=-bh+bh*i/floors;ctx.beginPath();ctx.moveTo(-bw/2,y);ctx.lineTo(bw/2,y);ctx.stroke();}
    for(let i=0;i<floors;i++)for(let j=0;j<2;j++){ctx.fillStyle='#b9e2ec';ctx.fillRect(-bw*.32+j*bw*.38,-bh+bh*(i+.25)/floors,bw*.17,bh*.15/floors);}
    ctx.fillStyle='#3b657e';ctx.fillRect(-bw*.1,-bh*.17,bw*.2,bh*.17);
    ctx.fillStyle='#8b6b49';ctx.fillRect(-bw*.62,0,bw*1.24,5);
    ctx.restore();
    for(let i=0;i<4;i++){
      const tx=left+frontW*(.08+i*.25);
      ctx.fillStyle='#76563b';ctx.fillRect(tx,top-38,4,25);
      ctx.fillStyle='#3e7958';ctx.beginPath();ctx.arc(tx+2,top-42,13,0,Math.PI*2);ctx.fill();
    }
    if(p>.15&&r&&r.lpi>0){
      ctx.strokeStyle='#d85c4b';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(left+frontW*.16,top-16);ctx.lineTo(left+frontW*.2,top-8);ctx.lineTo(left+frontW*.24,top-15);ctx.stroke();
      for(let i=0;i<4;i++){const x=left+frontW*(.12+i*.2);const rise=(p*45+i*7)%55;ctx.fillStyle='rgba(65,173,222,'+(.5*(1-p*.4))+')';ctx.beginPath();ctx.arc(x,top-20-rise,2.5,0,Math.PI*2);ctx.fill();}
      for(let i=0;i<3;i++){const sx=left+frontW*(.31+i*.22),sy=top-9;const rise=8+p*18;ctx.fillStyle='#c69a68';ctx.beginPath();ctx.moveTo(sx-9,sy);ctx.lineTo(sx,sy-rise);ctx.lineTo(sx+10,sy);ctx.closePath();ctx.fill();ctx.fillStyle='rgba(95,196,232,.8)';ctx.beginPath();ctx.arc(sx+13,sy-rise-5,2.5,0,Math.PI*2);ctx.fill();}
      if(p>.4){const px=left+frontW*.78,py=top-7;ctx.fillStyle='rgba(57,161,210,.55)';ctx.beginPath();ctx.ellipse(px,py,24*p,5*p,0,0,Math.PI*2);ctx.fill();ctx.strokeStyle='rgba(142,220,246,.75)';ctx.lineWidth=1;for(let wave=1;wave<4;wave++){ctx.beginPath();ctx.ellipse(px,py,10*p+wave*7,2*p+wave*1.5,0,0,Math.PI*2);ctx.stroke();}}
    }
    ctx.fillStyle='#e6f3f7';ctx.font='11px system-ui';ctx.fillText('Yeraltı suyu · '+fmt(state.gw,1)+' m',left,waterY-8);
    ctx.fillText('Zemin bloğu · 0–20 m',left,top+blockH+22);
  }

  function draw2DSection(ctx,w,h,p,r) {
    const x=w*.12,y=h*.28,width=w*.72,height=h*.55;
    let top=0;
    state.layers.forEach((layer,i)=>{
      const bottom=Math.min(20,layer[0]),y0=y+top/20*height,y1=y+bottom/20*height;
      const min=state.result&&state.result.lp?state.result.lp.minima[i]:null;
      ctx.fillStyle=layer[3]?'#8b5d45':(layer[1]>=40?'#858b91':'#b58b58');
      ctx.fillRect(x,y0,width,y1-y0);
      if(min!==null&&min<1){ctx.fillStyle='rgba(51,158,215,'+(.18+.35*p)+')';ctx.fillRect(x,y0,width,y1-y0);}
      ctx.strokeStyle='rgba(255,255,255,.22)';ctx.strokeRect(x,y0,width,y1-y0);
      ctx.fillStyle='#f5f9fb';ctx.font='11px system-ui';ctx.fillText('N60 '+layer[1]+' · '+(layer[3]?'Kil':'Kum/silt'),x+9,y0+17);
      if(min!==null&&min<1){ctx.fillStyle='#ffb1d0';ctx.fillRect(x+width-82,y0+4,74,19);ctx.fillStyle='#44182d';ctx.fillText('FS < 1',x+width-69,y0+18);}
      for(let n=0;n<18;n++){const gx=x+(n*43+i*11)%Math.max(1,width),gy=y0+((n*17)%Math.max(1,y1-y0));ctx.fillStyle='#684f34';ctx.fillRect(gx,gy,2,2);}
      top=bottom;
    });
    const waterY=y+Math.min(1,state.gw/20)*height;
    ctx.strokeStyle='#65d2f6';ctx.lineWidth=2;ctx.setLineDash([8,5]);ctx.beginPath();ctx.moveTo(x,waterY);ctx.lineTo(x+width,waterY);ctx.stroke();ctx.setLineDash([]);
    const sink=Math.min(35,(r?r.settlement*100:0)*.35)*p,lean=Math.min(16,(r?r.assessment.ang:0)*3)*p;
    ctx.save();ctx.translate(x+width*.52,y-sink);ctx.rotate(lean*Math.PI/180);
    ctx.fillStyle='#5d91ad';ctx.fillRect(-24,-110,48,105);ctx.strokeStyle='#e4f0f4';ctx.strokeRect(-24,-110,48,105);
    for(let i=1;i<state.building.floors;i++){const yy=-110+105*i/state.building.floors;ctx.beginPath();ctx.moveTo(-24,yy);ctx.lineTo(24,yy);ctx.stroke();}
    ctx.fillStyle='#c1e6f0';for(let i=0;i<state.building.floors;i++){ctx.fillRect(-15,-102+i*105/state.building.floors,10,9);ctx.fillRect(5,-102+i*105/state.building.floors,10,9);}
    ctx.restore();
    if(p>.25&&r&&r.lpi>0){
      ctx.strokeStyle='#d85c4b';ctx.lineWidth=2;for(let i=0;i<5;i++){const xx=x+width*(.08+i*.18);ctx.beginPath();ctx.moveTo(xx,y);ctx.lineTo(xx+5,y-10);ctx.lineTo(xx+12,y);ctx.stroke();}
      for(let i=0;i<15;i++){const xx=x+(i*71)%width,yy=y+height*(.25+((i*23)%70)/100)-p*25*((i%3)+1);ctx.fillStyle='rgba(116,204,235,.8)';ctx.beginPath();ctx.arc(xx,yy,2,0,Math.PI*2);ctx.fill();}
      ctx.fillStyle='rgba(185,155,119,.25)';ctx.beginPath();ctx.ellipse(x+width*.35,y-7,50*p,13*p,0,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='rgba(199,163,119,.7)';for(let i=0;i<4;i++){const sx=x+width*(.15+i*.2);ctx.beginPath();ctx.moveTo(sx-7,y+2);ctx.lineTo(sx,y-10-p*13);ctx.lineTo(sx+8,y+2);ctx.closePath();ctx.fill();}
    }
    ctx.fillStyle='#edf6fa';ctx.font='12px system-ui';ctx.fillText('Su seviyesi '+fmt(state.gw,1)+' m',x+width+8,waterY+4);
  }

  function animateSimulation() {
    if (state.simFrame) cancelAnimationFrame(state.simFrame);
    if (reducedMotion) {
      state.simProgress=1;drawSimulation(1);return;
    }
    state.simProgress=0;
    const start=performance.now();
    const step=now=>{
      state.simProgress=Math.min(1,(now-start)/10000);
      drawSimulation(state.simProgress);
      if(state.simProgress<1)state.simFrame=requestAnimationFrame(step);
      else state.simFrame=0;
    };
    state.simFrame=requestAnimationFrame(step);
  }

  function toggleAutoRotate(enabled) {
    state.autoRotate=enabled;
    if(state.rotateFrame)cancelAnimationFrame(state.rotateFrame);
    if(enabled){
      const step=()=>{
        if(!state.autoRotate)return;
        state.simYaw+=.0025;
        drawSimulation(state.simProgress);
        state.rotateFrame=requestAnimationFrame(step);
      };
      state.rotateFrame=requestAnimationFrame(step);
    }
  }

  function downloadCSV() {
    const rows=[['Örnek','Katman','Alt sınır (m)','SPT N60','İnce dane (%)','Kil mi','gw (m)','Mw','PGA (g)','Oturma (cm)','LPI','LPI sınıfı','TBDY özet uyarıları']];
    E.PROFILES.forEach((profile,index)=>{
      const result=profileResult(index,profile.gw);
      const warnings=E.structureWarnings(state.structure,result,state.building).map(x=>x.level+': '+x.title).join(' | ');
      profile.layers.forEach((layer,layerIndex)=>{
        rows.push([
          String.fromCharCode(65+index),String(layerIndex+1),layer[0],layer[1],layer[2],layer[3]?'Evet':'Hayır',
          profile.gw,state.mw,state.pga,result.settlement*100,result.lpi,result.lpiClass.name,warnings
        ]);
      });
    });
    const decimal=value=>typeof value==='number'?String(Number(value.toFixed(4))).replace('.',','):String(value==null?'':value);
    const csv='\uFEFF'+rows.map(row=>row.map(value=>'"'+decimal(value).replace(/"/g,'""')+'"').join(';')).join('\r\n');
    const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url;link.download='marmara-pulse-sekiz-ornek-zemin.csv';
    document.body.appendChild(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  function syncBuildingFromInputs() {
    const floors=Number($('#gm-floors').value),floorHeight=Number($('#gm-floor-height').value);
    state.building.floors=floors;state.building.floorHeight=floorHeight;
    state.building.bh=Number($('#gm-building-height').value);
    state.building.bw=Number($('#gm-building-width').value);
    state.building.df=Number($('#gm-differential').value);
    const idValues={
      concrete:'gm-concrete',steel:'gm-steel',columnShort:'gm-column-short',columnLong:'gm-column-long',bars:'gm-bars',barDia:'gm-bar-dia',
      stirrupDia:'gm-stirrup-dia',stirrupSpacing:'gm-stirrup-spacing',beamWidth:'gm-beam-width',beamHeight:'gm-beam-height',
      columns:'gm-columns',beams:'gm-beams',foundation:'gm-foundation',foundationDepth:'gm-foundation-depth',pileDepth:'gm-pile-depth'
    };
    Object.keys(idValues).forEach(key=>{const el=$('#'+idValues[key]);if(el)state.structure[key]=key==='steel'||key==='foundation'?el.value:Number(el.value);});
  }

  function updateInput(id,value) {
    const el=$('#'+id);
    if(el)el.value=value;
  }

  function handleClick(event) {
    const nav=event.target.closest('[data-gm-nav]');
    if(nav){const target=$('#'+nav.dataset.gmNav);if(target)target.scrollIntoView({behavior:reducedMotion?'auto':'smooth',block:'start'});return;}
    const soilTab=event.target.closest('[data-gm-soil-tab]');
    if(soilTab){state.soilTab=soilTab.dataset.gmSoilTab;if(state.soilTab==='average'){const profile=E.avgProfile(Array.isArray(state.point)?state.point[2]:state.point.lat,Array.isArray(state.point)?state.point[3]:state.point.lon);state.layers=E.cloneLayers(profile.layers);state.gw=profile.gw;state.mode='average';}else if(state.soilTab==='preset'){state.layers=E.cloneLayers(E.PROFILES[state.profileIndex].layers);state.gw=E.PROFILES[state.profileIndex].gw;state.mode='preset';}populateSoilControls();renderAll();return;}
    const compareTab=event.target.closest('[data-gm-compare-tab]');
    if(compareTab){state.compareTab=compareTab.dataset.gmCompareTab;renderComparison();return;}
    const simView=event.target.closest('[data-gm-sim-view]');
    if(simView){state.simView=simView.dataset.gmSimView;$$('[data-gm-sim-view]').forEach(x=>x.classList.toggle('is-active',x===simView));drawSimulation(state.simProgress);return;}
    const quick=event.target.closest('[data-gm-quick]');
    if(quick){const values=quick.dataset.gmQuick.split(',').map(Number);state.mw=values[0];state.pga=values[1];updateInput('gm-mw',state.mw);updateInput('gm-pga',state.pga);renderAll();return;}
    const delLayer=event.target.closest('[data-gm-delete-layer]');
    if(delLayer){if(state.layers.length<=1)return;state.layers.splice(Number(delLayer.dataset.gmDeleteLayer),1);state.mode='manual';state.soilTab='manual';populateSoilControls();renderAll();return;}
    const delCustom=event.target.closest('[data-gm-delete-custom]');
    if(delCustom){deleteCustom(Number(delCustom.dataset.gmDeleteCustom));return;}
    const selectProfile=event.target.closest('[data-gm-select-profile]');
    if(selectProfile){state.profileIndex=Number(selectProfile.dataset.gmSelectProfile);state.layers=E.cloneLayers(E.PROFILES[state.profileIndex].layers);state.gw=E.PROFILES[state.profileIndex].gw;state.mode='preset';state.soilTab='preset';populateSoilControls();renderAll();$('#gm-soil').scrollIntoView({behavior:'smooth'});return;}
    const action=event.target.closest('[data-gm-action]');
    if(!action)return;
    const name=action.dataset.gmAction;
    if(name==='gps')useGeolocation();
    else if(name==='search')searchAddress();
    else if(name==='custom-panel')$('#gm-custom-details').open=!$('#gm-custom-details').open;
    else if(name==='save-custom')saveCustom();
    else if(name==='use-average'){const p=E.avgProfile(Array.isArray(state.point)?state.point[2]:state.point.lat,Array.isArray(state.point)?state.point[3]:state.point.lon);state.layers=E.cloneLayers(p.layers);state.gw=p.gw;state.mode='average';state.soilTab='average';renderAll();}
    else if(name==='add-layer'){const last=state.layers[state.layers.length-1];state.layers.push([Math.min(40,last[0]+5),10,10,0]);state.mode='manual';state.soilTab='manual';populateSoilControls();renderAll();}
    else if(name==='reset-profile'){setProfileFromPoint();state.soilTab=state.mode;populateSoilControls();renderAll();}
    else if(name==='simulate')animateSimulation();
    else if(name==='zoom-in'){state.simZoom=Math.min(1.8,state.simZoom+.1);drawSimulation(state.simProgress);}
    else if(name==='zoom-out'){state.simZoom=Math.max(.65,state.simZoom-.1);drawSimulation(state.simProgress);}
    else if(name==='sim-reset'){state.simYaw=-.12;state.simPitch=.12;state.simZoom=1;state.simProgress=0;toggleAutoRotate(false);$('#gm-auto-rotate').checked=false;drawSimulation(0);}
    else if(name==='fullscreen'){const canvas=$('#gm-canvas');if(canvas.requestFullscreen){const request=canvas.requestFullscreen();if(request&&request.catch)request.catch(()=>{});}}
    else if(name==='map-layer'){if(state.map&&state.streetLayer&&state.satelliteLayer){state.mapLayer=state.mapLayer==='street'?'satellite':'street';if(state.mapLayer==='satellite'){state.map.removeLayer(state.streetLayer);state.satelliteLayer.addTo(state.map);}else{state.map.removeLayer(state.satelliteLayer);state.streetLayer.addTo(state.map);}action.textContent=state.mapLayer==='street'?'Uydu / Harita':'Harita / Uydu';}}
    else if(name==='region-refresh')renderRegion();
    else if(name==='csv')downloadCSV();
  }

  function handleChange(event) {
    const target=event.target;
    if(target.id==='gm-location-select'){chooseLocation(target.value);return;}
    if(target.id==='gm-profile-select'){state.profileIndex=Number(target.value);state.layers=E.cloneLayers(E.PROFILES[state.profileIndex].layers);state.gw=E.PROFILES[state.profileIndex].gw;state.mode='preset';renderAll();return;}
    if(target.id==='gm-mw'||target.id==='gm-pga'){state.mw=Number($('#gm-mw').value);state.pga=Number($('#gm-pga').value);renderAll();return;}
    if(target.id==='gm-gw'){state.gw=Number(target.value);renderAll();return;}
    if(target.id==='gm-compare-gw'){state.compareGw=Number(target.value);renderComparison();return;}
    if(target.id==='gm-single-profile'){state.compareSingle=Number(target.value);renderComparison();return;}
    if(target.id==='gm-left-profile'){state.compareLeft=Number(target.value);renderComparison();return;}
    if(target.id==='gm-right-profile'){state.compareRight=Number(target.value);renderComparison();return;}
    if(target.id==='gm-auto-rotate'){toggleAutoRotate(target.checked);return;}
    if(target.id==='gm-floors'){const floors=Number(target.value),fh=Number($('#gm-floor-height').value);updateInput('gm-building-height',floors*fh);syncBuildingFromInputs();renderAll();return;}
    if(target.id==='gm-floor-height'){const floors=Number($('#gm-floors').value);updateInput('gm-building-height',floors*Number(target.value));syncBuildingFromInputs();renderAll();return;}
    if(target.id==='gm-building-height'){const fh=Number($('#gm-floor-height').value);updateInput('gm-floors',Math.max(1,Math.round(Number(target.value)/fh)));syncBuildingFromInputs();renderAll();return;}
    if(target.id==='gm-building-width'||target.id==='gm-differential'||target.closest('.gm-building-grid')){syncBuildingFromInputs();renderAll();return;}
    if(target.dataset.layerIndex!=null){
      const index=Number(target.dataset.layerIndex),key=Number(target.dataset.layerKey);
      if(!state.layers[index])return;
      state.layers[index][key]=key===3?Number(target.value):Number(target.value);
      state.mode='manual';state.soilTab='manual';populateSoilControls();renderAll();return;
    }
  }

  function handleInput(event) {
    const target=event.target;
    if(target.id==='gm-building-width'||target.id==='gm-differential'||target.closest('.gm-building-grid')){syncBuildingFromInputs();renderAll();}
  }

  function initPointerControls() {
    const canvas=$('#gm-canvas');
    let dragging=false,lastX=0,lastY=0;
    canvas.addEventListener('pointerdown',event=>{dragging=true;lastX=event.clientX;lastY=event.clientY;canvas.setPointerCapture(event.pointerId);});
    canvas.addEventListener('pointermove',event=>{if(!dragging)return;const dx=event.clientX-lastX,dy=event.clientY-lastY;lastX=event.clientX;lastY=event.clientY;state.simYaw+=dx*.006;state.simPitch=Math.max(-.5,Math.min(.6,state.simPitch+dy*.004));drawSimulation(state.simProgress);});
    canvas.addEventListener('pointerup',()=>{dragging=false;});
    canvas.addEventListener('pointercancel',()=>{dragging=false;});
    canvas.addEventListener('wheel',event=>{event.preventDefault();state.simZoom=Math.max(.65,Math.min(1.8,state.simZoom+(event.deltaY<0?.08:-.08)));drawSimulation(state.simProgress);},{passive:false});
  }

  renderShell();
  root.addEventListener('click',handleClick);
  root.addEventListener('change',handleChange);
  root.addEventListener('input',handleInput);
  $('#gm-search-query').addEventListener('keydown',event=>{if(event.key==='Enter')searchAddress();});
  initPointerControls();
  renderAll();
  initMap();
  if (window.MutationObserver) {
    const view=document.getElementById('view-ground');
    if(view){state.mapObserver=new MutationObserver(()=>{if(view.classList.contains('active')){setTimeout(()=>{if(state.map)state.map.invalidateSize();drawSimulation(state.simProgress);},80);}});state.mapObserver.observe(view,{attributes:true,attributeFilter:['class']});}
  }
  window.addEventListener('resize',()=>{if(state.map)state.map.invalidateSize();drawSimulation(state.simProgress);});
  window.addEventListener('beforeunload',()=>{if(state.simFrame)cancelAnimationFrame(state.simFrame);if(state.rotateFrame)cancelAnimationFrame(state.rotateFrame);});
  if(state.mapFallback)drawFallbackMap();
})();
