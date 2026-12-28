const React=require('react');
const {useId}=React;
const InfoTooltip=require('../shared/InfoTooltip');
const {validExecutionCount,MAX_COMPLETED_TRADES}=require('../../utils/replayExecutionHistory');
const {CONFIRMATION_OPTIONS}=require('../../utils/practiceConfirmationPreferences');
const {LABEL_UNITS,formatTradingAmounts}=require('../../utils/replayTradingDisplay');
// RR's own chart settings, one group each. The desktop Settings dialog and the
// phone's Chart options show the same groups, so a setting exists only once.
const heading='font-semibold text-sm';
const Title=({text,info,hidden})=>hidden?null:<div className="flex items-center gap-2"><h3 className={heading}>{text}</h3><InfoTooltip text={info}/></div>;
const THEMES=[['app','Follow application'],['light','Light'],['dark','Dark']];
function ChartThemeFields({value,onChange}){
 const id=useId();
 return <div>
  <div className="flex items-center gap-2"><label className="text-sm font-semibold" htmlFor={id}>Chart theme</label><InfoTooltip text="Applies immediately and is remembered in this browser."/></div>
  <select id={id} className="mt-2 w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm" value={value} onChange={e=>onChange(e.target.value)}>
   {THEMES.map(([key,label])=><option key={key} value={key}>{label}</option>)}
  </select>
 </div>;
}
function OrderLabelFields({units,onChange,tagSide,onTagSideChange,spec,ready,untitled=false}){
 const id=useId(),entry=spec.basePrice;
 const preview=ticks=>formatTradingAmounts({side:'buy',entryPrice:entry,currentPrice:entry+ticks*spec.tickSize,openQuantity:1},spec,units);
 return <div className="space-y-4">
  <div>
   <Title hidden={untitled} text="Order and position labels" info="Choose one or more units. Currency includes all contracts. Points, ticks and percentage describe price movement. Pending entries show distance from the current market, not profit or loss. Preview changes immediately, then save for all devices."/>
   <div className={untitled?'':'mt-3'}><div className="flex items-center gap-2"><span id={id} className="text-sm">Label position</span><InfoTooltip text="Move position, stop-loss, take-profit and pending order labels away from the newest candles."/></div><div role="group" aria-labelledby={id} className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-bg-input p-1">{['left','right'].map(side=><button key={side} type="button" disabled={!ready} aria-pressed={tagSide===side} onClick={()=>onTagSideChange(side)} className={'rounded-md py-2 text-sm font-medium disabled:opacity-40 '+(tagSide===side?'bg-accent text-accent-text':'text-text-secondary hover:text-text-primary')}>{side==='left'?'Left':'Right'}</button>)}</div></div>
   <div className="mt-3 space-y-2 rr-setting-choices">
    {LABEL_UNITS.map(unit=><label key={unit.id} className="flex items-center gap-3 text-sm cursor-pointer">
     <input type="checkbox" checked={units.includes(unit.id)} disabled={!ready||(units.length===1&&units.includes(unit.id))}
      onChange={event=>{
       const checked=event.currentTarget.checked;
       onChange(previous=>!checked&&previous.length===1?previous:checked?[...new Set([...previous,unit.id])]:previous.filter(id=>id!==unit.id));
      }}/>
     {unit.label}
    </label>)}
   </div>
  </div>
  <div className="border border-border rounded-lg p-3 bg-bg-page text-xs">
   <div className="font-medium text-text-secondary mb-2">Preview · one contract</div>
   <div className="relative overflow-hidden rounded border border-border py-2 space-y-3">
    <svg aria-hidden="true" className="absolute inset-0 w-full h-full opacity-60 pointer-events-none" viewBox="0 0 300 120" preserveAspectRatio="none">
     {[15,25,32,28,44,40,58,51,65,58,77,70,90,82].map((v,i)=><g key={i} stroke={i%3===0?'rgb(var(--negative))':'rgb(var(--positive))'} fill={i%3===0?'rgb(var(--negative))':'rgb(var(--positive))'}><line x1={70+i*15} x2={70+i*15} y1={110-v-8} y2={110-v+12}/><rect x={66+i*15} y={110-v-3} width="8" height="10"/></g>)}
    </svg>
    {[['TP',96,'rgb(var(--positive))'],['Long',24,'rgb(var(--info))'],['SL',-80,'rgb(var(--negative))']].map(([label,ticks,color])=><div key={label} className={'relative flex px-2 '+(tagSide==='left'?'justify-start':'justify-end')}><div className="absolute left-0 right-0 top-1/2 border-t" style={{borderColor:color}}/><div className="relative max-w-full rounded border bg-bg-surface px-2 py-1 text-[11px] leading-tight break-words" style={{borderColor:color}}><span className="font-semibold mr-1" style={{color}}>{label}</span>{preview(ticks)}</div></div>)}
   </div>
  </div>
 </div>;
}
function TradeHistoryFields({value,onChange,ready,followStatistics=false,untitled=false}){
 const name=useId(),validCount=validExecutionCount(value.count);
 return <div className="space-y-2 rr-setting-choices">
  <Title hidden={untitled} text="Trade history on chart" info={followStatistics?'Same period as Statistics uses Today, Month or Account from the Live statistics panel. Last trade and custom count ignore the selected period. Chart markers use available imported and recent provider executions for this exact contract; completed trades are selected by exit trading date. Related fills can be connected.':'Shows recorded fills for the current replay period on its execution instrument. The limit counts completed trades, not individual fills. The open position is included independently. Filled triangles increase exposure, outlined triangles reduce it. Hover a marker for details; related fills can be joined in recorded order. Non-time-aligned charts do not show execution history.'}/>
  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.enabled} disabled={!ready} onChange={e=>onChange(h=>({...h,enabled:e.target.checked}))}/>Show executions</label>
  <fieldset disabled={!ready||!value.enabled} className="space-y-2 disabled:opacity-50">
   <legend className="text-xs text-text-secondary mb-1">Completed trades to display</legend>
   {['last','custom','all'].map(mode=><div key={mode} className="flex gap-2 items-center text-sm min-h-[34px]"><label className="flex items-center gap-2"><input type="radio" name={name} checked={value.mode===mode} onChange={()=>onChange(h=>({...h,mode,count:validExecutionCount(h.count)?h.count:5}))}/>{mode==='last'?'Last trade':mode==='custom'?'Last':followStatistics?'Same period as Statistics':'All trades'}</label>{untitled&&followStatistics&&mode==='all'&&<InfoTooltip label="About Same period as Statistics" text="Shows the trades of the period chosen in the Statistics panel: Today, Month or Account."/>}{mode==='custom'&&<><input aria-label="Number of completed trades" type="number" min="1" max={MAX_COMPLETED_TRADES} step="1" value={value.count} disabled={value.mode!=='custom'} onChange={e=>onChange(h=>({...h,count:e.target.value}))} aria-invalid={!validCount} className="w-24 rounded border border-border bg-bg-input px-2 py-1 text-sm disabled:opacity-50"/><span>trades</span></>}</div>)}
   <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.connect} onChange={e=>onChange(h=>({...h,connect:e.target.checked}))}/>Connect related executions</label>
   <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.quantities} onChange={e=>onChange(h=>({...h,quantities:e.target.checked}))}/>Show execution quantities</label>
  </fieldset>
  {!validCount&&<p role="alert" className="text-xs text-negative">Enter a whole number between 1 and {MAX_COMPLETED_TRADES.toLocaleString()}.</p>}
 </div>;
}
function ConfirmationFields({value,onChange,ready,note,untitled=false}){
 return <div className="space-y-2 rr-setting-choices">
  <Title hidden={untitled} text="Practice order confirmations" info="Checked actions show an extra confirmation dialog. Unchecked actions can send immediately after fresh state and authorization checks. Native bracket warnings and potentially protective cancellations still require review. Only Practice execution is enabled."/>
  <p className="text-xs text-text-secondary">{note}</p>
  {CONFIRMATION_OPTIONS.map(([key,label])=><label key={key} className="flex gap-2 items-center text-sm"><input type="checkbox" checked={value[key]} disabled={!ready} onChange={e=>onChange(old=>({...old,[key]:e.target.checked}))}/>{label}</label>)}
 </div>;
}
// Phone only: the desktop chart has room for the change and always shows it.
function CandleChangeFields({value,onChange,ready}){
 return <div className="space-y-2 rr-setting-choices">
  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value} disabled={!ready} onChange={e=>onChange(e.target.checked)}/>Show candle change</label>
  <p className="text-xs text-text-secondary">The change from the previous candle's close, after open, high, low and close. Markets with long prices, such as Micro Nasdaq, may need a second row for it.</p>
 </div>;
}
module.exports={THEMES,ChartThemeFields,OrderLabelFields,TradeHistoryFields,ConfirmationFields,CandleChangeFields};
