// Device-local UI intent only. Never a credential or a grant to trade.
const KEY='rr.live.connectionIntent.v1';
const scopeValid=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const modeValid=m=>['rest','websocket','websocket-market'].includes(m);
function readRecord(storage){
 try{const r=JSON.parse(storage?.getItem(KEY)??'null');
  if(!r||!scopeValid(r.scope)||!Array.isArray(r.providers)||r.providers.length>64)return null;
  const providers=r.providers.filter(p=>typeof p?.id==='string'&&p.id.length>0&&p.id.length<=128&&modeValid(p.mode));
  return {scope:r.scope,providers:[...new Map(providers.map(p=>[p.id,{id:p.id,mode:p.mode}])).values()]};
 }catch{return null;}
}
function createLiveConnectionIntent(storage,scope){
 const valid=scopeValid(scope);
 const read=()=>{const r=valid?readRecord(storage):null;return r?.scope===scope?r.providers:[];};
 const write=providers=>{if(!valid)return;try{storage?.setItem(KEY,JSON.stringify({scope,providers:providers.slice(0,64)}));}catch{}};
 return {
  restore:connections=>read().filter(p=>connections?.some(c=>c.id===p.id)),
  connect:(id,mode)=>{if(typeof id==='string'&&id.length>0&&id.length<=128&&modeValid(mode))write([...read().filter(p=>p.id!==id),{id,mode}]);},
  disconnect:id=>write(read().filter(p=>p.id!==id)),
  clear:()=>{if(valid&&readRecord(storage)?.scope===scope)try{storage?.removeItem(KEY);}catch{}}
 };
}
function browserLiveConnectionIntent(scope){let storage;try{storage=globalThis.localStorage;}catch{}return createLiveConnectionIntent(storage,scope);}
// No provider retry until authoritative local evidence shows renewal.
function providerResumeReady(paused,connection){return connection?.sessionAvailable===true&&scopeValid(connection.sessionVersion)&&connection.sessionVersion!==paused.version;}
module.exports={createLiveConnectionIntent,browserLiveConnectionIntent,providerResumeReady};
