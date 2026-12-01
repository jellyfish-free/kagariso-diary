// v0.3.3
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
const base=new URL('../../',self.registration.scope);
self.addEventListener('push',e=>e.waitUntil(self.registration.showNotification('いつか白紙に還るまで',{body:'日記帳に新しいお知らせがあります。',icon:new URL('push-icon-192.png',base).href,tag:'diary-update',data:{url:new URL('?notice=1',base).href}})));
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{const url=new URL('?notice=1',base).href;const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const c of list){if(c.url===url){await c.focus();return}}await self.clients.openWindow(url)})())});
