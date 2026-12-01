const React=require('react');
const {AppModal}=require('./AppModal');
const {RULES}=require('../../utils/personalRisk');
function ReplayRiskNotice({notice,onAcknowledge,modalReady=true}){
 if(!notice)return null;
 const locked=notice.items.some(r=>r.mode==='lock');
 const fmt=(n,unit)=>unit==='count'?String(n):'$'+n.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
 const body=<div className="space-y-3">
  <p className={'text-sm font-semibold '+(locked?'text-negative':'text-warning')}>{locked?'Personal risk lockout':'Personal risk warning'}</p>
  {notice.items.map((r,i)=><div key={i} className="rounded-lg border border-border p-2 text-sm"><div className="flex justify-between gap-2"><strong>{RULES.find(([id])=>id===r.rule)?.[1]??r.rule}</strong><span className={r.mode==='lock'?'text-negative':'text-warning'}>{r.mode==='lock'?'Enforced':'Warning'}</span></div><div className="flex justify-between gap-2 text-xs tabular-nums mt-1"><span className="text-text-secondary">Reached / Limit</span><strong>{fmt(r.value,r.unit)} / {fmt(r.limit,r.unit)}</strong></div></div>)}
  <p className="text-xs text-text-secondary">{notice.pause?'Playback paused. Acknowledging does not resume playback.':'Playback is not paused by your notification preference.'} {locked?'New or increased exposure is restricted while the lockout is active. Closing and reducing remain available. Acknowledging does not override the lockout.':'Warnings do not restrict trading.'}</p>
  <div className="flex justify-end"><button type="button" className="rounded-lg bg-accent text-accent-text px-4 py-2 text-sm font-semibold" onClick={onAcknowledge}>Acknowledge</button></div>
 </div>;
 if(notice.pause)return modalReady?<AppModal title="Risk limit reached" onCancel={onAcknowledge}>{body}</AppModal>:null;
 return <section role="alert" className={'absolute top-16 right-3 z-[70] w-[360px] max-w-[calc(100%-1.5rem)] max-h-[70dvh] overflow-y-auto rounded-lg bg-bg-surface shadow-xl border-2 p-3 '+(locked?'border-negative':'border-warning')}>{body}</section>;
}
module.exports=ReplayRiskNotice;
