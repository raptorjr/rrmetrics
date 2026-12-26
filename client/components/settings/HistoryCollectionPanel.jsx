const React=require('react');
const {useState,useEffect,useRef}=React;
const {liveRequest}=require('../../utils/liveAccess');
const HistoricalDataProgress=require('../pages/HistoricalDataProgress');
const ContinuousHistoryPreview=require('../pages/ContinuousHistoryPreview');
// The server collects chart history by itself. This only reads its progress and
// can pause it; Live does not have to be open.
function HistoryCollectionPanel({connectionId}){
 const [progress,setProgress]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[market,setMarket]=useState(null),busyRef=useRef(false);
 useEffect(()=>{
  const controller=new AbortController();let timer;
  const refresh=async()=>{
   try{const data=await liveRequest('market-archive-step',null,{connectionId,progressOnly:true},controller.signal);if(!controller.signal.aborted&&!busyRef.current){setProgress(data);setError('');}}
   catch(e){if(!controller.signal.aborted)setError(e.status===401||e.status===403?'Unlock Live on this device to see the progress.':'Collection status unavailable.');}
   finally{if(!controller.signal.aborted)timer=setTimeout(refresh,10000);}
  };
  void refresh();return()=>{controller.abort();clearTimeout(timer);};
 },[connectionId]);
 const toggle=async enabled=>{
  if(busyRef.current)return;busyRef.current=true;setBusy(true);
  try{setProgress(await liveRequest('market-archive-step',null,{connectionId,enabled,progressOnly:true}));setError('');}
  catch{setError('Could not change collection setting.');}
  finally{busyRef.current=false;setBusy(false);}
 };
 return <><HistoricalDataProgress progress={progress} error={error} busy={busy} onToggle={toggle} onPreview={setMarket}/>
  {market&&<ContinuousHistoryPreview connectionId={connectionId} market={market} onClose={()=>setMarket(null)}/>}</>;
}
module.exports=HistoryCollectionPanel;
