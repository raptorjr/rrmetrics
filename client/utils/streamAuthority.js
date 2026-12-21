// Stream verification authority (owner decision 2026-12-21).
// When on, an acknowledged native price move may be verified from the
// exact post-send User Hub event and a matching complete stream book,
// without a REST book. Automatic step-back: the first stream "missed" or
// "late" finding recorded by the REST shadow check after the time it was
// turned on switches it off until the owner turns it on again in Settings.
// Unknown reliability data (not loaded, request failed, stale) also counts
// as off: REST verification is always the fallback, never the other way.
const MAX_AGE_MS=120000;
let since=null,steppedBack=null,checkedAt=0,checking=null;const listeners=new Set();
let snapshot=null;
const notify=()=>{snapshot=null;for(const l of [...listeners])try{l();}catch{/* observers must not interrupt */}};
function validSince(v){return Number.isSafeInteger(v)&&v>0?v:null;}
function setStreamVerifiedSince(value){
 const next=validSince(value);if(next===since)return;
 since=next;steppedBack=null;checkedAt=0;notify();
}
// Pure: does any stream finding at or after `from` step verification back?
function stepBackFinding(findings,from){
 if(!Array.isArray(findings))return {unknown:true};
 const hit=findings.find(f=>(f?.outcome==='missed'||f?.outcome==='late')&&Number.isFinite(f.detectedAt)&&f.detectedAt>=from);
 return hit?{finding:{outcome:hit.outcome,kind:hit.kind??null,detectedAt:hit.detectedAt}}:{};
}
async function refreshStreamAuthority(read,now=Date.now()){
 if(since===null)return state();
 if(checking)return checking;
 const from=since;
 checking=(async()=>{
  try{
   const data=await read();
   if(from!==since)return state();
   const r=stepBackFinding(data?.findings,from);
   if(r.unknown){checkedAt=0;}
   // Sticky: once stepped back, stays off until turned on again (new since).
   else{steppedBack=steppedBack??r.finding??null;checkedAt=now;}
  }catch{checkedAt=0;}
  finally{checking=null;notify();}
  return state();
 })();
 return checking;
}
function state(now=Date.now()){
 const fresh=checkedAt>0&&now>=checkedAt&&now-checkedAt<=MAX_AGE_MS;
 return {enabled:since!==null,since,steppedBack,fresh,active:since!==null&&!steppedBack&&fresh};
}
const streamAuthorityActive=(now=Date.now())=>state(now).active;
const subscribe=listener=>{listeners.add(listener);return()=>listeners.delete(listener);};
// Display only (freshness is re-evaluated by streamAuthorityActive at use).
function useStreamAuthority(){const React=require('react');return React.useSyncExternalStore(subscribe,()=>snapshot??=state(),()=>snapshot??=state());}
module.exports={setStreamVerifiedSince,refreshStreamAuthority,streamAuthorityActive,streamAuthorityState:state,useStreamAuthority,stepBackFinding,subscribeStreamAuthority:subscribe,STREAM_AUTHORITY_MAX_AGE_MS:MAX_AGE_MS};
