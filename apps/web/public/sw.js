const CACHE='ordo-shell-v4';
self.addEventListener('install', event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  const response=await fetch('/',{cache:'reload'});
  if(!response.ok)throw Error('Shell unavailable');
  const html=await response.clone().text();
  await cache.put('/',response);
  const assets=Array.from(html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g),m=>m[1]);
  await cache.addAll(['/manifest.webmanifest','/ordo-mark.png',...assets]);
})()));
self.addEventListener('activate',event=>event.waitUntil(Promise.all([
  self.clients.claim(),caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('ordo-shell-')&&k!==CACHE).map(k=>caches.delete(k))))
])));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
  if(event.request.mode==='navigate')event.respondWith(fetch(event.request).catch(()=>caches.match('/')));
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

