const CACHE='asei-stock-entry-v131-definitive';
const CORE=['./','./index.html','./style.css?v=131d','./engine.js?v=131d','./xml-js.min.js','./export-folder.js?v=131d','./general-file.js?v=131d','./app.js?v=131d','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE.map(p=>new Request(new URL(p,self.registration.scope),{cache:"reload"})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('asei-stock-entry-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url),s=new URL(self.registration.scope);
 if(e.request.method!=='GET'||u.origin!==s.origin||!u.pathname.startsWith(s.pathname))return;
 e.respondWith(caches.open(CACHE).then(async c=>{if(e.request.mode==='navigate'){try{return await fetch(e.request)}catch{return c.match('./index.html')}}let r=await c.match(e.request);return r||fetch(e.request);}));
});
