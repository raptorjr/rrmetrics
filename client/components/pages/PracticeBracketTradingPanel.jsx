const React=require('react');
const {ticksFromField,MAX_TICKS}=require('../../utils/practiceBracketTrading');
const field='w-full rounded border border-border bg-bg-input px-2 py-2 text-sm text-text-primary';
function PracticeBracketTradingPanel({enabled,toggleDisabled,onToggle,stop,target,onStop,onTarget,onSave,position,split=false,busy}){
 const valid=v=>ticksFromField(v)!==undefined;
 return <div className="rounded border border-border p-2 text-xs space-y-2">
  <label className="flex items-center gap-2"><input type="checkbox" checked={enabled} disabled={toggleDisabled} onChange={e=>onToggle(e.target.checked)}/> Dynamic OCO · Position Brackets (Practice)</label>
  {enabled&&<>
   <div className="grid grid-cols-2 gap-2"><label>SL (ticks)<input className={field} type="text" inputMode="numeric" placeholder="None" value={stop} onChange={e=>onStop(e.target.value)} onBlur={onSave}/></label><label>TP (ticks)<input className={field} type="text" inputMode="numeric" placeholder="None" value={target} onChange={e=>onTarget(e.target.value)} onBlur={onSave}/></label></div>
   {(!valid(stop)||!valid(target))&&<p className="text-warning">Use whole ticks from 1 to {MAX_TICKS}, or leave empty for none.</p>}
   <p className="text-text-secondary">{position?'Drag SL or TP out of the position line on the chart to add one. To split, hold the number on a line, slide sideways to choose how many, then drag up or down. Drop on another line to merge. The X on a line removes it.':"TopstepX must be set to Position Brackets with the automatic bracket on, and Risk and Profit filled in. Its own distances apply until RR has moved the lines, usually about a second after entry. Limit and stop entries get the SL and TP above; drag them on the chart while the order waits. RR sets them when the order fills, so keep RR open: until then TopstepX's own distances apply."}</p>
   {split&&<p className="text-text-secondary">Split: keep RR open. If RR is closed, a split order can be left at TopstepX after the position is gone.</p>}
   {busy&&<p role="status" className="text-text-secondary">Working…</p>}
  </>}
 </div>;
}
module.exports=PracticeBracketTradingPanel;
