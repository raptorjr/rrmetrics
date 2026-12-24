// Online-only. Never cache private journal, charts or authenticated responses.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',()=>{});
self.addEventListener('push',event=>{
 let payload;try{payload=event.data?.json();}catch{}
 const n=payload?.web_push===8030?payload.notification:null;
 const target=new URL('/trades?tab=live',self.location.origin).href;
 // Declarative messages are handled natively where supported; the same
 // payload is rendered by older Push API implementations.
 event.waitUntil(self.registration.showNotification(typeof n?.title==='string'?n.title.slice(0,120):'RR Metrics',{
  body:typeof n?.body==='string'?n.body.slice(0,300):'You have an RR Metrics notification.',
  ...(typeof n?.tag==='string'?{tag:n.tag.slice(0,80)}:{}),
  data:{target}
 }));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const target=new URL('/trades?tab=live',self.location.origin).href;
 event.waitUntil((async()=>{
  const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const existing=clients.find(c=>c.url===target);
  if(existing)return existing.focus();
  return self.clients.openWindow(target);
 })());
});
