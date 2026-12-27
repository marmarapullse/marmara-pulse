'use strict';
const CACHE='marmara-pulse-shell-v35';
const SHELL=['/','/pulse-v2.css','/pulse-v2.js','/interface.css','/pulse-redesign.css','/pulse-alert-ux.css','/pulse-alert-ux.js','/pulse-alert-detail.css','/pulse-alert-detail.js',
    '/research.html','/research.css','/research.js','/research-core.js','/ui-performance.css','/product-shell.css','/province-research.html','/province-research.js','/research-data-four-provinces.json','/station.html','/station-dashboard.js','/assets/marmara-pulse-alarm.mp3','/research.html','/research.css','/research.js','/research-core.js','/mta-geometry-validation.json','/research-regions.json','/ground-module.css','/ground-module.js'];
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    await Promise.allSettled(SHELL.map(url=>cache.add(new Request(url,{cache:'reload'}))));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin)return;
  // Never cache live catalogs, station metadata, waveforms, health or SSE/API responses.
  if(url.pathname.startsWith('/kandilli/')||url.pathname==='/stream'||url.pathname==='/health'||
     url.pathname==='/station-health'||url.pathname==='/early-warning-health'||
     url.pathname==='/sources'||url.pathname==='/history'||url.pathname==='/config')return;

  const shellPaths=new Set([
    '/','/index.html','/pulse-v2.css','/pulse-v2.js','/interface.css','/pulse-redesign.css','/ui-performance.css',
    '/pulse-alert-ux.css','/pulse-alert-ux.js','/pulse-alert-detail.css','/pulse-alert-detail.js','/ground-module.css','/ground-module.js','/research.html','/research.css','/research.js','/research-core.js','/product-shell.css','/mta-geometry-validation.json','/research-regions.json'
  ]);
  if(!shellPaths.has(url.pathname))return;

  const cachePath=(url.pathname==='/'||url.pathname==='/index.html')?'/':url.pathname;
  const cacheKey=new Request(url.origin+cachePath);
  const work=(async()=>{
    const cache=await caches.open(CACHE);
    const cached=await cache.match(cacheKey);
    const refresh=fetch(request,{cache:'no-store'}).then(response=>{
      if(response.ok) return cache.put(cacheKey,response.clone()).then(()=>response);
      return response;
    });
    if(cached) return {response:cached,refresh};
    try { return {response:await refresh,refresh:null}; }
    catch(error) {
      const fallback=await cache.match(cacheKey);
      if(fallback)return {response:fallback,refresh:null};
      throw error;
    }
  })();
  event.respondWith(work.then(result=>result.response));
  // When the shell is cached, complete the refresh after returning it immediately.
  event.waitUntil(work.then(result=>result.refresh||Promise.resolve()).catch(()=>{}));
});

// Open Marmara Pulse when the user taps a system notification.
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target = event.notification.data && event.notification.data.url || '/';
  event.waitUntil((async()=>{
    const windows = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for (const client of windows) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client) await client.navigate(target);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});