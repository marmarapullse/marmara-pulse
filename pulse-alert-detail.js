/* Marmara Pulse detailed warning view. Called only after the server's verified-warning gate. */
(function(){
'use strict';
let activeId='',alertMap=null,geoWatch=null,simulationTimer=null;
const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=(v,d=1)=>Number.isFinite(Number(v))?Number(v).toFixed(d):'—';
const time=v=>{const d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleString('tr-TR'):'Kaynakta paylaşılmadı';};
const km=(a,b,c,d)=>{const r=x=>x*Math.PI/180,R=6371,dl=r(c-a),dn=r(d-b),q=Math.sin(dl/2)**2+Math.cos(r(a))*Math.cos(r(c))*Math.sin(dn/2)**2;return 2*R*Math.asin(Math.sqrt(q));};
function close(){if(simulationTimer){clearInterval(simulationTimer);simulationTimer=null;}if(geoWatch&&navigator.geolocation?.clearWatch)navigator.geolocation.clearWatch(geoWatch);geoWatch=null;if(alertMap){try{alertMap.remove();}catch{}alertMap=null;}document.getElementById('mpVerifiedOverlay')?.remove();activeId='';}
function locateIfAllowed(){return new Promise(resolve=>{if(!navigator.geolocation||!navigator.permissions){resolve(null);return;}navigator.permissions.query({name:'geolocation'}).then(p=>{if(p.state!=='granted'){resolve(null);return;}navigator.geolocation.getCurrentPosition(x=>resolve({lat:x.coords.latitude,lon:x.coords.longitude,accuracy:x.coords.accuracy}),()=>resolve(null),{enableHighAccuracy:false,timeout:5000,maximumAge:120000});}).catch(()=>resolve(null));});}
function mapInit(msg,user){
 const host=document.getElementById('mpAlertMap');if(!host)return;
 const lat=Number(msg.lat),lon=Number(msg.lon);if(!window.L||!Number.isFinite(lat)||!Number.isFinite(lon)){host.innerHTML='<div style="padding:18px;color:#b9c9d8">Harita kütüphanesi yüklenemedi. <a style="color:#8de8df" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat='+lat+'&mlon='+lon+'#map=8/'+lat+'/'+lon+'">Deprem konumunu haritada aç</a></div>';return;}
 alertMap=L.map(host,{zoomControl:true,scrollWheelZoom:false}).setView([lat,lon],8);
 L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:18,attribution:'© OpenStreetMap'}).addTo(alertMap);
 const quake=L.circleMarker([lat,lon],{radius:11,color:'#ff6b72',weight:3,fillColor:'#ff414e',fillOpacity:.9}).addTo(alertMap).bindPopup('Deprem merkezi · M '+(Number.isFinite(Number(msg.magnitude??msg.mag))?num(msg.magnitude??msg.mag):'—'));
 if(user&&Number.isFinite(user.lat)&&Number.isFinite(user.lon)){L.circleMarker([user.lat,user.lon],{radius:8,color:'#8edfff',weight:3,fillColor:'#168bd0',fillOpacity:.9}).addTo(alertMap).bindPopup('Cihazınızın konumu (yaklaşık)');L.polyline([[lat,lon],[user.lat,user.lon]],{color:'#7ccde8',weight:2,dashArray:'6 7'}).addTo(alertMap);alertMap.fitBounds(L.latLngBounds([[lat,lon],[user.lat,user.lon]]).pad(.22),{maxZoom:9});}
 setTimeout(()=>alertMap&&alertMap.invalidateSize(),180);
}
function render(msg,isTest){
 const id=String(msg.eventId||('test-'+Date.now()));if(!isTest&&activeId===id)return;close();activeId=id;
 const mag=msg.magnitude??msg.mag,depth=msg.depthKm??msg.depth,lat=Number(msg.lat),lon=Number(msg.lon),place=msg.place||msg.location||msg.region||'Konum bilgisi paylaşılmadı';
 const coords=Number.isFinite(lat)&&Number.isFinite(lon),when=msg.originTime||msg.time||msg.timestamp||msg.eventTime;
 const overlay=document.createElement('section');overlay.id='mpVerifiedOverlay';overlay.className='mp-verified-screen'+(isTest?' mp-test-screen':'');overlay.setAttribute('role','alertdialog');overlay.setAttribute('aria-modal','true');
 overlay.innerHTML='<article class="mp-verified-card'+(isTest?' mp-test-card':'')+'"><div class="mp-verified-top"><span class="'+(isTest?'mp-test-label':'mp-verified-live')+'"><i></i> '+(isTest?'TEST MODU · SİMÜLASYON':'DOĞRULANMIŞ SİSMİK UYARI')+'</span><button class="mp-verified-close" type="button" data-mp-close>'+(isTest?'ALARM KAPAT':'Kapat ✕')+'</button></div><h2>'+(isTest?'Acil durum ekranı testi':'Deprem uyarısı')+'</h2><div class="mp-alert-intro">'+(isTest?'Bu ekran yalnızca arayüz denemesidir. Gerçek deprem verisi veya kamu uyarısı değildir.':'Yetkili doğrulama koşullarını geçen deprem uyarısı alındı. Resmî kurum duyurularını da takip edin.')+'</div><div class="mp-verified-mag"><strong>'+(Number.isFinite(Number(mag))?'M '+num(mag):'—')+'</strong><span>Kaynakta bildirilen deprem büyüklüğü</span></div><div class="mp-alert-grid"><div class="mp-alert-stat"><small>Merkez üssü</small><b>'+esc(place)+'</b></div><div class="mp-alert-stat"><small>Derinlik</small><b>'+(Number.isFinite(Number(depth))?num(depth)+' km':'Paylaşılmadı')+'</b></div><div class="mp-alert-stat"><small>Olay zamanı</small><b>'+esc(time(when))+'</b></div><div class="mp-alert-stat"><small>Enlem / boylam</small><b>'+(coords?num(lat,3)+'°, '+num(lon,3)+'°':'Paylaşılmadı')+'</b></div><div class="mp-alert-stat"><small>Cihazınıza uzaklık</small><b id="mpAlertDistance">Konum izni kontrol ediliyor…</b></div><div class="mp-alert-stat"><small>İstasyon doğrulaması</small><b>'+esc((new Set(msg.stationIds||[])).size)+' bağımsız istasyon</b></div></div><h3 style="margin:18px 0 8px">Deprem ve konum haritası</h3><div class="mp-alert-map" id="mpAlertMap"></div><div class="mp-alert-map-legend"><span><i></i> Deprem merkezi</span><span><i></i> Cihaz konumu (varsa)</span></div><section class="mp-alert-section"><h3>Bulunduğunuz yerde beklenen sarsıntı</h3><p id="mpAlertShaking">Bu uyarı paketinde doğrulanmış yerel yer hareketi tahmini bulunmuyor.</p><div class="mp-alert-estimate">Büyüklük ve uzaklıktan tek başına güvenilir hissedilme şiddeti çıkarılamaz. Zemin, derinlik ve yerel ölçümlerle doğrulanmış bir model olmadan şiddet seviyesi veya hasar tahmini gösterilmez.</div></section><section class="mp-alert-section"><h3>Şimdi ne yapmalısınız?</h3><ul><li><b>Çök–Kapan–Tutun:</b> Sağlam bir eşyanın yanında diz çökün, başınızı ve ensenizi koruyun, sarsıntı bitene kadar tutunun.</li><li>Pencerelerden, dolaplardan, devrilebilecek eşyalardan ve dış cephelerden uzak durun.</li><li>Sarsıntı sırasında merdivene veya asansöre yönelmeyin; balkona çıkmayın.</li><li>Sarsıntı bitince gaz kokusu, yangın veya hasar varsa güvenli şekilde uzaklaşın; hasarlı binaya tekrar girmeyin.</li><li>Acil durumlarda 112’yi arayın; telefon hatlarını gereksiz meşgul etmeyin.</li></ul></section><div class="mp-alert-actions"><a target="_blank" rel="noopener" href="https://www.afad.gov.tr/afadem-deprem">AFAD deprem güvenliği</a><a target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat='+ (coords?lat:'')+'&mlon='+(coords?lon:'')+'#map=8/'+(coords?lat:39.9)+'/'+(coords?lon:32.8)+'">Haritayı ayrı aç</a></div><div class="mp-verified-note">Kaynak: '+esc(msg.source||'—')+' · Algoritma: '+esc(msg.algorithmVersion||'—')+' · Olay: '+esc(msg.eventId||'TEST')+'. Marmara Pulse resmî kurum uyarılarının yerine geçmez.</div></article>';
 document.body.appendChild(overlay);overlay.addEventListener('click',e=>{if(e.target===overlay||e.target.closest('[data-mp-close]'))close();});if(isTest){const bottom=document.createElement('button');bottom.type='button';bottom.className='mp-test-close-bottom';bottom.textContent='●  ALARMI KAPAT';bottom.addEventListener('click',close);overlay.appendChild(bottom);}document.addEventListener('keydown',function key(e){if(e.key==='Escape'){close();document.removeEventListener('keydown',key);}});
 locateIfAllowed().then(user=>{if(!document.getElementById('mpAlertMap'))return;const d=document.getElementById('mpAlertDistance');if(user&&coords){d.textContent=km(user.lat,user.lon,lat,lon).toFixed(1)+' km (doğrusal)';}else d.textContent='Konum izni verilmedi';mapInit(msg,user);});
}
window.MarmaraPulseVerifiedAlert=msg=>render(msg||{},false);
async function showTestNotification(){
 if(!('Notification' in window)||Notification.permission!=='granted'||!('serviceWorker' in navigator))return;
 try{const registration=await navigator.serviceWorker.ready;await registration.showNotification('MARMARA PULSE · TEST UYARISI',{body:'M5.2 · Marmara Pulse alarm simülasyonu. Gerçek deprem değildir.',tag:'marmara-pulse-test-'+Date.now(),icon:'/icon-192.png',badge:'/icon-192.png',renotify:true,silent:false,requireInteraction:true,vibrate:[220,100,220,100,420],data:{url:'/'}});}catch(_){}
}
function initTestMap(){
 const host=document.getElementById('mpTestMap');if(!host||!window.L)return;
 const center=[40.72,29.92];
 const m=L.map(host,{zoomControl:false,scrollWheelZoom:false,dragging:false,doubleClickZoom:false}).setView(center,7);
 L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:16,attribution:'© OpenStreetMap'}).addTo(m);
 L.circle(center,{radius:115000,color:'#ff6b62',weight:2,dashArray:'8 8',fillColor:'#ff594f',fillOpacity:.08}).addTo(m);
 L.circleMarker(center,{radius:8,color:'#fff',weight:2,fillColor:'#ff594f',fillOpacity:1}).addTo(m).bindPopup('TEST merkez noktası');
 setTimeout(()=>m.invalidateSize(),120);
}
window.MarmaraPulseTestAlert=async function(){
 close();
 if('Notification' in window&&Notification.permission==='default'){try{await Notification.requestPermission();}catch(_){}}
 const overlay=document.createElement('section');
 overlay.id='mpVerifiedOverlay';overlay.className='mp-verified-screen mp-test-screen mp-countdown-screen';
 overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','mpCountdownTitle');
 overlay.innerHTML='<article class="mp-verified-card mp-test-card mp-countdown-card"><div class="mp-verified-top"><span class="mp-test-label"><i></i> TEST SİMÜLASYONU · 144 km</span><button class="mp-verified-close" type="button" data-mp-cancel>İPTAL ✕</button></div><h2 id="mpCountdownTitle">Yaklaşan sarsıntı</h2><div class="mp-countdown-box"><span>TAHMİNİ UYARI SÜRESİ</span><strong id="mpCountdownValue">16 sn</strong><small>Örnek büyüklük · M 5.2</small><b>● TEST UYARISI</b></div><div id="mpTestMap" class="mp-alert-map mp-countdown-map"></div><p class="mp-test-foot">Bu geri sayım tamamen yapaydır. Canlı istasyon verisi kullanılmaz, gerçek deprem algılanmaz ve kamuya gerçek uyarı gönderilmez.</p></article>';
 document.body.appendChild(overlay);
 overlay.addEventListener('click',e=>{if(e.target===overlay||e.target.closest('[data-mp-cancel]'))close();});
 initTestMap();
 try{if(typeof window.playVerifiedSiren==='function')await window.playVerifiedSiren(true);}catch(_){}
 try{if(navigator.vibrate)navigator.vibrate([180,90,180]);}catch(_){}
 let remaining=16;const value=overlay.querySelector('#mpCountdownValue');
 simulationTimer=setInterval(()=>{
  remaining--;if(value)value.textContent=remaining+' sn';
  if(remaining<=0){
   clearInterval(simulationTimer);simulationTimer=null;
   render({eventId:'TEST-SIMULASYON-'+Date.now(),magnitude:5.2,depthKm:10,place:'Marmara Denizi · TEST',lat:40.72,lon:29.92,originTime:new Date().toISOString(),stationIds:['TEST-1','TEST-2','TEST-3','TEST-4'],source:'Yapay simülasyon',algorithmVersion:'TEST'},true);
   try{if(navigator.vibrate)navigator.vibrate([220,100,220,100,420]);}catch(_){}
   showTestNotification();
   try{if(typeof window.playVerifiedSiren==='function')window.playVerifiedSiren(true);}catch(_){}
  }
 },1000);
};
document.addEventListener('click',event=>{const button=event.target.closest('#mp-alert-test');if(!button)return;event.preventDefault();window.MarmaraPulseTestAlert();});
})();