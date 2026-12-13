const React=require('react');
const {useEffect,useRef,useState}=React;
const {authFetch}=require('../../helper');
const {snapshot,fingerprint,mergeSharedDrawings,acceptSharedDrawingResponse}=require('../../utils/sharedLiveDrawings');
const {isLinkedId}=require('../../utils/chartLevelAlerts');
async function request(action,body){
 const r=await authFetch('/api/backtesting/live-drawings/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const value=await r.json();
 if(r.status===409&&acceptSharedDrawingResponse(value))return {conflict:true,value};
 if(!r.ok||!acceptSharedDrawingResponse(value))throw Error(value?.error||'Drawing synchronization failed.');
 return {conflict:false,value};
}
function useSharedLiveDrawings({sourceId,visible,gridRef,ready,marketFor,remember,canRead,revision}){
 const config=useRef(null),states=useRef(new Map()),mounted=useRef(false),pointer=useRef(false),applyRef=useRef(false),[version,update]=useState(0);
 config.current={sourceId,visible,gridRef,ready,marketFor,remember,canRead};
 const changed=()=>{if(mounted.current)update(v=>v+1);};
 const keyFor=(source,contract)=>JSON.stringify([source,contract]);
 const get=(source,contract)=>{
  const key=keyFor(source,contract);
  if(!states.current.has(key))states.current.set(key,{source,contract,server:null,pending:null,reading:false,writing:false,error:'',conflict:false});
  return states.current.get(key);
 };
 const peers=s=>{
  const c=config.current;
  if(!c.visible||c.sourceId!==s.source||!c.ready.current)return [];
  return (c.gridRef.current?.getWidgets()||[]).filter(w=>c.canRead(w)&&c.marketFor(w.getSymbol())?.key===s.contract);
 };
 const apply=s=>{
  if(!s.server||s.pending||s.error||s.reading||s.writing||pointer.current||document.querySelector('dialog[open]')||[...document.querySelectorAll('.tcw-dialog')].some(el=>el.getClientRects().length))return;
  applyRef.current=true;
  try{
   for(const w of peers(s)){
    const chart=w.getChart(),drawings=chart.getDrawings(),next=mergeSharedDrawings(drawings,s.server.drawings);
    if(next!==drawings){chart.setDrawings(JSON.parse(JSON.stringify(next)));config.current.remember(w,w.getSymbol());}
   }
  }finally{applyRef.current=false;}
 };
 const flush=async s=>{
  if(s.writing||s.reading||!s.server||!s.pending||s.conflict)return;
  s.writing=true;s.error='';changed();
  try{
   while(s.pending&&!s.conflict){
    const local=s.pending;
    const result=await request('write',{sourceId:s.source,contractId:s.contract,revision:s.server.revision,drawings:local});
    if(result.conflict){s.conflict=true;s.error='Drawings changed in another browser. Your edits are retained locally; reload shared drawings or explicitly keep this version.';s.server=result.value;break;}
    s.server=result.value;
    if(s.pending===local)s.pending=null;
   }
  }catch(e){s.error=e.message||'Drawings were not saved. Retry.';}
  finally{s.writing=false;apply(s);changed();}
 };
 const read=async s=>{
  if(s.reading||s.writing||s.pending&&s.server||s.conflict)return;
  const prior=s.server;
  s.reading=true;changed();
  try{
   const {value}=await request('read',{sourceId:s.source,contractId:s.contract});
   // A local edit before the initial load must never replace an unseen
   // server set. Retain it and require an explicit resolution.
   if(s.pending&&(!prior||prior.revision!==value.revision)){s.conflict=true;s.error='Drawings changed while synchronizing. Your edits are retained locally; choose which version to keep.';}
   else s.error='';
   s.server=value;
  }catch(e){s.error=e.message||'Could not load shared drawings.';}
  finally{s.reading=false;apply(s);changed();if(s.pending&&!s.conflict&&!s.error)void flush(s);}
 };
 const capture=w=>{
  const c=config.current;if(applyRef.current||!c.visible||!c.sourceId||!c.ready.current||!c.canRead(w))return;
  const contract=c.marketFor(w.getSymbol())?.key;if(!contract)return;
  const s=get(c.sourceId,contract),local=snapshot(w.getChart().getDrawings());
  if(fingerprint(local)===fingerprint(s.pending??s.server?.drawings??null))return;
  s.pending=local;changed();
  if(!s.server){if(!s.reading)void read(s);return;}
  if(!s.conflict)void flush(s);
 };
 const tick=()=>{
  const c=config.current;if(!c.visible||!c.sourceId||!c.ready.current)return;
  const seen=new Set();
  for(const w of c.gridRef.current?.getWidgets()||[]){
   if(!c.canRead(w))continue;
   const contract=c.marketFor(w.getSymbol())?.key;if(!contract||seen.has(contract))continue;seen.add(contract);
   const s=get(c.sourceId,contract);
   if(!s.server&&!s.error)void read(s);else if(s.server&&!s.pending&&!s.error)apply(s);
  }
 };
 useEffect(()=>{
  mounted.current=true;
  if(!sourceId||!visible)return()=>{mounted.current=false;};
  const down=()=>{pointer.current=true;},up=()=>{pointer.current=false;queueMicrotask(tick);};
  window.addEventListener('pointerdown',down,true);window.addEventListener('pointerup',up,true);window.addEventListener('pointercancel',up,true);
  const timer=setInterval(()=>{
   const c=config.current;if(!c.visible)return;
   for(const s of states.current.values())if(peers(s).length&&!s.pending&&!s.error&&!pointer.current)void read(s);
   tick();
  },3000);
  tick();
  return()=>{mounted.current=false;clearInterval(timer);window.removeEventListener('pointerdown',down,true);window.removeEventListener('pointerup',up,true);window.removeEventListener('pointercancel',up,true);pointer.current=false;};
 },[sourceId,visible]);
 useEffect(tick,[sourceId,visible,revision]);
 const active=[...states.current.values()].filter(s=>s.source===sourceId&&peers(s).length);
 const issue=active.find(s=>s.error),loading=active.some(s=>!s.server&&!s.error);
 const ui=visible&&sourceId&&(issue||loading)?<div className="shrink-0 border-b border-border px-2 py-1 text-xs text-warning" role="status">
  {issue?<><span>{issue.error}</span>{issue.conflict?<><button type="button" className="ml-2 underline" onClick={()=>{issue.pending=null;issue.conflict=false;issue.error='';apply(issue);changed();}}>Use shared drawings</button><button type="button" className="ml-2 underline" onClick={()=>{issue.conflict=false;void flush(issue);}}>Keep my drawings</button></>:<button type="button" className="ml-2 underline" onClick={()=>{issue.error='';if(issue.pending&&issue.server)void flush(issue);else void read(issue);}}>Retry</button>}</>:<>Synchronizing chart drawings…</>}
 </div>:null;
 const stateFor=w=>{const c=config.current,key=w&&c.marketFor(w.getSymbol())?.key;return c.sourceId&&key?get(c.sourceId,key):null;};
 const settled=s=>!!(s?.server&&!s.pending&&!s.writing&&!s.error&&!s.conflict);
 return {event:(w,kind,id)=>{if(!isLinkedId(id))capture(w);},ui,
  ready:w=>settled(stateFor(w)),
  linkDefinition:(w,id)=>{const s=stateFor(w);return settled(s)&&s.server.drawings.some(d=>d.id===id)?{originalDrawingId:id,revision:s.server.revision}:null;},
  converted:(w,value)=>{
   const s=stateFor(w);if(!s||!acceptSharedDrawingResponse(value))return;
   // Conversion was committed atomically on the server. A concurrent local
   // edit must not be overwritten; keep its draft and surface the conflict.
   if(s.pending){s.conflict=true;s.error='Drawings changed during alert creation. Choose which version to keep.';}
   s.server=value;apply(s);changed();
  }
 };
}
module.exports=useSharedLiveDrawings;
