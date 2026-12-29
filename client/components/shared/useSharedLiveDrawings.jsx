const React=require('react');
const {useEffect,useRef,useState}=React;
const {authFetch}=require('../../helper');
const {snapshot,fingerprint,mergeSharedDrawings,acceptSharedDrawingResponse}=require('../../utils/sharedLiveDrawings');
const {isLinkedId}=require('../../utils/chartLevelAlerts');
const {guardDrawingGesture}=require('../../utils/drawingGestureGuard');
const {drawingReadEligible,recordDrawingReadFailure,clearDrawingReadFailure,releaseDrawingNetworkRetries}=require('../../utils/chartReadRecovery');
const {boundedRead}=require('../../utils/recovery');
const request=(action,body={},signal)=>action==='read'
 ?boundedRead('drawings',signal,10000,child=>send(action,body,child))
 :send(action,body,signal);
async function send(action,body,signal){
 const r=await authFetch('/api/backtesting/live-drawings/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
 if(action==='read'&&!r.ok)throw Object.assign(Error('Drawing read unavailable.'),{status:r.status});
 const value=await r.json();
 if(r.status===409&&acceptSharedDrawingResponse(value))return {conflict:true,value};
 if(!r.ok||!acceptSharedDrawingResponse(value)){const error=Error(value?.error||'Drawing synchronization failed.');error.status=r.status;throw error;}
 return {conflict:false,value};
}
function useSharedLiveDrawings({sourceId,visible,gridRef,ready,marketFor,remember,canRead,revision}){
 const config=useRef(null),states=useRef(new Map()),mounted=useRef(false),pointer=useRef(false),applyRef=useRef(false),[version,update]=useState(0);
 config.current={sourceId,visible,gridRef,ready,marketFor,remember,canRead};
 const changed=()=>{if(mounted.current)update(v=>v+1);};
 const keyFor=(source,contract)=>JSON.stringify([source,contract]);
 const get=(source,contract)=>{
  const key=keyFor(source,contract);
  if(!states.current.has(key))states.current.set(key,{source,contract,server:null,pending:null,reading:false,writing:false,error:'',conflict:false,readFailed:false,readFailures:0,readRetryAt:0});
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
  if(s.writing||s.reading||!s.server||!s.pending||s.conflict||s.readFailed)return;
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
 const read=async(s,manual=false)=>{
  if(!drawingReadEligible(s,Date.now(),manual))return;
  const prior=s.server;
  s.reading=true;changed();
  try{
   const {value}=await request('read',{sourceId:s.source,contractId:s.contract});
   clearDrawingReadFailure(s);
   // A local edit before the initial load must never replace an unseen
   // server set. Retain it and require an explicit resolution.
   if(s.pending&&(!prior||prior.revision!==value.revision)){s.conflict=true;s.error='Drawings changed while synchronizing. Your edits are retained locally; choose which version to keep.';}
   else s.error='';
   s.server=value;
  }catch(e){recordDrawingReadFailure(s,e,Date.now());}
  finally{s.reading=false;apply(s);changed();if(s.pending&&!s.conflict&&!s.error)void flush(s);}
 };
 const capture=w=>{
  const c=config.current;if(applyRef.current||!c.visible||!c.sourceId||!c.ready.current||!c.canRead(w))return;
  const contract=c.marketFor(w.getSymbol())?.key;if(!contract)return;
  const s=get(c.sourceId,contract),local=snapshot(w.getChart().getDrawings());
  if(fingerprint(local)===fingerprint(s.pending??s.server?.drawings??null))return;
  s.pending=local;changed();
  if(!s.server||s.readFailed){if(!s.reading)void read(s);return;}
  if(!s.conflict)void flush(s);
 };
 const tick=()=>{
  const c=config.current;if(!c.visible||!c.sourceId||!c.ready.current)return;
  const seen=new Set();
  for(const w of c.gridRef.current?.getWidgets()||[]){
   if(!c.canRead(w))continue;
   const contract=c.marketFor(w.getSymbol())?.key;if(!contract||seen.has(contract))continue;seen.add(contract);
   const s=get(c.sourceId,contract);
   if(!s.server&&!s.error||s.readFailed)void read(s);else if(s.server&&!s.pending&&!s.error)apply(s);
  }
 };
 useEffect(()=>{
  mounted.current=true;
  if(!sourceId||!visible)return()=>{mounted.current=false;};
  const stopGesture=guardDrawingGesture(window,pointer,tick);
  const timer=setInterval(()=>{
   const c=config.current;if(!c.visible)return;
   for(const s of states.current.values())if(peers(s).length&&!pointer.current&&drawingReadEligible(s,Date.now()))void read(s);
   tick();
  },3000);
  // Back on the server after a network loss: read now, not at the retry time.
  const stopReachable=require('../../utils/recovery').onServerReachable(()=>{
   if(!releaseDrawingNetworkRetries(states.current.values())||pointer.current)return;
   for(const s of states.current.values())if(peers(s).length&&drawingReadEligible(s,Date.now()))void read(s);
   tick();
  });
  tick();
  return()=>{mounted.current=false;clearInterval(timer);stopReachable();stopGesture();};
 },[sourceId,visible]);
 useEffect(tick,[sourceId,visible,revision]);
 const active=[...states.current.values()].filter(s=>s.source===sourceId&&peers(s).length);
 const issue=active.find(s=>s.error),loading=active.some(s=>!s.server&&!s.error);
 const ui=visible&&sourceId&&(issue||loading)?<div className="shrink-0 border-b border-border px-2 py-1 text-xs text-warning" role="status">
  {issue?<><span>{issue.error}</span>{issue.conflict?<><button type="button" className="ml-2 underline" onClick={()=>{issue.pending=null;issue.conflict=false;issue.error='';apply(issue);changed();}}>Use shared drawings</button><button type="button" className="ml-2 underline" onClick={()=>{issue.conflict=false;void flush(issue);}}>Keep my drawings</button></>:<button type="button" className="ml-2 underline" onClick={()=>{if(issue.readFailed){void read(issue,true);}else{issue.error='';if(issue.pending&&issue.server)void flush(issue);else void read(issue,true);}}}>Retry</button>}</>:<>Synchronizing chart drawings…</>}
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
