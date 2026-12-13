const React=require('react');
const {useState,useEffect,useRef}=React;
const {AppModal}=require('./AppModal');
const {KEY,TOOLS,readMobileChartPreferences,availableFavorites,toggleFavorite}=require('../../utils/mobileChartControls');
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
 more:<><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></>,
 star:<path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9z"/>,
 close:<path d="m6 6 12 12M18 6 6 18"/>,
 chevron:<path d="m7 10 5 5 5-5"/>,
 generic:<><path d="m4 16 12-12 4 4L8 20l-5 1zM13 7l4 4"/></>
};
function ToolIcon({name}){return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{iconPaths[name]||iconPaths.generic}</svg>;}
function MobileChartControls({widget,allowed,expanded,setExpanded,historyWarning='',liveStatus='',revision}){
 const [prefs,setPrefs]=useState(()=>{try{return readMobileChartPreferences(localStorage.getItem(KEY));}catch{return readMobileChartPreferences();}});
 const [dialog,setDialog]=useState(null),[active,setActive]=useState(null),[changing,setChanging]=useState(false),[error,setError]=useState('');
 const press=useRef({timer:null,long:false,x:0,y:0}),busy=useRef(false);
 const cancelTimer=()=>{clearTimeout(press.current.timer);press.current.timer=null;};
 useEffect(()=>()=>cancelTimer(),[]);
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
 const tf=widget?.getTimeframe()||'—',toolLabel=TOOLS.find(([id])=>id===prefs.tool)?.[1]||widget?.getChart().getDrawingToolDescriptor(prefs.tool)?.name||prefs.tool;
 const favorites=availableFavorites(prefs,allowed);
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
 const tapTool=()=>{if(press.current.long){press.current.long=false;return;}selectTool(active?null:prefs.tool);};
 const chooseTf=async value=>{
  if(!widget||busy.current||!allowed.includes(value))return;
  busy.current=true;setChanging(true);setError('');
  try{await widget.setTimeframe(value);setDialog(null);}catch(e){setError(e?.message||'Timeframe unavailable.');}finally{busy.current=false;setChanging(false);}
 };
 return <>
  <div className="rr-mobile-chart-controls" role="toolbar" aria-label="Mobile chart controls" data-chart-timeframe={tf} data-active-tool={active||''}>
   <button type="button" className="rr-mobile-chart-symbol" title="Market and chart options" aria-label="Market and chart options" onClick={()=>setExpanded(v=>!v)}>{widget?.getSymbol()||'Chart'}</button>
   <button type="button" className="rr-mobile-chart-tf" aria-label={'Timeframe · '+tf} disabled={!widget||changing} onClick={()=>{setError('');setDialog('tf');}}>{tf}<ToolIcon name="chevron"/></button>
   <button type="button" className="rr-mobile-drawing" aria-label={'Last drawing tool · '+toolLabel} aria-pressed={!!active} disabled={!widget} title={toolLabel+' · Hold to choose tool'}
    onPointerDown={e=>{if(e.button!==0)return;cancelTimer();press.current={timer:null,long:false,x:e.clientX,y:e.clientY};press.current.timer=setTimeout(()=>{press.current.long=true;setDialog('tools');},480);}}
    onPointerMove={e=>{if(Math.hypot(e.clientX-press.current.x,e.clientY-press.current.y)>10)cancelTimer();}}
    onPointerUp={cancelTimer} onPointerCancel={cancelTimer} onPointerLeave={cancelTimer}
    onContextMenu={e=>{e.preventDefault();cancelTimer();press.current.long=true;setDialog('tools');}}
    onClick={tapTool} onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();setDialog('tools');}}}><ToolIcon name={prefs.tool}/></button>
   <button type="button" aria-label="Choose drawing tool" title="Choose drawing tool" className="rr-mobile-tool-picker" disabled={!widget} onClick={()=>setDialog('tools')}><ToolIcon name="chevron"/></button>
   <button type="button" aria-label="More chart options" title="More chart options" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}><ToolIcon name={expanded?'close':'more'}/></button>
  </div>
  {(historyWarning||liveStatus)&&!expanded&&<div role="status" className="rr-mobile-chart-status" title={historyWarning}>{[liveStatus,historyWarning].filter(Boolean).join(' · ')}</div>}
  {dialog==='tf'&&<AppModal title="Timeframe" onCancel={()=>{if(!changing)setDialog(null);}} busy={changing}>
   <div className="rr-mobile-tf-grid">{favorites.map(value=><button key={value} type="button" aria-pressed={value===tf} disabled={changing} onClick={()=>void chooseTf(value)}>{value}</button>)}</div>
   <button type="button" className="rr-mobile-picker-action" onClick={()=>setDialog('favorites')}><ToolIcon name="star"/> Edit favourites / all timeframes</button>
   {changing&&<p role="status">Changing timeframe…</p>}{error&&<p role="alert">{error}</p>}
   <button type="button" className="rr-mobile-picker-action" disabled={changing} onClick={()=>setDialog(null)}>Close</button>
  </AppModal>}
  {dialog==='favorites'&&<AppModal title="Timeframe favourites" onCancel={()=>setDialog(null)}>
   <p className="text-xs text-text-secondary mb-2">Choose the timeframes shown in the quick picker. At least one stays selected. These favourites are separate from desktop.</p>
   <div className="rr-mobile-favorite-grid">{allowed.map(value=><button key={value} type="button" aria-label={'Favourite '+value} aria-pressed={favorites.includes(value)} onClick={()=>setPrefs(p=>toggleFavorite(p,value,allowed))}><span>{value}</span><ToolIcon name="star"/></button>)}</div>
   <button type="button" className="rr-mobile-picker-action" onClick={()=>setDialog('tf')}>Done</button>
  </AppModal>}
  {dialog==='tools'&&<AppModal title="Drawing tools" onCancel={()=>setDialog(null)}>
   <div className="rr-mobile-tool-list"><button type="button" onClick={()=>selectTool(null)}><ToolIcon name="cursor"/> Cursor / cancel drawing</button>{TOOLS.filter(([id])=>id==='eraser'||widget?.getChart().getDrawingToolDescriptor(id)).map(([id,label])=><button type="button" key={id} aria-pressed={prefs.tool===id} onClick={()=>selectTool(id)}><ToolIcon name={id}/>{label}</button>)}</div>
   <button type="button" className="rr-mobile-picker-action" onClick={()=>{setDialog(null);setExpanded(true);}}>All native drawing tools and chart options</button>
  </AppModal>}
 </>;
}
module.exports=MobileChartControls;
