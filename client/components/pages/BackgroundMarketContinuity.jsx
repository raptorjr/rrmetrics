const React=require('react');
const {useState,useEffect}=React;
const {liveRequest}=require('../../utils/liveAccess');
function BackgroundMarketContinuity({connectionId}){
 const [open,setOpen]=useState(false),[data,setData]=useState(null),[draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  if(!open||busy)return;
  const controller=new AbortController();let timer;
  const load=async()=>{
   try{
    const result=await liveRequest('market-continuity',null,{connectionId},controller.signal);
    if(!controller.signal.aborted){setData(result);setError('');}
   }catch(e){if(!controller.signal.aborted)setError(e.message);}
   finally{if(!controller.signal.aborted)timer=setTimeout(load,5000);}
  };
  void load();return()=>{controller.abort();clearTimeout(timer);};
 },[open,connectionId,busy]);
 const selected=draft??data?.selected??[],max=data?.maxContracts??6;
 const save=async(ids)=>{
  if(busy)return;setBusy(true);setError('');
  try{const result=await liveRequest('market-continuity',null,{connectionId,contractIds:ids,confirm:true});setData(result);setDraft(null);}
  catch(e){setError(e.message);}
  finally{setBusy(false);}
 };
 return <div className="text-xs text-text-secondary">
  <button type="button" className="underline" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>Background chart data</button>
  {open&&<div className="mt-2 space-y-2">
   <p>Keep selected exact futures deliveries subscribed on Babylon even when all browsers are closed. Read-only, using the existing provider market connection and stored session. Select up to {max}; no automatic rollover. A replaced provider connection stops monitoring until enabled again.</p>
   {data&&<>
    <p role="status">Status: {data.state} · {data.selected.length} selected</p>
    <div className="max-h-40 overflow-y-auto space-y-1">
     {data.contracts.map(c=><label key={c.contractId} className="flex items-center gap-2"><input type="checkbox" checked={selected.includes(c.contractId)} disabled={busy||!selected.includes(c.contractId)&&selected.length>=max} onChange={e=>setDraft(e.target.checked?[...selected,c.contractId]:selected.filter(id=>id!==c.contractId))}/>{c.name}</label>)}
     {selected.filter(id=>!data.contracts.some(c=>c.contractId===id)).map(id=><label key={id} className="flex items-center gap-2"><input type="checkbox" checked disabled={busy} onChange={()=>setDraft(selected.filter(v=>v!==id))}/>{id} (inactive)</label>)}
    </div>
    <div className="flex flex-wrap gap-3">
     <button type="button" className="underline disabled:opacity-40" disabled={busy||!selected.length||draft===null} onClick={()=>void save(selected)}>Save and enable</button>
     <button type="button" className="underline disabled:opacity-40" disabled={busy||!data.selected.length} onClick={()=>void save([])}>Disable background data</button>
    </div>
   </>}
   {!data&&!error&&<p>Loading…</p>}{error&&<p role="alert" className="text-warning">{error}</p>}
  </div>}
 </div>;
}
module.exports=BackgroundMarketContinuity;
