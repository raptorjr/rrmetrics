const React=require('react');
const {useState}=React;
const {AppModal}=require('../shared/AppModal');
const InfoTooltip=require('../shared/InfoTooltip');
const {liveRequest}=require('../../utils/liveAccess');
const {typeName}=require('../../utils/accountCheck');
const {tenthsOf}=require('../../utils/tradingAccounts');
const {SIZES,validSize,suggestSize,dayStart,sizeLimit,sizeText}=require('../../utils/topstepSizePlan');
const {historyMaxAgeMs}=require('../../utils/liveMirrorAdvisory');
const RANGE='Enter your limit in minis, from 0.1 to 150.';
const parse=text=>{const t=String(text).trim();if(!t)return null;const n=Number(t.replace(',','.'));return tenthsOf(n)!==null?n:undefined;};
const dollars=n=>(n<0?'-$':'$')+Math.abs(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
const control='rounded-lg border border-border bg-bg-surface px-3 min-h-[44px] text-base text-text-primary';
// One Combine or XFA: its switch, its size at Topstep and an optional own
// limit. Saves by itself.
function TradingAccountRow({account:a,connectionId,open,start,onSaved}){
 const name=a.displayName??a.name,[saved,setSaved]=useState(null),now=saved??{enabled:a.tradingEnabled===true,maxMinis:a.maxMinis??null,accountSize:a.accountSize??null};
 // Suggested from the names until something is saved; the trader can change it.
 const untouched=!saved&&!now.enabled&&now.maxMinis===null&&now.accountSize===null;
 const [size,setSize]=useState(()=>now.accountSize??(untouched?suggestSize(a.name,a.displayName):null)),[text,setText]=useState(now.maxMinis==null?'':String(now.maxMinis)),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const save=async next=>{
  setBusy(true);setError('');
  try{const r=await liveRequest('trading-accounts',null,{connectionId,accountId:a.id,...next});setSaved({enabled:r.enabled,maxMinis:r.maxMinis,accountSize:r.accountSize});onSaved?.();}
  catch(e){setError(e?.message||'Could not save. Try again.');}
  finally{setBusy(false);}
 };
 const own=parse(text),limit=sizeLimit({type:a.tradingType,size,own:own??null,start});
 const pickSize=value=>{
  const next=validSize(value)?value:null;setSize(next);setError('');
  if(next===null&&own==null){if(now.enabled)setError('Enter your own limit first, or choose a size.');return;}
  if(own!==undefined)void save({enabled:now.enabled,maxMinis:own,accountSize:next});
 };
 const leave=()=>{
  if(own===undefined){setError(RANGE);return;}
  if(own===null&&size===null&&now.enabled){setText(now.maxMinis==null?'':String(now.maxMinis));setError('Without an account size, your own limit is needed.');return;}
  setError('');if(own!==now.maxMinis)void save({enabled:now.enabled,maxMinis:own,accountSize:size});
 };
 const toggle=()=>{
  if(own===undefined){setError(RANGE);return;}
  if(!now.enabled&&own===null&&size===null){setError('Choose the account size first.');return;}
  void save({enabled:!now.enabled,maxMinis:own,accountSize:size});
 };
 return <div className="rounded-lg border border-border bg-bg-input p-3 space-y-2" data-trading-account={a.id}>
  <div className="flex items-center gap-3"><div className="flex-1 min-w-0"><span className="block text-sm font-semibold break-words">{name}</span><span className="text-xs text-text-secondary">{typeName(a.tradingType)} · {now.enabled?'RR can trade it':'Read-only'}</span></div>
   <button type="button" role="switch" aria-label={'Trade '+name} aria-checked={now.enabled} disabled={busy||now.enabled&&open} onClick={toggle} className={'relative shrink-0 w-11 h-6 rounded-full border border-border transition-colors disabled:opacity-50 '+(now.enabled?'bg-accent':'bg-bg-page')}><span aria-hidden="true" className={'absolute top-[3px] left-[3px] w-4 h-4 rounded-full transition-transform '+(now.enabled?'translate-x-5 bg-accent-text':'bg-text-secondary')}/></button></div>
  <label className="flex items-center justify-between gap-3 text-sm"><span>Account size</span><select aria-label={'Account size of '+name} className={control} value={size??''} disabled={busy} onChange={e=>pickSize(e.target.value)}>{SIZES.map(([key,label])=><option key={key} value={key}>{label}</option>)}<option value="">Other</option></select></label>
  <label className="flex items-center justify-between gap-3 text-sm"><span>Own limit in minis <span className="text-text-secondary">{size?'(optional)':''}</span></span><input inputMode="decimal" aria-label={'Own limit in '+name} className={control+' w-20 text-right'} value={text} disabled={busy} onChange={e=>{setText(e.target.value);setError('');}} onBlur={leave} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>
  {limit&&<p className="text-xs text-text-secondary" data-todays-limit>Max today: <strong className="text-text-primary">{sizeText(limit.minis)}</strong>{a.tradingType==='xfa'&&size?(start==null?' · RR does not know the last closing balance yet':' · balance at the last close '+dollars(start)):''}</p>}
  {now.enabled&&open&&<p className="text-xs text-text-secondary">Has an open position or order, so it stays on until that is closed.</p>}
  {error&&<p role="alert" className="text-xs text-negative">{error}</p>}
 </div>;
}
function TradingAccounts({connectionId,snapshot,onClose,onSaved}){
 const accounts=(snapshot?.accounts??[]).filter(a=>a.tradingType);
 const open=id=>{const row=snapshot?.snapshots?.find(s=>s.accountId===id);return !!(row?.positions?.length||row?.orders?.length);};
 const start=a=>dayStart(a,snapshot?.histories?.find(h=>h.accountId===a.id),snapshot?.accountReceivedAt,historyMaxAgeMs(snapshot))?.balance??null;
 return <AppModal title="Trading in Combine and XFA" onCancel={onClose}><div className="space-y-3 text-sm" data-trading-accounts>
  <div className="flex items-start gap-1"><p className="flex-1 text-xs text-text-secondary">RR follows Topstep's contract limits for the account size, and does not send an entry opposite to another Combine or XFA in the same market.</p><InfoTooltip text="A Combine has a fixed limit. An XFA follows Topstep's Scaling Plan, from its balance at the end of the last trading day. Size is counted in minis over all markets, waiting orders included: 10 micros are 1 mini, 5 Micro Silver are 1. Your own limit counts when it is lower. Choose Other for an account with different rules, or if Topstep has changed them, and enter your own limit. Closing is never stopped. Topstep may also count markets that move together, such as NQ and ES, as opposite; RR does not check that."/></div>
  <p className="text-xs text-warning">Before the first trade: in TopstepX, Settings &gt; Risk Settings, choose Position Brackets and turn on the automatic bracket for that account too, wider than your SL and TP. RR cannot see that setting.</p>
  {accounts.map(a=><TradingAccountRow key={a.id} account={a} connectionId={connectionId} open={open(a.id)} start={start(a)} onSaved={onSaved}/>)}
  {!accounts.length&&<p>TopstepX lists no active Combine or XFA.</p>}
  <div className="flex justify-end"><button type="button" className="rounded-lg border border-border bg-bg-input px-4 min-h-[44px] text-sm" onClick={onClose}>Close</button></div>
 </div></AppModal>;
}
module.exports=TradingAccounts;
