const React=require('react');
const {useState,useEffect,useRef}=React;
const {AppModal}=require('./AppModal');
const TimeframeQuickPicker=require('./TimeframeQuickPicker');
const {KEY,readMobileChartPreferences,widgetTimeframeFavorites,toggleWidgetTimeframeFavorite,availableToolFavorites,toggleToolFavorite,supportedToolGroups,toolName}=require('../../utils/mobileChartControls');
const iconPaths={
 horizontalLine:<><path d="M3 12h18"/><circle cx="12" cy="12" r="2"/></>,
 trendLine:<><path d="m4 19 16-14"/><circle cx="4" cy="19" r="2"/><circle cx="20" cy="5" r="2"/></>,
 ray:<><path d="M4 19 21 4"/><circle cx="4" cy="19" r="2"/><path d="M15 4h6v6"/></>,
 horizontalRay:<><circle cx="4" cy="12" r="2"/><path d="M6 12h15m-4-4 4 4-4 4"/></>,
 rectangle:<rect x="4" y="5" width="16" height="14" rx="1"/>,
 fibRetracement:<><path d="M3 4h18M3 9h18M3 15h18M3 20h18m-17 0L20 4" strokeDasharray="3 2"/></>,
 verticalLine:<path d="M12 3v18"/>,
 measure:<><path d="m3 16 13-13 5 5L8 21zM8 11l2 2m2-6 2 2m2-6 2 2"/></>,
 priceRange:<><path d="M5 4h14M5 20h14M12 4v16m-4-4 4 4 4-4m-8-8 4-4 4 4"/></>,
 text:<path d="M4 6h16M12 6v14M8 20h8"/>,
 eraser:<><path d="m3 15 9-10 9 8-6 7H8zM8 11l9 8M15 20h7"/></>,
 cursor:<><path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="4"/></>,
 indicators:<><path d="M3 19h18M5 15l4-6 5 4 5-8M6 5v2m-1-1h2"/><path d="M5 19v-3m4 3v-2m5 2v-3m5 3v-8"/></>,
 bell:<><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/></>,
 more:<><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></>,
 star:<path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9z"/>,
 trash:<><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7"/></>,
 plus:<path d="M12 5v14M5 12h14"/>,
 close:<path d="m6 6 12 12M18 6 6 18"/>,
 expand:<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>,
 collapse:<path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/>,
 chevron:<path d="m7 10 5 5 5-5"/>,
 generic:<><path d="m4 16 12-12 4 4L8 20l-5 1zM13 7l4 4"/></>
};
function ToolIcon({name}){return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{iconPaths[name]||iconPaths.generic}</svg>;}
// Independent gesture state for each button. A long press never also executes
// its tap action; a new pointer down clears any suppressed synthetic click.
function useHoldAction(onTap,onHold){
 const state=useRef({timer:null,suppress:false,x:0,y:0,pointer:null});
 const stop=()=>{clearTimeout(state.current.timer);state.current.timer=null;};
 useEffect(()=>()=>stop(),[]);
 return {
  onPointerDown:e=>{if(e.button!==0||!e.isPrimary)return;stop();state.current={timer:null,suppress:false,x:e.clientX,y:e.clientY,pointer:e.pointerId};state.current.timer=setTimeout(()=>{state.current.timer=null;state.current.suppress=true;onHold();},480);},
  onPointerMove:e=>{if(e.pointerId===state.current.pointer&&state.current.timer!==null&&Math.hypot(e.clientX-state.current.x,e.clientY-state.current.y)>10){stop();state.current.suppress=true;}},
  onPointerUp:stop,
  onPointerLeave:()=>{if(state.current.timer!==null){stop();state.current.suppress=true;}},
  onPointerCancel:()=>{stop();state.current.suppress=true;},
  onContextMenu:e=>{e.preventDefault();stop();if(!state.current.suppress){state.current.suppress=true;onHold();}},
  onClick:e=>{if(state.current.suppress&&e.detail!==0){state.current.suppress=false;return;}state.current.suppress=false;onTap();},
  onKeyDown:e=>{if(e.key==='ArrowDown'||e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();stop();onHold();}}
 };
}
function MobileChartControls({widget,allowed,expanded,setExpanded,onOpenIndicators,onOpenMarket,onOpenNotifications,notificationsEnabled=false,showDailyChange=false,dailyChange=null,fullScreen=false,onToggleFullScreen}){
 const [prefs,setPrefs]=useState(()=>{try{return readMobileChartPreferences(localStorage.getItem(KEY));}catch{return readMobileChartPreferences();}});
 const [dialog,setDialog]=useState(null),[active,setActive]=useState(null),[changing,setChanging]=useState(false),[error,setError]=useState('');
 const busy=useRef(false),[toolSearch,setToolSearch]=useState(''),[indicatorError,setIndicatorError]=useState('');
 const [activeIndicators,setActiveIndicators]=useState([]);
 const [marketError,setMarketError]=useState('');
 const [,refreshFavorites]=useState(0);
 useEffect(()=>{
  if(!widget){setActiveIndicators([]);return;}
  const chart=widget.getChart();
  const sync=()=>setActiveIndicators(chart.getActiveIndicators().map(ind=>({id:ind.id,instanceId:ind.instanceId,name:ind.descriptor?.name||ind.id,period:ind.params?.showAverage===false?undefined:ind.params?.period})));
  sync();
  for(const event of ['indicatorAdd','indicatorRemove','indicatorChange','historyChange'])chart.on(event,sync);
  return()=>{for(const event of ['indicatorAdd','indicatorRemove','indicatorChange','historyChange'])chart.off(event,sync);};
 },[widget]);
 // Unmount our modal before opening the native catalogue. This lets the
 // original picker own focus, templates and indicator creation as before.
 useEffect(()=>{
  if(dialog!=='openIndicators')return;
  setDialog(null);
  setIndicatorError(onOpenIndicators?.()?'':'Indicator picker unavailable. Try the full chart toolbar.');
 },[dialog,onOpenIndicators]);
 const removeIndicator=instanceId=>{
  if(!widget)return;
  const chart=widget.getChart();
  if(chart.getActiveIndicators().some(ind=>ind.instanceId===instanceId))chart.removeIndicator(instanceId);
 };
 useEffect(()=>{try{localStorage.setItem(KEY,JSON.stringify(prefs));}catch{}},[prefs]);
 useEffect(()=>{
  if(!widget){setActive(null);return;}
  const chart=widget.getChart();
  const sync=()=>{const tool=chart.isEraserMode()?'eraser':chart.getDrawingTool();setActive(tool);if(tool)setPrefs(p=>p.tool===tool?p:{...p,tool});};
  sync();
  const unsub=widget.onDrawingControlsChange(sync);
  const onMode=()=>sync();chart.on('toolModeChange',onMode);
  return()=>{unsub();chart.off('toolModeChange',onMode);};
 },[widget]);
 const tf=widget?.getTimeframe()||'—',toolLabel=toolName(prefs.tool);
 const favorites=widgetTimeframeFavorites(widget,allowed);
 const toolGroups=supportedToolGroups(widget?.getChart()),allowedTools=toolGroups.flatMap(g=>g.tools.map(([id])=>id)),favoriteTools=availableToolFavorites(prefs,allowedTools);
 const filteredGroups=toolGroups.map(g=>({...g,tools:g.tools.filter(([id,label])=>!toolSearch.trim()||(g.label+' '+label+' '+toolName(id)).toLowerCase().includes(toolSearch.trim().toLowerCase()))})).filter(g=>g.tools.length);

 const selectTool=id=>{
  if(!widget)return;const chart=widget.getChart();
  chart.setDrawingTool(null);chart.setEraserMode(false);chart.setZoomAreaMode(false);
  if(id==='eraser')chart.setEraserMode(true);
  else if(id&&chart.getDrawingToolDescriptor(id)){
   // Phone drawing is deliberately one-shot; the user can tap again.
   chart.setStayInDrawingMode(false);chart.setDrawingTool(id);
  }
  const next=chart.isEraserMode()?'eraser':chart.getDrawingTool();
  setActive(next);if(next)setPrefs(p=>({...p,tool:next}));
  setDialog(null);
 };
 const toolGesture=useHoldAction(()=>selectTool(active?null:allowedTools.includes(prefs.tool)?prefs.tool:favoriteTools[0]||null),()=>setDialog('tools'));
 const tfGesture=useHoldAction(()=>{setError('');setDialog('tf');},()=>{setError('');setDialog('favorites');});
 const chooseTf=async value=>{
  if(!widget||busy.current||!allowed.includes(value))return;
  busy.current=true;setChanging(true);setError('');
  try{await widget.setTimeframe(value);setDialog(null);}catch(e){setError(e?.message||'Timeframe unavailable.');}finally{busy.current=false;setChanging(false);}
 };
 return <>
  <div className="rr-mobile-chart-controls" role="toolbar" aria-label="Mobile chart controls" data-chart-timeframe={tf} data-active-tool={active||''}>
   <button type="button" className="rr-mobile-chart-symbol" title="Select market" aria-label="Select market" aria-haspopup="dialog" disabled={!widget||!onOpenMarket} onClick={()=>setMarketError(onOpenMarket?.()?'':'Market selector unavailable.')}><span className="rr-mobile-symbol-name">{widget?.getSymbol()||'Chart'}</span>{showDailyChange&&widget&&<span data-mobile-daily-change className={'rr-mobile-daily-change '+(!dailyChange||dailyChange.stale?'text-text-secondary':dailyChange.percent>0?'text-positive':dailyChange.percent<0?'text-negative':'text-text-secondary')} title={dailyChange?(dailyChange.stale?'Last known · ':'')+dailyChange.source:'Daily change unavailable · prior session reference or current price missing'}>{dailyChange?(dailyChange.percent>0?'+':'')+dailyChange.percent.toFixed(2)+'%':'—'}</span>}</button>
   <button type="button" className="rr-mobile-chart-tf" aria-label={'Timeframe · '+tf} title="Tap to select · Hold to edit favourites" aria-haspopup="dialog" aria-description="Hold or press Down Arrow to edit favourites." disabled={!widget||changing} {...tfGesture}>{tf}<ToolIcon name="chevron"/></button>
   <button type="button" className="rr-mobile-drawing" aria-label={'Last drawing tool · '+toolLabel} aria-pressed={!!active} disabled={!widget} title={toolLabel+' · Hold to choose tool'}
    aria-haspopup="dialog" aria-description="Hold or press Down Arrow to choose a favourite tool." {...toolGesture}><ToolIcon name={prefs.tool}/></button>
   <button type="button" aria-label="Choose drawing tool" title="Choose drawing tool" className="rr-mobile-tool-picker" disabled={!widget} onClick={()=>setDialog('tools')}><ToolIcon name="chevron"/></button>
   <button type="button" aria-label="Indicators" title="Manage indicators" aria-haspopup="dialog" disabled={!widget||!widget.isFeatureOn('toolbar.indicators')} onClick={()=>{setIndicatorError('');setDialog('manageIndicators');}}><ToolIcon name="indicators"/></button>
   {onOpenNotifications?<button type="button" aria-label="Price notifications" title="Price notifications" aria-haspopup="dialog" disabled={!widget||!notificationsEnabled} onClick={onOpenNotifications}><ToolIcon name="bell"/></button>:<button type="button" aria-label="More chart options" title="More chart options" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}><ToolIcon name={expanded?'close':'more'}/></button>}
   {onToggleFullScreen&&<button type="button" aria-label={fullScreen?'Exit full screen chart':'Full screen chart'} title={fullScreen?'Exit full screen chart':'Full screen chart'} data-rr-chart-full-toggle onClick={onToggleFullScreen}><ToolIcon name={fullScreen?'collapse':'expand'}/></button>}
  </div>
  {indicatorError&&<div role="alert" className="rr-mobile-chart-status">{indicatorError}</div>}
  {marketError&&<div role="alert" className="rr-mobile-chart-status">{marketError}</div>}
  {dialog==='manageIndicators'&&<AppModal title="Indicators on chart" onCancel={()=>setDialog(null)} dismissOnBackdrop>
   <div className="rr-mobile-active-indicators">{activeIndicators.length?activeIndicators.map(ind=>{
    const duplicate=activeIndicators.filter(x=>x.id===ind.id).length>1;
    const number=duplicate?' #'+(activeIndicators.filter(x=>x.id===ind.id).findIndex(x=>x.instanceId===ind.instanceId)+1):'';
    const label=ind.name+(ind.period!=null?' ('+ind.period+')':'')+number;
    return <div className="rr-mobile-active-indicator" key={ind.instanceId} data-indicator-instance={ind.instanceId} data-indicator-id={ind.id}><span>{label}</span><button type="button" aria-label={'Remove '+label} title={'Remove '+label} onClick={()=>removeIndicator(ind.instanceId)}><ToolIcon name="trash"/></button></div>;
   }):<p className="text-sm text-text-secondary">No active indicators.</p>}</div>
   <button type="button" className="rr-mobile-picker-action" onClick={()=>setDialog('openIndicators')}><ToolIcon name="plus"/> Add indicators</button>
  </AppModal>}
  {dialog==='tf'&&<TimeframeQuickPicker favorites={favorites} value={tf} onCancel={()=>{if(!changing)setDialog(null);}} busy={changing} error={error} emptyMessage="No favourite timeframes. Hold the timeframe button to edit favourites." onSelect={value=>void chooseTf(value)}/>}
  {dialog==='favorites'&&<AppModal title="Timeframe favourites" onCancel={()=>setDialog(null)} dismissOnBackdrop>
   <p className="text-xs text-text-secondary mb-2">Choose the timeframes shown in both chart selectors on this device. At least one stays selected.</p>
   <div className="rr-mobile-favorite-grid">{allowed.map(value=><button key={value} type="button" aria-label={'Favourite '+value} aria-pressed={favorites.includes(value)} onClick={()=>{if(toggleWidgetTimeframeFavorite(widget,value,allowed))refreshFavorites(v=>v+1);}}><span>{value}</span><ToolIcon name="star"/></button>)}</div>
   <button type="button" className="rr-mobile-picker-action" onClick={()=>setDialog(null)}>Done</button>
  </AppModal>}
  {dialog==='tools'&&<AppModal title="Drawing tools" onCancel={()=>setDialog(null)} dismissOnBackdrop>
   <div className="rr-mobile-tool-list"><button type="button" onClick={()=>selectTool(null)}><ToolIcon name="cursor"/> Cursor / cancel drawing</button>{favoriteTools.map(id=><button type="button" key={id} aria-pressed={prefs.tool===id} onClick={()=>selectTool(id)}><ToolIcon name={id}/>{toolName(id)}</button>)}</div>
   <button type="button" className="rr-mobile-picker-action" onClick={()=>{setToolSearch('');setDialog('toolFavorites');}}><ToolIcon name="star"/> Edit favourite tools</button>
  </AppModal>}
  {dialog==='toolFavorites'&&<AppModal title="Favourite drawing tools" onCancel={()=>setDialog('tools')} dismissOnBackdrop>
   <p className="text-xs text-text-secondary mb-2">Star the tools you want in the quick picker. At least one stays selected; the last used tool is remembered independently.</p>
   <input className="rr-mobile-tool-search" type="search" placeholder="Find a drawing tool" aria-label="Find a drawing tool" value={toolSearch} onChange={e=>setToolSearch(e.target.value)}/>
   <div className="rr-mobile-tool-catalogue">{filteredGroups.map(g=><section key={g.label}><h4>{g.label}</h4><div className="rr-mobile-tool-list">{g.tools.map(([id])=><button type="button" key={id} className="rr-mobile-tool-favorite" aria-label={'Favourite tool '+toolName(id)} aria-pressed={favoriteTools.includes(id)} onClick={()=>setPrefs(p=>toggleToolFavorite(p,id,allowedTools))}><ToolIcon name={id}/><span>{toolName(id)}</span><ToolIcon name="star"/></button>)}</div></section>)}{!filteredGroups.length&&<p className="text-xs text-text-secondary">No matching tools.</p>}</div>
   <button type="button" className="rr-mobile-picker-action" onClick={()=>setDialog('tools')}>Done</button>
  </AppModal>}
 </>;
}
module.exports=MobileChartControls;
