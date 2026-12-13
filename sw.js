// Bag3r: guarda a casca do app para abrir rápido; mensagens nunca passam por aqui.
const C='bag3r-v7.7.0',SHELL=['./','index.html','app.js','vendor-supabase.js','termos.js','privacidade.html','games.js','icone.png','icone-512.png','manifest.json'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return;
 e.respondWith(fetch(e.request).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request)))});
// Aviso de ligação: "Atender" abre o app e já atende; "Recusar" avisa quem ligou; tocar no aviso abre a tela de atender.
self.addEventListener('notificationclick',e=>{if(e.notification.tag==='bag3r-ligacao'){const a=e.action==='atender'?'atender':e.action==='recusar'?'recusar':'';e.notification.close();
 e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(l=>{if(l.length){if(a)l[0].postMessage({t:a});return a==='recusar'?null:l[0].focus()}return clients.openWindow(a?'./?'+a:'./')}));return}
 const fam=e.notification.tag==='bag3r-alerta'||e.notification.tag==='bag3r-chamada'||e.notification.tag==='bag3r-aviso'||e.notification.tag==='bag3r-relatorio';e.notification.close();
 e.waitUntil(clients.matchAll({type:'window'}).then(l=>{if(l.length){if(fam)l[0].postMessage({t:'familia'});return l[0].focus()}return clients.openWindow(fam?'./?familia':'./')}))});
// Ligação recebida: o aviso fica na tela até a pessoa tocar e vibra forte (não diz quem liga: o servidor não sabe).
const UA=self.navigator.userAgent,IOS=/Safari/.test(UA)&&!/Chrome|Chromium|CriOS|Android/.test(UA);
const ACOES_LIG=[{action:'atender',title:'✅ Atender'},{action:'recusar',title:'❌ Recusar'}];
const VIB_LIG=[800,400,800,400,800,400,800,400,800,400,800];
const ALERTA='O botão “Mostrar pro responsável” foi acionado em uma conversa de que seu filho faz parte.';
self.addEventListener('push',e=>{let d=null;try{d=e.data&&e.data.json()}catch(_){}
 e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(l=>{
 if(d&&d.t==='alerta'){l.forEach(c=>c.postMessage({t:'alerta'}));
  return self.registration.showNotification('Bag3r · aviso para responsável',{body:ALERTA,icon:'icone.png',badge:'icone.png',tag:'bag3r-alerta',renotify:true,requireInteraction:true,vibrate:[300,100,300]})}
 if(d&&d.t==='chamada'){l.forEach(c=>c.postMessage({t:'alerta'}));
  return self.registration.showNotification('Bag3r · videochamada',{body:String(d.txt||'Seu filho iniciou uma chamada de vídeo.').slice(0,200),icon:'icone.png',badge:'icone.png',tag:'bag3r-chamada',renotify:true,vibrate:[300,100,300]})}
 if(d&&d.t==='aviso'){l.forEach(c=>c.postMessage({t:'alerta'}));
  return self.registration.showNotification('Bag3r · aviso',{body:String(d.txt||'Você tem um aviso novo no Bag3r.').slice(0,200),icon:'icone.png',badge:'icone.png',tag:'bag3r-aviso',renotify:true})}
 // no iPhone/Safari todo aviso precisa aparecer (senão a Apple corta os avisos); nos outros, com o app na tela a própria tela de ligação basta
 if(d&&d.t==='lig'){if(!IOS&&l.some(c=>c.visibilityState==='visible'))return;
  return self.registration.showNotification('Bag3r · ligação',{body:'Alguém está te ligando no Bag3r. Toque para atender.',icon:'icone.png',badge:'icone.png',tag:'bag3r-ligacao',renotify:true,requireInteraction:true,vibrate:VIB_LIG,actions:ACOES_LIG})}
 if(d&&d.t==='relatorio')return self.registration.showNotification('Bag3r · relatório do dia',{body:'Veja com quem seu filho conversou hoje e por quanto tempo.',icon:'icone.png',badge:'icone.png',tag:'bag3r-relatorio'});
 if(l.some(c=>c.visibilityState==='visible'))return;
 return self.registration.showNotification('Bag3r',{body:'Você tem mensagens novas.',icon:'icone.png',badge:'icone.png',tag:'bag3r-novas',renotify:true,vibrate:[200,100,200]})}))});
