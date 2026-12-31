// SL and TP for the next order, in the order entry (owner decision
// 2026-12-28). Folded it is one line; open it holds the two fields. RR puts
// TopstepX's own bracket at these distances when the order fills, so the
// trader never needs to know how (Dynamic OCO on Position Brackets).
const React=require('react');
const {useState}=React;
const FoldArrow=require('../shared/FoldArrow');
const InfoTooltip=require('../shared/InfoTooltip');
const {ticksFromField,MAX_TICKS}=require('../../utils/practiceBracketTrading');
const {exitSummary}=require('../../utils/practiceExitSummary');
const OPEN_KEY='rr.orderExitRowOpen';
const field='w-full rounded border border-border bg-bg-input px-2 py-2 text-sm text-text-primary';
const HELP='SL and TP in ticks from the fill price, for each order you place. Empty means none.\n\nMarket orders get them as they fill. A limit or stop order gets them when it fills; drag them on the chart while it waits.\n\nWith a position open, drag SL or TP out of the position line to add one. To split, hold the number on a line, slide sideways to choose how many, then drag up or down. Drop on another line to merge. The X on a line removes it.\n\nNeeds TopstepX set to Position Brackets with the automatic bracket on.';
// Browser storage can be missing or refuse; the row then starts folded.
function readOpen(){try{return globalThis.localStorage?.getItem(OPEN_KEY)==='1';}catch{return false;}}
function writeOpen(open){try{globalThis.localStorage?.setItem(OPEN_KEY,open?'1':'0');}catch{/* folded next time */}}
// Virtual fills in the browser, so nothing needs setting up at TopstepX.
const VIRTUAL_HELP=HELP.split('\n\nNeeds TopstepX')[0];
function PracticeExitRow({virtual=false,stop,target,onStop,onTarget,onSave,tickValue,quantity,disabled=false,split=false}){
 const [open,setOpen]=useState(readOpen);
 const toggle=()=>setOpen(v=>{writeOpen(!v);return !v;});
 const summary=exitSummary(stop,target,tickValue,quantity),valid=v=>ticksFromField(v)!==undefined;
 return <div className="rounded-lg border border-border text-xs">
  <div className="flex items-center gap-2 px-2 py-1.5">
   <button type="button" className="flex-1 min-w-0 text-left" aria-expanded={open} onClick={toggle}>
    <span className="flex items-center gap-1"><FoldArrow open={open}/><span className="min-w-0" data-rr-exit-summary><span className="text-text-secondary text-[11px] font-semibold uppercase tracking-wider">SL / TP</span><span className="text-text-secondary"> – </span><span className="text-text-primary tabular-nums">{summary.ticks}</span></span></span>
    {summary.money&&<span className="block pl-[18px] text-text-secondary tabular-nums">{summary.money}</span>}
   </button>
   <InfoTooltip text={virtual?VIRTUAL_HELP:HELP} label="About SL and TP"/>
  </div>
  {open&&<div className="space-y-2 px-2 pb-2">
   <div className="grid grid-cols-2 gap-2"><label>SL (ticks)<input className={field} type="text" inputMode="numeric" placeholder="None" disabled={disabled} value={stop} onChange={e=>onStop(e.target.value)} onBlur={onSave}/></label><label>TP (ticks)<input className={field} type="text" inputMode="numeric" placeholder="None" disabled={disabled} value={target} onChange={e=>onTarget(e.target.value)} onBlur={onSave}/></label></div>
   {(!valid(stop)||!valid(target))&&<p className="text-warning">Use whole ticks from 1 to {MAX_TICKS}, or leave empty for none.</p>}
  </div>}
  {split&&<p className="px-2 pb-2 text-text-secondary">Split: keep RR open. If RR is closed, a split order can be left at TopstepX after the position is gone.</p>}
 </div>;
}
module.exports=PracticeExitRow;
