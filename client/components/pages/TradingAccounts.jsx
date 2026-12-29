const React=require('react');
const {useState}=React;
const {AppModal}=require('../shared/AppModal');
const InfoTooltip=require('../shared/InfoTooltip');
const {liveRequest}=require('../../utils/liveAccess');
const {typeName}=require('../../utils/accountCheck');
const {tenthsOf}=require('../../utils/tradingAccounts');
const parse=text=>{const n=Number(String(text).trim().replace(',','.'));return String(text).trim()&&tenthsOf(n)!==null?n:null;};
// One Combine or XFA: its switch and its largest size. Saves by itself.
function TradingAccountRow({account:a,connectionId,open,onSaved}){
 const [saved,setSaved]=useState(null),[text,setText]=useState(a.maxMinis==null?'':String(a.maxMinis)),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const enabled=saved?.enabled??a.tradingEnabled===true,maxMinis=saved?saved.maxMinis:a.maxMinis??null,name=a.displayName??a.name;
 const save=async next=>{
  setBusy(true);setError('');
  try{const r=await liveRequest('trading-accounts',null,{connectionId,accountId:a.id,...next});setSaved({enabled:r.enabled,maxMinis:r.maxMinis});onSaved?.();return true;}
  catch(e){setError(e?.message||'Could not save. Try again.');return false;}
  finally{setBusy(false);}
 };
 const leave=()=>{
  const n=parse(text);
  if(n===null){setText(maxMinis==null?'':String(maxMinis));if(text.trim())setError('Enter the largest size in minis, from 0.1 to 150.');return;}
  if(n!==maxMinis)void save({enabled,maxMinis:n});else setError('');
 };
 const toggle=()=>{const n=parse(text);if(!enabled&&n===null){setError('Enter the largest size first.');return;}void save({enabled:!enabled,maxMinis:n??maxMinis});};
 return <div className="rounded-lg border border-border bg-bg-input p-3 space-y-2" data-trading-account={a.id}>
  <div className="flex items-center gap-3"><div className="flex-1 min-w-0"><span className="block text-sm font-semibold break-words">{name}</span><span className="text-xs text-text-secondary">{typeName(a.tradingType)} · {enabled?'RR can trade it':'Read-only'}</span></div>
   <button type="button" role="switch" aria-label={'Trade '+name} aria-checked={enabled} disabled={busy||enabled&&open} onClick={toggle} className={'relative shrink-0 w-11 h-6 rounded-full border border-border transition-colors disabled:opacity-50 '+(enabled?'bg-accent':'bg-bg-page')}><span aria-hidden="true" className={'absolute top-[3px] left-[3px] w-4 h-4 rounded-full transition-transform '+(enabled?'translate-x-5 bg-accent-text':'bg-text-secondary')}/></button></div>
  <label className="flex items-center justify-between gap-3 text-sm"><span>Largest size (minis)</span><input inputMode="decimal" aria-label={'Largest size in '+name} className="w-20 rounded-lg border border-border bg-bg-surface px-3 min-h-[44px] text-base text-right text-text-primary" value={text} disabled={busy} onChange={e=>{setText(e.target.value);setError('');}} onBlur={leave} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>
  {enabled&&open&&<p className="text-xs text-text-secondary">Has an open position or order, so it stays on until that is closed.</p>}
  {error&&<p role="alert" className="text-xs text-negative">{error}</p>}
 </div>;
}
function TradingAccounts({connectionId,snapshot,onClose,onSaved}){
 const accounts=(snapshot?.accounts??[]).filter(a=>a.tradingType);
 const open=id=>{const row=snapshot?.snapshots?.find(s=>s.accountId===id);return !!(row?.positions?.length||row?.orders?.length);};
 return <AppModal title="Trading in Combine and XFA" onCancel={onClose}><div className="space-y-3 text-sm" data-trading-accounts>
  <div className="flex items-start gap-1"><p className="flex-1 text-xs text-text-secondary">RR does not send an entry that would take the account above its largest size, or that is opposite to another Combine or XFA in the same market.</p><InfoTooltip text="Size is counted in minis over all markets, waiting orders included: 10 micros are 1 mini, 5 Micro Silver are 1. Closing is never stopped. RR does not follow Topstep's Scaling Plan, so raise the number yourself when your account grows. Topstep may also count markets that move together, such as NQ and ES, as opposite; RR does not check that."/></div>
  <p className="text-xs text-warning">Before the first trade: in TopstepX, Settings &gt; Risk Settings, choose Position Brackets and turn on the automatic bracket for that account too, wider than your SL and TP. RR cannot see that setting.</p>
  {accounts.map(a=><TradingAccountRow key={a.id} account={a} connectionId={connectionId} open={open(a.id)} onSaved={onSaved}/>)}
  {!accounts.length&&<p>TopstepX lists no active Combine or XFA.</p>}
  <div className="flex justify-end"><button type="button" className="rounded-lg border border-border bg-bg-input px-4 min-h-[44px] text-sm" onClick={onClose}>Close</button></div>
 </div></AppModal>;
}
module.exports=TradingAccounts;
