/* Verified-warning presentation layer. It is invoked only after the core validator accepts a warning. */
(function(){
 'use strict';
 let activeId='';
 function safe(value,fallback='—'){return value===undefined||value===null||value===''?fallback:String(value);}
 function close(){const node=document.getElementById('mpVerifiedOverlay');if(node)node.remove();activeId='';}
 function focusMap(msg){
  try{
   if(typeof map!=='undefined'&&map&&Number.isFinite(Number(msg.lat))&&Number.isFinite(Number(msg.lon))){
    map.setView([Number(msg.lat),Number(msg.lon)],Math.max(map.getZoom(),8),{animate:true,duration:.8});
   }
  }catch(_){}
 }
 window.MarmaraPulseVerifiedAlert=function(msg){
  if(!msg||!msg.eventId||activeId===String(msg.eventId))return;
  activeId=String(msg.eventId);
  close();
  const overlay=document.createElement('section');
  overlay.id='mpVerifiedOverlay';overlay.className='mp-verified-screen';
  overlay.setAttribute('role','alertdialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','mpVerifiedTitle');
  const mag=Number.isFinite(Number(msg.magnitude))?Number(msg.magnitude):Number.isFinite(Number(msg.mag))?Number(msg.mag):null;
  const depth=Number.isFinite(Number(msg.depthKm))?Number(msg.depthKm):Number.isFinite(Number(msg.depth))?Number(msg.depth):null;
  const stationCount=Array.isArray(msg.stationIds)?new Set(msg.stationIds.map(String)).size:Number(msg.stationCount)||0;
  const place=safe(msg.place||msg.location||msg.region,'Konum doğrulandı');
  const coords=Number.isFinite(Number(msg.lat))&&Number.isFinite(Number(msg.lon))?Number(msg.lat).toFixed(3)+'°, '+Number(msg.lon).toFixed(3)+'°':'Konum doğrulandı';
  const facts=[
   ['İstasyon doğrulaması',stationCount+' bağımsız istasyon'],
   ['Kaynak',safe(msg.source)],
   ['Konum',coords],
   ['Derinlik',depth===null?'Paylaşılmadı':depth.toFixed(1)+' km'],
   ['Algoritma',safe(msg.algorithmVersion)],
   ['Olay kimliği',safe(msg.eventId)]
  ];
  overlay.innerHTML='<article class="mp-verified-card"><div class="mp-verified-top"><span class="mp-verified-live"><i></i> DOĞRULANMIŞ SİSMİK UYARI</span><button class="mp-verified-close" type="button" data-mp-close aria-label="Uyarıyı kapat">Kapat ✕</button></div><h2 id="mpVerifiedTitle">Deprem uyarısı</h2><p class="mp-verified-lead">İstasyon verileri, P-fazı ve olay konumu doğrulama koşullarını geçen yetkili uyarı paketi alındı.</p><div class="mp-verified-mag"><strong>'+(mag===null?'—':mag.toFixed(1))+'</strong><span>'+(mag===null?'Büyüklük verisi paylaşılmadı':'Doğrulanmış olay büyüklüğü · M')+'</span></div><div class="mp-verified-facts">'+facts.map(x=>'<div class="mp-verified-fact"><small>'+x[0]+'</small><b>'+x[1].replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))+'</b></div>').join('')+'</div><div class="mp-verified-note">Bu panel yalnızca sunucunun yetkilendirilmiş ve doğrulanmış warning paketiyle açılır. Tetik adayları, katalog kayıtları veya testler bu alarmı başlatmaz. Uygulama bildirimi resmî kurum uyarılarının yerine geçmez.</div></article>';
  document.body.appendChild(overlay);
  overlay.addEventListener('click',e=>{if(e.target===overlay||e.target.closest('[data-mp-close]'))close();});
  const onKey=e=>{if(e.key==='Escape'){close();document.removeEventListener('keydown',onKey);}};
  document.addEventListener('keydown',onKey);
  focusMap(msg);
  const closeBtn=overlay.querySelector('[data-mp-close]');if(closeBtn)closeBtn.focus();
 };
})();