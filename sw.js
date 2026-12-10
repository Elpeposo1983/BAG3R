// Bag3r: guarda a casca do app para abrir rápido; mensagens nunca passam por aqui.
const C='bag3r-v7.0.2',SHELL=['./','index.html','app.js','games.js','icone.png','icone-512.png','manifest.json'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return;
 e.respondWith(fetch(e.request).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request)))});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.matchAll({type:'window'}).then(l=>l.length?l[0].focus():clients.openWindow('./')))});
self.addEventListener('push',e=>{e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(l=>{
 if(l.some(c=>c.visibilityState==='visible'))return;
 return self.registration.showNotification('Bag3r',{body:'Você tem mensagens novas.',icon:'icone.png',badge:'icone.png',tag:'bag3r-novas',renotify:true,vibrate:[200,100,200]})}))});
