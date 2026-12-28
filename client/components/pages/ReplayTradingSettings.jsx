const React=require('react');
const {useId}=React;
const {AppModal,useConfirm}=require('../shared/AppModal');
const InfoTooltip=require('../shared/InfoTooltip');
const {THEMES,OrderLabelFields,TradeHistoryFields,ConfirmationFields}=require('../settings/ChartSettingGroups');
const {defaultExecutionHistory}=require('../../utils/replayExecutionHistory');
const {defaultConfirmations}=require('../../utils/practiceConfirmationPreferences');
const {defaultMemory,RAW_CACHE_CHOICES,RETAINED_RESOLUTIONS}=require('../../utils/replayTradingDisplay');
// The desktop's chart Settings: the phone's groups on the left, the chosen one
// on the right. Each change is saved as it is made, so there is no Save or Cancel.
const GROUPS=[['chart','Chart'],['trades','Trades on chart'],['labels','Order labels'],['confirmations','Order confirmations'],['advanced','Advanced']];
const SYNC=[['off','Off'],['time','Time only'],['both','Time and price']];
const section='space-y-2 border-t border-border pt-4 first:border-t-0 first:pt-0',title='text-sm font-semibold',select='mt-1 w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm';
const Heading=({id,text,info})=><div className="flex items-center gap-2"><h4 id={id} className={title}>{text}</h4>{info&&<InfoTooltip text={info}/>}</div>;
function Choices({labelledBy,options,value,disabled,onChange}){
 return <div role="group" aria-labelledby={labelledBy} className="grid grid-cols-3 gap-1 rounded-lg bg-bg-input p-1">{options.map(([key,label])=><button key={key} type="button" disabled={disabled} aria-pressed={value===key} onClick={()=>onChange(key)} className={'rounded-md py-2 px-1 text-sm font-medium disabled:opacity-40 '+(value===key?'bg-accent text-accent-text':'text-text-secondary hover:text-text-primary')}>{label}</button>)}</div>;
}
function ReplayTradingSettings({group,onGroup,onClose,onMoreSettings,status,error,onRetry,keepValid,
 chartTheme,onChartThemeChange,showNavigation,onNavigationChange,crosshairSync='time',onCrosshairSyncChange,crosshairPriceAvailable=false,
 units,onChange,tagSide,onTagSideChange,spec,executionHistory,onExecutionHistoryChange,followStatistics=false,
 practiceConfirmations=null,onPracticeConfirmationsChange,memory,onMemoryChange,pagedMode}){
 const id=useId(),askConfirm=useConfirm(),ready=status==='ready';
 const groups=GROUPS.filter(([key])=>key!=='confirmations'||practiceConfirmations),page=groups.some(([key])=>key===group)?group:'chart';
 // A number left half typed goes back to the last valid one.
 const leave=next=>{if(ready)keepValid();next();};
 const reset=async()=>{
  if(!await askConfirm({title:'Reset chart settings?',message:'Every group here goes back to its defaults. Your chart theme and More chart settings are kept.',confirmLabel:'Reset'}))return;
  onChange(['currency']);onTagSideChange('right');onNavigationChange(true);if(crosshairPriceAvailable)onCrosshairSyncChange('time');onMemoryChange(defaultMemory());onExecutionHistoryChange(defaultExecutionHistory());if(practiceConfirmations)onPracticeConfirmationsChange(defaultConfirmations());
 };
 return <AppModal title="Settings" wide closeButton dismissOnBackdrop onCancel={()=>leave(onClose)}>
  <div className="grid grid-cols-[180px_minmax(0,1fr)] h-[470px] max-h-[calc(90dvh-6rem)] border-t border-border -mx-5 -mb-5" data-chart-settings>
   <div className="flex flex-col gap-1 p-3 border-r border-border overflow-y-auto">
    <nav aria-label="Settings groups" className="flex flex-col gap-1">{groups.map(([key,label])=><button key={key} type="button" aria-current={page===key?'true':undefined} onClick={()=>leave(()=>onGroup(key))} className={'rounded-lg px-3 py-2 text-left text-sm '+(page===key?'bg-bg-input text-text-primary font-medium':'text-text-secondary hover:text-text-primary')}>{label}</button>)}</nav>
    <button type="button" disabled={!ready} onClick={reset} className="mt-auto rounded-lg px-3 py-2 text-left text-sm text-text-secondary hover:text-text-primary disabled:opacity-40">Reset defaults</button>
   </div>
   <section aria-label={groups.find(([key])=>key===page)[1]} className="p-5 overflow-y-auto space-y-4">
    {status==='loading'&&<p role="status" className="text-xs text-text-secondary">Loading saved settings…</p>}
    {error&&<p role="alert" className="text-sm text-warning">{error}{status==='load-error'&&<button type="button" className="ml-2 underline" onClick={onRetry}>Retry</button>}</p>}
    {page==='chart'&&<>
     <div className={section}><Heading id={id+'theme'} text="Chart theme" info="Remembered in this browser."/><Choices labelledBy={id+'theme'} options={THEMES} value={chartTheme} onChange={onChartThemeChange}/></div>
     {crosshairPriceAvailable&&<div className={section}><Heading id={id+'sync'} text="Crosshair synchronization" info="Time and price mirrors the same market price on charts showing the identical symbol, independently of each chart's zoom. Different symbols mirror time only."/><Choices labelledBy={id+'sync'} options={SYNC} value={crosshairSync} disabled={!ready} onChange={onCrosshairSyncChange}/></div>}
     <div className={section}><div className="flex items-center gap-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showNavigation} disabled={!ready} onChange={e=>onNavigationChange(e.target.checked)}/>Show chart navigation buttons</label><InfoTooltip text="Show or hide the zoom, scroll and reset buttons that appear when hovering near the bottom of the chart. Mouse and keyboard navigation remain available."/></div></div>
     <div className={section}><button type="button" className="rr-chart-option" onClick={()=>leave(onMoreSettings)}><span className="flex-1 text-left">More chart settings<span className="block text-xs text-text-secondary">Candle colors, scales, status line</span></span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button></div>
    </>}
    {page==='trades'&&<TradeHistoryFields value={executionHistory} onChange={onExecutionHistoryChange} ready={ready} followStatistics={followStatistics}/>}
    {page==='labels'&&<OrderLabelFields units={units} onChange={onChange} tagSide={tagSide} onTagSideChange={onTagSideChange} spec={spec} ready={ready}/>}
    {page==='confirmations'&&<ConfirmationFields value={practiceConfirmations} onChange={onPracticeConfirmationsChange} ready={ready} note="Ticked actions ask first. Without the tick, the order is sent at once."/>}
    {page==='advanced'&&<div className="space-y-3">
     <Heading text="Historical data cache"/>
     <div><div className="flex items-center gap-2"><label className="text-sm" htmlFor={id+'raw'}>Raw source page cache per market</label><InfoTooltip text="Up to 20,000 source bars per page. Smaller caches use less memory; execution always uses the original resolution."/></div><select id={id+'raw'} disabled={!ready} value={memory.rawPages} onChange={e=>{const rawPages=Number(e.target.value);onMemoryChange(m=>({...m,rawPages}));}} className={select}>{RAW_CACHE_CHOICES.map(n=><option key={n} value={n}>{n===3?'Automatic · 3 pages':n+' '+(n===1?'page':'pages')}</option>)}</select></div>
     <div><div className="flex items-center gap-2"><label className="text-sm" htmlFor={id+'chart'}>Minimum retained inactive chart resolution</label><InfoTooltip text="Keep up to two recently used inactive chart series at or above this timeframe for quicker switching. Active charts retain their exact history; finer data can be reloaded from disk."/></div><select id={id+'chart'} disabled={!ready} value={memory.retainedResolution} onChange={e=>{const retainedResolution=e.target.value;onMemoryChange(m=>({...m,retainedResolution}));}} className={select}>{RETAINED_RESOLUTIONS.map(tf=><option key={tf} value={tf}>{tf==='auto'?'Automatic · active charts only':tf}</option>)}</select></div>
     {!pagedMode&&<p className="text-xs text-text-secondary">These preferences apply to paged replay sessions, not legacy content-hash sessions.</p>}
    </div>}
   </section>
  </div>
 </AppModal>;
}
module.exports=ReplayTradingSettings;
