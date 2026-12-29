const React=require('react');
const {useState,useRef,useEffect}=React;
const {authFetch}=require('../../helper');
const {AppModal}=require('./AppModal');
const ChartNotificationList=require('./ChartNotificationList');
const AlertSettings=require('../settings/AlertSettings');
const usePositionMonitor=require('./usePositionMonitor');
const useAccountInactivity=require('./useAccountInactivity');
const {widgetTimeframeFavorites}=require('../../utils/mobileChartControls');
const {guardDrawingGesture}=require('../../utils/drawingGestureGuard');
const {chartStatusReadCurrent}=require('../../utils/chartReadRecovery');
const {isLinkedId,levelDrawing,linkedRows,reconcileLinkedDrawings}=require('../../utils/chartLevelAlerts');
const {boundedRead}=require('../../utils/recovery');
const request=(action,body={},signal)=>action==='status'
 ?boundedRead('alerts',signal,10000,child=>send(action,body,child))
 :send(action,body,signal);
async function send(action,body,signal){
 const r=await authFetch('/api/level-alerts/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
 if(action==='status'&&!r.ok)throw Object.assign(Error('Alert read unavailable.'),{status:r.status});
 const value=await r.json();if(!r.ok)throw Error(value.error||'Alerts are unavailable right now.');return value;
};
const btn='rounded-md border border-border bg-bg-input px-3 py-2 text-sm disabled:opacity-40';
// Mounted only while the popup is open, so nothing extra is read otherwise.
function AlertsDialog(props){
 const account=usePositionMonitor(),activity=useAccountInactivity();
 return <ChartNotificationList {...props} account={account} activity={activity} settings={<AlertSettings monitor={account}/>}/>;
}
function useChartLevelAlerts({sourceId,visible,gridRef,ready,marketFor,remember,canRead,revision,active,onConverted,sharedReady,sharedDefinition,showControls=false}){
 const [data,setData]=useState(null),[actionError,setError]=useState(''),[readError,setReadError]=useState(''),[draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[selectionRevision,redraw]=useState(0);
 const [notificationContext,setNotificationContext]=useState(null),[highlight,setHighlight]=useState(null);
 const error=actionError||readError;
 const attempted=useRef(null);
 const latest=useRef(null),mutationRevision=useRef(0),pending=useRef(0),serial=useRef(Promise.resolve()),reading=useRef(null),failed=useRef(null),live=useRef(false),pointer=useRef(false),draftRef=useRef(null),config=useRef(null);
 config.current={sourceId,visible,gridRef,ready,marketFor,remember,canRead,onConverted,sharedReady,sharedDefinition};
 draftRef.current=draft;
 const publish=value=>{latest.current=value;if(live.current)setData(value);};
 useEffect(()=>{
  if(!sourceId||!visible)return;
  live.current=true;const controller=new AbortController();
  let retryAt=0,failures=0,networkRetry=false;
  const refresh=async()=>{
   if(Date.now()<retryAt||pending.current||reading.current||failed.current)return;
   reading.current=controller;const readRevision=mutationRevision.current;
   const current=()=>chartStatusReadCurrent({aborted:controller.signal.aborted,live:live.current,readRevision,revision:mutationRevision.current,pending:pending.current,failed:failed.current});
   try{const value=await request('status',{},controller.signal);if(current()){failures=0;networkRetry=false;publish(value);setReadError('');}}
   catch(e){if(current()){
    const {retryDelay,networkFailure}=require('../../utils/recovery'),delay=retryDelay(failures++,e);
    retryAt=delay===null?Infinity:Date.now()+delay;networkRetry=delay!==null&&networkFailure(e);
    setReadError(delay===null?'Price alert status unavailable · check access.':'Price alert status unavailable · retrying automatically.');
   }}
   finally{if(reading.current===controller)reading.current=null;}
  };
  refresh();const timer=setInterval(refresh,3000);
  // Back on the server after a network loss: read now, not at the retry time.
  const stopReachable=require('../../utils/recovery').onServerReachable(()=>{if(networkRetry){networkRetry=false;retryAt=0;void refresh();}});
  const stopGesture=guardDrawingGesture(window,pointer,()=>redraw(v=>v+1));
  return()=>{live.current=false;controller.abort();reading.current=null;clearInterval(timer);stopReachable();stopGesture();};
 },[sourceId,visible]);
 const mutate=(action,body,after)=>{
  mutationRevision.current++;pending.current++;setBusy(true);setError('');
  const work=serial.current.then(async()=>{
   const value=await request(action,body);
   if(after)after(value);
   failed.current=null;publish(value);setReadError('');
  });
  serial.current=work.catch(e=>{failed.current={action,body,after};if(live.current)setError((e.message||'The change was not saved.')+' The server may still watch the previous price. Try again.');});
  return serial.current.finally(()=>{pending.current--;if(live.current)setBusy(pending.current>0);});
 };
 const retry=()=>{const f=failed.current;if(f)void mutate(f.action,f.body,f.after);};
 const openNotifications=(widget,mobile=false)=>{
  const c=config.current;
  if(!c.visible||!c.sourceId||!widget||!c.gridRef.current?.getWidgets().includes(widget))return;
  const market=c.marketFor(widget.getSymbol()),chart=widget.getChart(),ids=chart.getSelectedDrawingIds();
  const selected=c.canRead(widget)&&ids.length===1?levelDrawing(chart.getDrawings().find(d=>d.id===ids[0])):null;
  // The phone's quick picker and native menu use the same live widget pins.
  // Keep the existing desktop saved-pin behaviour.
  // Preserve an existing non-favourite alert timeframe until explicitly edited.
  const features=chart.getFeatures(),allowed=features.timeframes||[];
  let pins=features.defaultTimeframeFavorites||[];
  try{const raw=localStorage.getItem('tcw:tf-favorites');if(raw!==null){const saved=JSON.parse(raw);if(Array.isArray(saved))pins=saved;}}catch{}
  if(mobile)pins=widgetTimeframeFavorites(widget,allowed);
  const favorites=allowed.filter(tf=>pins.includes(tf)&&/^[1-9][0-9]{0,3}[smhdwM]$/.test(tf));
  attempted.current=null;setHighlight(null);
  setNotificationContext({widget,symbol:widget.getSymbol(),sourceId:c.sourceId,contractId:market?.key,marketLabel:market?.displaySymbol||market?.instrument||widget.getSymbol(),timeframe:widget.getTimeframe(),favorites,selected});
 };
 useEffect(()=>{if(!visible||notificationContext&&notificationContext.sourceId!==sourceId){setNotificationContext(null);setHighlight(null);attempted.current=null;}},[visible,sourceId,notificationContext]);
 const matchSelected=(value,ctx)=>value?.alerts?.find(a=>a.source_id===ctx.sourceId&&a.contract_id===ctx.contractId&&(a.attached_drawing_id===ctx.selected?.id||a.drawing_id===ctx.selected?.id));
 useEffect(()=>{
  const ctx=notificationContext,c=config.current;
  if(!ctx?.selected||!data||attempted.current===ctx||busy||failed.current||!visible||ctx.sourceId!==c.sourceId)return;
  const existing=matchSelected(data,ctx);
  if(existing){attempted.current=ctx;setHighlight(existing.id);return;}
  if(isLinkedId(ctx.selected.id)){attempted.current=ctx;return;}
  if(!data.liveEnabled||!data.sources?.some(s=>s.id===ctx.sourceId&&s.enabled&&s.contracts?.some(x=>x.contract_id===ctx.contractId))){attempted.current=ctx;setError('This market is unavailable for alerts.');return;}
  if(!c.canRead(ctx.widget)||ctx.widget.getSymbol()!==ctx.symbol){attempted.current=ctx;setError('Selected chart changed. Open Alerts again.');return;}
  const current=levelDrawing(ctx.widget.getChart().getDrawings().find(d=>d.id===ctx.selected.id));
  if(!current||current.level!==ctx.selected.level||current.time!==ctx.selected.time){attempted.current=ctx;setError('Selected drawing changed. Open Alerts again.');return;}
  const shared=c.sharedDefinition?.(ctx.widget,current.id);
  if(!shared)return; // wait for the revision-checked shared save
  attempted.current=ctx;
  void mutate('create-touch',{sourceId:ctx.sourceId,contractId:ctx.contractId,name:(current.name||ctx.marketLabel+' @ '+current.level).slice(0,80),level:current.level,timeframe:ctx.timeframe,attachment:{id:current.id,revision:shared.revision}},value=>{const row=matchSelected(value,ctx);if(row&&live.current)setHighlight(row.id);});
 },[notificationContext,data,busy,revision,visible,selectionRevision]);
 const sync=()=>{
  const c=config.current;
  if(!c.sourceId||!c.visible||!c.ready.current||!latest.current||pending.current||failed.current||pointer.current||draftRef.current||document.querySelector('dialog[open]')||[...document.querySelectorAll('.tcw-dialog')].some(el=>el.getClientRects().length>0))return;
  for(const w of c.gridRef.current?.getWidgets()||[]){
   if(!c.canRead(w))continue;
   const key=c.marketFor(w.getSymbol())?.key;
   if(!key)continue;
   const chart=w.getChart(),drawings=chart.getDrawings(),next=reconcileLinkedDrawings(drawings,linkedRows(latest.current,c.sourceId,key));
   if(next!==drawings){chart.setDrawings(next);c.remember(w,w.getSymbol());redraw(v=>v+1);}
  }
 };
 useEffect(sync,[data,revision,selectionRevision,busy,sourceId,visible,draft]);
 const event=(widget,kind,id)=>{
  const c=config.current;if(!c.sourceId||!c.visible||!c.ready.current||!c.canRead(widget))return;
  if(!isLinkedId(id)||kind==='drawingCreate'){if(showControls)redraw(v=>v+1);return;}
  const contractId=c.marketFor(widget.getSymbol())?.key;
  const row=linkedRows(latest.current,c.sourceId,contractId).find(a=>a.drawing_id===id);
  if(!row)return;
  const d=levelDrawing(widget.getChart().getDrawings().find(d=>d.id===id));
  if(kind!=='drawingRemove'&&(!d||!pending.current&&d.level===row.level&&d.time===row.drawing_time))return;
  const body={sourceId:c.sourceId,contractId,drawingId:id,removed:kind==='drawingRemove',...(d?{level:d.level,time:d.time}:{})};
  // The chart emits update at completed drags and on drawing editor changes.
  // Serialize the actual event, never infer deletion from layout restoration.
  void mutate('drawing-change',body);
 };
 const w=gridRef.current?.getWidgets()[active],key=w&&marketFor(w.getSymbol())?.key;
 const chart=w&&canRead(w)?w.getChart():null;
 const selected=chart?.getSelectedDrawingIds?.()||[];
 const d=showControls&&selected.length===1?levelDrawing(chart.getDrawings().find(d=>d.id===selected[0])):null;
 const linked=d&&linkedRows(data,sourceId,key).find(a=>a.drawing_id===d.id);
 const source=data?.sources?.find(s=>s.id===sourceId);
 const start=()=>{
  if(!d||linked||!key||busy||!sharedReady?.(w)||!source||!data?.liveEnabled||!source.contracts?.some(c=>c.contract_id===key))return;
  const bars=chart.getData?.()||[],price=bars[bars.length-1]?.close;
  setDraft({widget:w,symbol:w.getSymbol(),key,d,name:(d.name||'Price level '+d.level).slice(0,80),direction:Number.isFinite(price)&&price>d.level?'below':'above'});
 };
 const create=e=>{
  e.preventDefault();
  if(!draft||busy||!draft.name.trim())return;
  const c=config.current,old=draft.widget.getChart().getDrawings().find(d=>d.id===draft.d.id),current=levelDrawing(old);
  if(!c.canRead(draft.widget)||draft.widget.getSymbol()!==draft.symbol||!current||current.level!==draft.d.level||current.time!==draft.d.time){setError('The selected drawing changed. Select it again.');setDraft(null);return;}
  const shared=c.sharedDefinition?.(draft.widget,current.id);
  if(!shared){setError('The drawing has not finished synchronizing. Retry when it is saved.');return;}
  const id='rr-level-'+crypto.randomUUID();
  const body={sourceId,contractId:draft.key,name:draft.name.trim(),direction:draft.direction,level:current.level,drawing:{id,type:current.type,time:current.time},shared};
  void mutate('create',body,value=>{
   for(const peer of c.gridRef.current?.getWidgets()||[]){
    if(peer.getSymbol()!==draft.symbol)continue;
    const ch=peer.getChart(),all=ch.getDrawings();
    if(all.some(d=>d.id===current.id))ch.setDrawings(all.map(d=>d.id===current.id?{...d,id}:d));
    c.remember(peer,peer.getSymbol());
   }
   if(c.gridRef.current?.getWidgets().includes(draft.widget))c.onConverted?.(draft.widget,value.sharedDrawings);
   if(live.current)setDraft(null);
  });
 };
 const notificationUi=notificationContext&&sourceId&&visible?<AlertsDialog context={notificationContext} data={data} highlight={highlight} busy={busy} error={error} waiting={!!notificationContext.selected&&!busy&&!error&&attempted.current!==notificationContext} onRetry={failed.current?retry:null}
 onClose={()=>setNotificationContext(null)} onStart={id=>void mutate('enable',{sourceId:id,confirm:true})}
 onCreate={(body,done)=>void mutate('create-touch',body,done)}
 onEdit={(id,patch,done)=>void mutate('update-row',{id,...patch},done)}
 onRemove={a=>{
  const c=config.current;
  const peer=c.gridRef.current?.getWidgets().find(w=>c.canRead(w)&&c.marketFor(w.getSymbol())?.key===a.contract_id&&a.source_id===c.sourceId);
  const drawing=a.drawing_id&&peer?.getChart().getDrawings().find(d=>d.id===a.drawing_id);
  void mutate('remove',{id:a.id,...(drawing?{drawing}: {})},()=>setHighlight(v=>v===a.id?null:v));
 }}
 onArm={(id,done)=>void mutate('arm',{id},done)} onPause={(id,done)=>void mutate('pause',{id},done)}/>:null;
 const ui=sourceId&&visible?<>{notificationUi}{(d||error&&!notificationContext)&&<div className={showControls?'shrink-0 flex flex-wrap gap-2 items-center px-2 py-1 border-b border-border bg-bg-surface text-xs':'absolute top-14 left-2 z-30 max-w-[min(30rem,90%)] flex flex-wrap gap-2 items-center p-2 rounded border border-border bg-bg-surface text-xs shadow'}>
  {d&&<><span className="text-text-secondary">{d.type==='horizontalRay'?'Horizontal ray':'Horizontal line'} · {d.level}</span>{linked?<button className={btn} onClick={()=>openNotifications(w)} aria-label="Manage drawing alert">Alert · {linked.status}</button>:<button type="button" className={btn} disabled={busy||!sharedReady?.(w)||!source?.enabled||!data?.liveEnabled||!source.contracts?.some(c=>c.contract_id===key)} onClick={start} aria-label="Set price alert on drawing"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="inline mr-1"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/></svg>Set alert</button>}</>}
  {error&&<span role="alert" className="text-warning break-words">{error}</span>}{failed.current&&<button className={btn} disabled={busy} onClick={()=>{const f=failed.current;if(f)void mutate(f.action,f.body,f.after);}}>Retry alert change</button>}
 </div>}
 {showControls&&draft&&<AppModal title="Price alert from drawing" busy={busy} onCancel={()=>setDraft(null)}><form className="space-y-3" onSubmit={create}>
 <p className="text-sm text-text-secondary">{draft.key} · {draft.d.level}</p>
 <label className="block text-xs text-text-secondary">Alert name<input className="block w-full rounded-md border border-border bg-bg-input p-2 text-base text-text-primary" maxLength={80} required value={draft.name} onChange={e=>setDraft(v=>({...v,name:e.target.value}))}/></label>
 <label className="block text-xs text-text-secondary">Direction<select className="block w-full rounded-md border border-border bg-bg-input p-2 text-base text-text-primary" value={draft.direction} onChange={e=>setDraft(v=>({...v,direction:e.target.value}))}><option value="above">Cross above</option><option value="below">Cross below</option></select></label>
 {!data?.devices&&<p className="text-xs text-warning">No device receives messages yet. Choose one in Alerts.</p>}
 {error&&<p role="alert" className="text-xs text-warning">{error}</p>}
 <div className="flex gap-2"><button type="submit" className="rounded-md bg-accent text-accent-text p-2 text-sm" disabled={busy||!!failed.current}>Create alert</button><button type="button" className={btn} disabled={busy} onClick={()=>setDraft(null)}>Cancel</button></div>
 </form></AppModal>}
 </>:null;
 return {event,openNotifications,selection:()=>{if(showControls)redraw(v=>v+1);},ui};
}
module.exports=useChartLevelAlerts;
