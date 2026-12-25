const CACHE='ordo-shell-v5';
// Keeps the page and the files it names together, so the saved copy always opens without a connection.
async function saveShell(response){
  const cache=await caches.open(CACHE);
  const html=await response.clone().text();
  const assets=Array.from(html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g),m=>m[1]);
  const missing=[];
  for(const file of ['/manifest.webmanifest','/ordo-mark.png',...assets])if(!await cache.match(file))missing.push(file);
  await cache.addAll(missing);
  await cache.put('/',response);
}
self.addEventListener('install', event=>event.waitUntil((async()=>{
  const response=await fetch('/',{cache:'reload'});
  if(!response.ok)throw Error('Shell unavailable');
  await saveShell(response);
})()));
self.addEventListener('activate',event=>event.waitUntil(Promise.all([
  self.clients.claim(),caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('ordo-shell-')&&k!==CACHE).map(k=>caches.delete(k))))
])));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
  if(event.request.mode==='navigate')event.respondWith((async()=>{
    try{
      const response=await fetch(event.request);
      if(response.ok&&url.pathname==='/')event.waitUntil(saveShell(response.clone()).catch(()=>{}));
      return response;
    }catch{return caches.match('/');}
  })());
  else if(url.pathname.startsWith('/assets/')||['/manifest.webmanifest','/ordo-mark.png'].includes(url.pathname)){
    event.respondWith((async()=>{
      const cached=await caches.match(event.request,{ignoreVary:true});
      if(cached)return cached;
      const response=await fetch(event.request);
      if(response.ok)(await caches.open(CACHE)).put(event.request,response.clone()).catch(()=>{});
      return response;
    })());
  }
});


self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const open=windows.find(client=>new URL(client.url).origin===self.location.origin);
    const requested=event.notification.data?.url;
    const target=['/#/history','/#/delivery'].includes(requested)?requested:'/#/inbox';
    if(open){await open.navigate(target);await open.focus();}else await self.clients.openWindow(target);
  })());
});

self.addEventListener('push',event=>event.waitUntil(self.registration.showNotification('ORDO updates',{
  body:'Open your inbox to review new updates.',tag:'ordo-activity',data:{url:'/#/inbox'},
})));

