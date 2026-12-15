const React=require('react');
const {useEffect,useState}=React;
const {authFetch}=require('../../helper');
const {AppModal}=require('./AppModal');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const {groupCalendarEvents,strongestImpact,calendarQueryRange}=require('../../utils/economicCalendarView');
const color={high:'text-negative',medium:'text-orange-500',low:'text-yellow-500','non-economic':'text-text-muted'};
function FolderIcon({impact}){return <svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="currentColor" className={'shrink-0 '+(color[impact]||color['non-economic'])}><path d="M2 5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z"/></svg>;}
function useEconomicCalendarMonth(enabled,year,month){
 const key=enabled?year+'-'+month:null;
 const [result,setResult]=useState(null);
 useEffect(()=>{
  if(!key)return;
  const controller=new AbortController(),{start,end}=calendarQueryRange(year,month);
  let running=false;
  const load=async()=>{if(running)return;running=true;try{
   const res=await authFetch('/api/economic-calendar/events?start='+start+'&end='+end,{signal:controller.signal}),data=await res.json();
   if(!res.ok)throw Error('Calendar unavailable');
   if(!controller.signal.aborted)setResult({key,days:groupCalendarEvents(data.events||[]),coverageDays:data.coverageDays||{},status:data.status,feedEnabled:data.feedEnabled});
  }catch{if(!controller.signal.aborted)setResult(old=>({...((old?.key===key)?old:{key,days:{}}),error:true}));}finally{running=false;}};
  void load();const timer=setInterval(load,60000);const visible=()=>{if(document.visibilityState==='visible')void load();};
  document.addEventListener('visibilitychange',visible);
  return()=>{controller.abort();clearInterval(timer);document.removeEventListener('visibilitychange',visible);};
 },[key]);
 return key&&result?.key===key?result:null;
}
function NewsFolder({events,onOpen,day,className=''}){
 if(!events?.length)return null;
 return <button type="button" data-rr-news-folder className={'inline-flex gap-0.5 items-center shrink-0 text-[10px] text-text-secondary rounded hover:bg-bg-surface focus-visible:outline focus-visible:outline-1 '+className} aria-label={events.length+' economic events on '+day} title={events.length+' economic events'} onClick={e=>{e.stopPropagation();onOpen(day);}}><FolderIcon impact={strongestImpact(events)}/>{events.length}</button>;
}
function NewsDayDialog({events,onClose,chart=false}){
 return <AppModal title="Economic events" onCancel={onClose} wide dismissOnBackdrop>
  <p className="text-xs text-text-secondary mb-3">{chart?'Release times use your display preferences. Nearby chart events are grouped.':'Grouped by the journal\'s New York date; release times use your display preferences.'} Categories are inferred from event titles.</p>
  {events.length?events.map(event=><div key={event.id} className="border-b border-border py-2 space-y-1">
   <div className="flex gap-2 items-center text-sm font-medium"><FolderIcon impact={event.impact}/><span>{event.currency} · {event.title}</span></div>
   <div className="text-xs text-text-secondary">{formatDateTimeEST(event.scheduledMs)} · {event.impact} · {event.category}</div>
   <div className="text-xs text-text-secondary flex flex-wrap gap-3">{[['Previous',event.previous],['Forecast',event.forecast],['Actual',event.actual]].filter(([,v])=>v!=null).map(([label,v])=><span key={label}>{label}: {v}</span>)}</div>
   <div className="text-[10px] text-text-muted">{event.source==='archive'?'Historical archive':'Forex Factory weekly export'} · scheduled time (may be tentative)</div>
  </div>):<p className="text-sm text-text-secondary">No matching saved events.</p>}
  <div className="flex justify-end mt-4"><button type="button" onClick={onClose} className="rounded-lg border border-border bg-bg-input px-4 py-2 text-sm">Close</button></div>
 </AppModal>;
}
module.exports={FolderIcon,NewsFolder,NewsDayDialog,useEconomicCalendarMonth};