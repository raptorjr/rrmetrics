// Same-origin account-only event relay; the provider bearer never enters the browser.
async function readMirrorEvents(key,connectionId,signal,onBatch,fetcher=fetch){
 if(!/^[a-f0-9]{64}$/.test(key||''))throw Error('Live access required.');
 const response=await fetcher('/api/live/mirror-events',{method:'POST',headers:{'Content-Type':'application/json','X-RR-Live-Key':key},body:JSON.stringify({connectionId}),credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
 if(!response.ok){const e=Error('User stream unavailable (HTTP '+response.status+')');e.status=response.status;throw e;}
 if(!response.body||!response.headers.get('content-type')?.includes('text/event-stream'))throw Error('Invalid event relay.');
 const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';
 const abort=()=>{void reader.cancel().catch(()=>{});};
 signal.addEventListener('abort',abort,{once:true});
 if(signal.aborted)abort();
 try{
  while(!signal.aborted){
   const {done,value}=await reader.read();if(done)break;
   buffer+=decoder.decode(value,{stream:true});
   if(buffer.length>2_000_000)throw Error('Event relay frame exceeds limit.');
   let match;
   while((match=/\r?\n\r?\n/.exec(buffer))){
    const frame=buffer.slice(0,match.index);buffer=buffer.slice(match.index+match[0].length);
    const data=frame.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trimStart()).join('\n');
    if(!data)continue;
    const batch=JSON.parse(data);
    if(!['connecting','connected','disconnected','revoked'].includes(batch?.status)||!Array.isArray(batch.trades)||typeof batch.dirty!=='boolean')throw Error('Invalid event relay batch.');
    if(!signal.aborted)onBatch(batch);
   }
  }
 }finally{signal.removeEventListener('abort',abort);await reader.cancel().catch(()=>{});reader.releaseLock();}
}
function mergeStreamTrades(previous,incoming,allowed,max=1000){
 const map=new Map(previous.filter(t=>allowed.has(t.accountId)).map(t=>[t.accountId+':'+t.id,t]));
 for(const t of incoming){
  if(!t||!allowed.has(t.accountId)||!Number.isSafeInteger(t.id)||!Number.isFinite(t.price)||!Number.isFinite(Date.parse(t.creationTimestamp)))continue;
  const k=t.accountId+':'+t.id;map.delete(k);map.set(k,t);
 }
 const rows=[...map.values()],truncated=rows.length>max;
 return {rows:rows.slice(-max),truncated};
}
module.exports={readMirrorEvents,mergeStreamTrades};
