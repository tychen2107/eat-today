const CACHE='eat-today-1.0.54';
const assets=['./','./index.html','./style.css','./app.js?v=1.0.54','./cloud.js?v=1.0.54','./ordering.js?v=1.0.54','./shared-list.css?v=1.0.36','./restaurant-links.js?v=1.0.54','./firebase-config.js','./manifest.webmanifest?v=1.0.36',
 ...['bento','dessert','snack','bar','title','button'].map(x=>'./'+x+'.webp'),'./banquet.webp?v=1.0.36','./icon-food-large-192.png','./icon-food-large-512.png','./icon-food-full-maskable-512.png','./eat-today-favicon-48.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(assets)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('eat-today-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==location.origin||!url.href.startsWith(self.registration.scope))return;
 const shared=event.request.mode==='navigate'&&['shareTitle','shareText','shareUrl'].some(key=>url.searchParams.has(key));
 if(shared)for(const key of ['shareTitle','shareText','shareUrl'])url.searchParams.delete(key);
 event.respondWith(fetch(shared?url.href:event.request).catch(async()=>{
  const cache=await caches.open(CACHE);
  return (await cache.match(event.request,{ignoreSearch:!url.searchParams.has('v')})) ||
    (event.request.mode==='navigate' ? await cache.match('./index.html') : null) ||
    new Response('',{status:503});
 }));
});
