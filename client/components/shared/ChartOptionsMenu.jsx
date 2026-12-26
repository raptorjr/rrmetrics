const React=require('react');
const {useState}=React;
const {AppModal}=require('./AppModal');
const {TradingDiagnosticsControls}=require('../pages/TradingDiagnosticsPage');
const {THEMES,OrderLabelFields,TradeHistoryFields,ConfirmationFields,CandleChangeFields}=require('../settings/ChartSettingGroups');
const {AlertSettingsPage}=require('../settings/AlertSettings');
const {LABEL_UNITS}=require('../../utils/replayTradingDisplay');
const {validExecutionCount}=require('../../utils/replayExecutionHistory');
// The phone's gear. `chart` is null while no chart is on screen; the report
// row works anyway, since that may be the very fault worth reporting.
const TITLES={menu:'Chart options',type:'Chart type',trades:'Trades on chart',labels:'Order labels',candle:'Candle change',confirmations:'Order confirmations',alerts:'Alert settings',report:'Report a problem',technical:'Technical details'};
const tradesSummary=h=>!h.enabled?'Off':h.mode==='last'?'Last trade':h.mode==='custom'?'Last '+h.count:'All';
const labelsSummary=(units,side)=>LABEL_UNITS.filter(u=>units.includes(u.id)).map(u=>u.id==='currency'?'$':u.id==='percent'?'%':u.label).join(', ')+' · '+(side==='left'?'left':'right');
const confirmationSummary=value=>{const all=Object.values(value),on=all.filter(Boolean).length;return on===all.length?'Always ask':on?'Ask for '+on+' of '+all.length:'Never ask';};
const Arrow=()=><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>;
function Row({label,value,onClick,disabled}){
 return <button type="button" className="rr-chart-option" disabled={disabled} onClick={onClick}><span>{label}</span><span className="rr-chart-option-value">{value}</span><Arrow/></button>;
}
function ChartOptionsMenu({chart,onClose,developerTools=false,technical=null,showReport=true,desktop=false,alerts=false}){
 const home=desktop&&!developerTools?'report':'menu',[page,setPage]=useState(home),[error,setError]=useState(''),[saving,setSaving]=useState(false);
 const settings=chart?.settings,ready=settings?.status==='ready';
 const editing=['trades','labels','confirmations','candle'].includes(page);
 // Leaving a page saves it; nothing on the phone needs a separate Save.
 const leave=async next=>{
  if(saving)return;
  if(editing&&ready&&settings.dirty()){
   if(!validExecutionCount(settings.executionHistory.count))return;
   setSaving(true);const saved=await settings.save();setSaving(false);if(!saved)return;
  }
  setError('');next();
 };
 const back=()=>void leave(()=>setPage('menu')),close=()=>void leave(onClose);
 // TradeCanvas's own dialog needs ours out of the way first.
 const native=()=>{if(chart.openNativeSettings())onClose();else setError('Chart settings are unavailable right now.');};
 const type=chart?.chartType();
 return <AppModal title={desktop&&page==='menu'?'Live settings':TITLES[page]} onCancel={close} onBack={page===home?undefined:back} closeButton busy={saving} dismissOnBackdrop>
  {page==='menu'&&<div className="space-y-3" data-chart-options>
   {chart?<>
    <div className="rr-chart-options">
     <Row label="Chart type" value={type?.label} disabled={!type} onClick={()=>setPage('type')}/>
     <div className="grid grid-cols-2 gap-1.5">
      <button type="button" className="rr-chart-option justify-center" disabled={!chart.canUndo} onClick={chart.undo}>Undo</button>
      <button type="button" className="rr-chart-option justify-center" disabled={!chart.canRedo} onClick={chart.redo}>Redo</button>
     </div>
     <div role="group" aria-label="Chart theme" className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-bg-input p-1">{THEMES.map(([key,label])=><button key={key} type="button" aria-pressed={chart.theme===key} onClick={()=>chart.chooseTheme(key)} className={'rounded-md min-h-[36px] text-sm '+(chart.theme===key?'bg-accent text-accent-text':'text-text-secondary')}>{key==='app'?'Follow RR':label}</button>)}</div>
    </div>
    <div className="rr-chart-options">
     <Row label="Trades on chart" value={ready?tradesSummary(settings.executionHistory):''} onClick={()=>setPage('trades')}/>
     <Row label="Order labels" value={ready?labelsSummary(settings.units,settings.tagSide):''} onClick={()=>setPage('labels')}/>
     {settings.confirmations&&<Row label="Order confirmations" value={ready?confirmationSummary(settings.confirmations):''} onClick={()=>setPage('confirmations')}/>}
     <Row label="Candle change" value={ready?settings.candleChange?'On':'Off':''} onClick={()=>setPage('candle')}/>
     <Row label="More chart settings" onClick={native}/>
    </div>
   </>:!desktop&&<p className="text-sm text-text-secondary">The chart settings appear here when a chart is open.</p>}
   {!chart&&alerts&&<div className="rr-chart-options"><Row label="Alert settings" onClick={()=>setPage('alerts')}/></div>}
   {error&&<p role="alert" className="text-sm text-warning">{error}</p>}
   {(showReport||developerTools)&&<div className={'rr-chart-options'+(desktop?'':' border-t border-border pt-3')}>
    {showReport&&<Row label="Report a problem" onClick={()=>setPage('report')}/>}
    {developerTools&&technical&&<Row label="Technical details" onClick={()=>setPage('technical')}/>}
    {developerTools&&<a className="rr-chart-option" href="/trades?tab=demo" target="_blank" rel="noopener noreferrer" onClick={onClose}><span>Open demo</span><span className="rr-chart-option-value"/><Arrow/></a>}
   </div>}
  </div>}
  {page==='type'&&<div className="rr-chart-options" role="group" aria-label="Chart type">{chart?.chartTypes().map(t=><button key={t.value} type="button" className="rr-chart-option" aria-pressed={t.active} onClick={()=>{t.choose();onClose();}}><span className="shrink-0" aria-hidden="true" dangerouslySetInnerHTML={{__html:t.icon}}/><span className="flex-1 text-left">{t.label}</span></button>)}</div>}
  {editing&&chart&&<div className="space-y-3 rr-chart-option-page">
   {page==='trades'&&<TradeHistoryFields untitled value={settings.executionHistory} onChange={settings.setExecutionHistory} ready={ready} followStatistics={settings.followStatistics}/>}
   {page==='labels'&&<OrderLabelFields untitled units={settings.units} onChange={settings.setUnits} tagSide={settings.tagSide} onTagSideChange={settings.setTagSide} spec={settings.spec} ready={ready}/>}
   {page==='confirmations'&&settings.confirmations&&<ConfirmationFields untitled value={settings.confirmations} onChange={settings.setConfirmations} ready={ready} note="Ticked actions ask first. Without the tick, the order is sent at once."/>}
   {page==='candle'&&<CandleChangeFields value={settings.candleChange} onChange={settings.setCandleChange} ready={ready}/>}
   {settings.status==='loading'&&<p role="status" className="text-xs text-text-secondary">Loading saved settings…</p>}
   {settings.error&&<p role="alert" className="text-sm text-warning">{settings.error}{settings.status==='load-error'?<button type="button" className="ml-2 underline" onClick={settings.retry}>Retry</button>:<button type="button" className="ml-2 underline" onClick={()=>{settings.cancel();setPage('menu');}}>Leave without saving</button>}</p>}
   <button type="button" className="w-full rounded-lg bg-accent text-accent-text min-h-[44px] text-sm font-semibold disabled:opacity-40" disabled={saving||ready&&!validExecutionCount(settings.executionHistory.count)} onClick={back}>{saving?'Saving…':'Done'}</button>
  </div>}
  {page==='alerts'&&<AlertSettingsPage/>}
  {page==='report'&&<TradingDiagnosticsControls/>}
  {page==='technical'&&technical}
 </AppModal>;
}
module.exports=ChartOptionsMenu;
