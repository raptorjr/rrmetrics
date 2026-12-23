const React=require('react');
const {ticksFromField,MAX_TICKS,DEFAULT_TICKS}=require('../../utils/practiceBracketTrading');
const button='rounded border border-border px-3 py-2 text-xs disabled:opacity-40';
const field='w-full rounded border border-border bg-bg-input px-2 py-2 text-sm text-text-primary';
// One row per line of the open position. "No SL" is information, not a warning.
function Line({name,row,disabled,preset,onSet,onRemove,format}){
 return <div className="flex items-center justify-between gap-2"><span>{!row?'No '+name+' at TopstepX':row.hidden?'No '+name:name+' '+format(row.price)+' · '+Math.abs(row.ticks)+' ticks'}</span>
  {row&&<button type="button" className={button} disabled={disabled} onClick={row.hidden?onSet:onRemove}>{row.hidden?'Set '+name+' ('+preset+' ticks)':'Remove '+name}</button>}</div>;
}
function PracticeBracketTradingPanel({enabled,toggleDisabled,onToggle,stop,target,onStop,onTarget,onSave,position,lines,disabled,onSetLine,format,busy}){
 const valid=v=>ticksFromField(v)!==undefined,preset=v=>ticksFromField(v)??DEFAULT_TICKS;
 return <div className="rounded border border-border p-2 text-xs space-y-2">
  <label className="flex items-center gap-2"><input type="checkbox" checked={enabled} disabled={toggleDisabled} onChange={e=>onToggle(e.target.checked)}/> Dynamic OCO · Position Brackets (Practice)</label>
  {enabled&&<>
   <div className="grid grid-cols-2 gap-2"><label>SL (ticks)<input className={field} type="text" inputMode="numeric" placeholder="None" value={stop} onChange={e=>onStop(e.target.value)} onBlur={onSave}/></label><label>TP (ticks)<input className={field} type="text" inputMode="numeric" placeholder="None" value={target} onChange={e=>onTarget(e.target.value)} onBlur={onSave}/></label></div>
   {(!valid(stop)||!valid(target))&&<p className="text-warning">Use whole ticks from 1 to {MAX_TICKS}, or leave empty for none.</p>}
   {position?<div className="space-y-1"><Line name="SL" row={lines.stop} disabled={disabled} preset={preset(stop)} format={format} onSet={()=>onSetLine('stop',preset(stop))} onRemove={()=>onSetLine('stop',null)}/><Line name="TP" row={lines.target} disabled={disabled} preset={preset(target)} format={format} onSet={()=>onSetLine('target',preset(target))} onRemove={()=>onSetLine('target',null)}/></div>
    :<p className="text-text-secondary">TopstepX must be set to Position Brackets with the automatic bracket on, and Risk and Profit filled in. Its own distances apply until RR has moved the lines, usually about a second after entry. Limit and stop entries keep TopstepX's distances for now.</p>}
   {busy&&<p role="status" className="text-text-secondary">Working…</p>}
  </>}
 </div>;
}
module.exports=PracticeBracketTradingPanel;
