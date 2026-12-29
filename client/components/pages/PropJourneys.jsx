const React=require('react');
const {useState,useEffect,useRef}=React;
const {AppModal}=require('../shared/AppModal');
const InfoTooltip=require('../shared/InfoTooltip');
const {authFetch}=require('../../helper');

// Simulated prop firm journeys (docs/VIRTUAL-PROP-ACCOUNTS.md): creation
// dialog and the journey list on the Virtual Trading page.
const money=n=>(n<0?'-$':'$')+Math.abs(n).toLocaleString(undefined,{minimumFractionDigits:0,maximumFractionDigits:2});
const input='w-full bg-bg-input border border-border rounded-lg px-3 py-2 text-sm text-text-primary';
const primary='bg-accent text-accent-text px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40';
const secondary='bg-bg-input border border-border text-text-primary px-3 py-2 rounded-lg text-sm disabled:opacity-40';
async function request(url,options){
 const response=await authFetch(url,options);
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'Request failed.');
 return data;
}
const post=(url,body)=>request(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body??{})});
const feeText=n=>n==null?'':String(n);
const validMoney=v=>v!==''&&Number.isFinite(Number(v))&&Number(v)>=0&&Math.abs(Number(v)*100-Math.round(Number(v)*100))<1e-6;

function PropJourneyDialog({availability,onCancel,onCreated}){
 const [ruleSets,setRuleSets]=useState(null),[loadError,setLoadError]=useState('');
 const [ruleKey,setRuleKey]=useState(''),[sizeKey,setSizeKey]=useState('');
 const [name,setName]=useState(''),[budget,setBudget]=useState('1000');
 const [fees,setFees]=useState({price:'',reset:'',activation:''}),[dll,setDll]=useState(false);
 const [marketChoice,setMarketChoice]=useState(''),[hideDates,setHideDates]=useState(true),[shiftPrices,setShiftPrices]=useState(true);
 const [developmentTest,setDevelopmentTest]=useState(!availability?.ready);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false);
 useEffect(()=>{
  let alive=true;
  request('/api/prop/rule-sets').then(d=>{if(!alive)return;setRuleSets(d.ruleSets);if(d.ruleSets[0])setRuleKey(d.ruleSets[0].id+':'+d.ruleSets[0].version);}).catch(e=>{if(alive)setLoadError(e.message);});
  return()=>{alive=false;};
 },[]);
 const ruleSet=ruleSets?.find(r=>r.id+':'+r.version===ruleKey);
 const size=ruleSet?.rules.sizes.find(z=>z.key===sizeKey);
 // A new rule set or size starts from its own prices; empty ones must be entered.
 useEffect(()=>{if(ruleSet&&!ruleSet.rules.sizes.some(z=>z.key===sizeKey))setSizeKey(ruleSet.rules.sizes[0].key);},[ruleKey,ruleSets]);
 useEffect(()=>{
  if(!size)return;
  setFees({price:feeText(size.fees.price),reset:feeText(size.fees.reset),activation:feeText(size.fees.activation)});
  setName(ruleSet.rules.firm+' '+size.label);
  if(size.dailyLossLimit==null)setDll(false);
 },[ruleKey,sizeKey,ruleSets]);
 const automatic=availability?.automaticMarkets,choices=availability?.marketChoices??[];
 const markets=automatic??choices.find(c=>c.instruments.join(',')===marketChoice)?.instruments;
 const resets=ruleSet?.rules.resetsAllowed;
 const feesValid=validMoney(fees.price)&&validMoney(fees.activation)&&(!resets||validMoney(fees.reset));
 const ready=!!size&&!!name.trim()&&Number(budget)>0&&feesValid&&Number(budget)>=Number(fees.price)&&(developmentTest?availability?.testReady:availability?.ready&&!!markets);
 const submit=async e=>{
  e.preventDefault();if(!ready||lock.current)return;
  lock.current=true;setBusy(true);setError('');
  try{
   const body={name:name.trim(),ruleSet:{id:ruleSet.id,version:ruleSet.version},sizeKey,budget:Number(budget),dailyLossLimit:dll,
    fees:{price:Number(fees.price),reset:resets?Number(fees.reset):null,activation:Number(fees.activation)},
    practice:{developmentTest,mask:{version:1,hideDates,shiftPrices},...(!developmentTest?{requiredMarkets:markets}:{})}};
   onCreated(await post('/api/prop/journeys',body));
  }catch(err){setError(err.message);}finally{lock.current=false;setBusy(false);}
 };
 const fee=(key,label,hint)=><label className="block text-xs text-text-secondary">{label}<input type="number" min="0" step=".01" required className={input+' mt-1'} value={fees[key]} disabled={busy} onChange={e=>setFees(f=>({...f,[key]:e.target.value}))} aria-describedby={hint?key+'-hint':undefined}/>{hint&&<span id={key+'-hint'} className="text-[11px] text-text-muted">{hint}</span>}</label>;
 return <AppModal title="New prop journey" busy={busy} onCancel={onCancel}><form onSubmit={submit} className="space-y-4">
  {loadError&&<p role="alert" className="text-sm text-negative">{loadError}</p>}
  {!ruleSets&&!loadError&&<p role="status" className="text-sm text-text-secondary">Loading rule sets…</p>}
  {ruleSet&&<>
   <div className="space-y-1"><div className="flex items-center gap-1"><label htmlFor="prop-rule-set" className="text-sm text-text-secondary">Rules</label><InfoTooltip text="Firm rules as entered in RR. The built-in Topstep rules are as published on the date in their name; check Topstep's current rules. A journey keeps the rules it started with."/></div>
    <select id="prop-rule-set" className={input} value={ruleKey} disabled={busy} onChange={e=>setRuleKey(e.target.value)}>{ruleSets.map(r=><option key={r.id+':'+r.version} value={r.id+':'+r.version}>{r.name}</option>)}</select></div>
   {ruleSet&&<div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Account size">{ruleSet.rules.sizes.map(z=><button key={z.key} type="button" role="radio" aria-checked={z.key===sizeKey} className={z.key===sizeKey?primary:secondary} disabled={busy} onClick={()=>setSizeKey(z.key)}>{z.label}</button>)}</div>}
   {size&&<p className="text-xs text-text-secondary">{money(size.startingBalance)} · Profit Target {money(size.profitTarget)} · Maximum Loss Limit {money(size.maxLossLimit)} · {size.maxMinis} contracts{ruleSet.rules.consistencyPercent?' · Consistency '+ruleSet.rules.consistencyPercent+'%':''}</p>}
   <label className="block text-sm text-text-secondary">Journey name<input required maxLength={120} className={input+' mt-1'} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label>
   <section className="space-y-2 border border-border rounded-lg p-3"><div className="flex items-center gap-1"><h4 className="text-sm font-semibold">Money</h4><InfoTooltip text="The budget is your own virtual money for this journey. Fees are paid from it and payouts go into it. When it cannot pay for another reset, the journey ends. Prices are prefilled where the firm shows them; enter the rest."/></div>
    <label className="block text-xs text-text-secondary">Budget ($)<input type="number" min="1" step=".01" required className={input+' mt-1'} value={budget} disabled={busy} onChange={e=>setBudget(e.target.value)}/></label>
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">{fee('price',ruleSet.rules.priceModel==='monthly'?'Monthly price ($)':'Price ($)')}{resets&&fee('reset','Reset ($)')}{fee('activation','XFA activation ($)')}</div>
    {!feesValid&&<p className="text-xs text-warning">Enter every fee; Topstep does not show this price on its pages.</p>}
    {feesValid&&Number(budget)<Number(fees.price)&&<p className="text-xs text-warning">The budget does not cover the first Combine.</p>}
   </section>
   {size?.dailyLossLimit!=null&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={dll} disabled={busy} onChange={e=>setDll(e.target.checked)}/>Daily Loss Limit ({money(size.dailyLossLimit)})<InfoTooltip text="Optional, chosen now for the whole journey, as at purchase. When today's loss reaches it, positions close, orders are cancelled and trading pauses until the next trading day. It does not fail the Combine."/></label>}
   {availability?.ready&&availability?.testReady&&<label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={developmentTest} disabled={busy} onChange={e=>setDevelopmentTest(e.target.checked)}/>Development test — MNQ (3 months)</label>}
   {!developmentTest&&availability?.ready&&!automatic&&<section className="space-y-2 border border-border rounded-lg p-3"><h4 className="text-sm font-semibold">Markets available throughout the journey</h4>{choices.map(c=><label key={c.instruments.join(',')} className="flex gap-2 items-center text-sm"><input type="radio" name="prop-market-choice" checked={marketChoice===c.instruments.join(',')} disabled={busy} onChange={()=>setMarketChoice(c.instruments.join(','))}/>{c.instruments.join(', ')}</label>)}</section>}
   <section className="space-y-2 border border-border rounded-lg p-3"><h4 className="text-sm font-semibold">Blind practice</h4><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hideDates} disabled={busy} onChange={e=>setHideDates(e.target.checked)}/>Hide historical dates and contract codes</label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={shiftPrices} disabled={busy} onChange={e=>setShiftPrices(e.target.checked)}/>Anonymize price levels</label></section>
  </>}
  {error&&<p role="alert" className="text-sm text-negative">{error}</p>}
  <div className="flex justify-end gap-2"><button type="button" className={secondary} disabled={busy} onClick={onCancel}>Cancel</button><button className={primary} disabled={busy||!ready}>{busy?'Starting…':size&&validMoney(fees.price)&&Number(fees.price)>0?'Buy Combine · '+money(Number(fees.price)):'Start journey'}</button></div>
 </form></AppModal>;
}

const STATUS={active:'Active',passed:'Passed',failed:'Failed',closed:'Closed'};
const statusTone={active:'text-text-secondary',passed:'text-positive',failed:'text-negative',closed:'text-text-muted'};
function PropJourneyList({journeys,disabled,onOpened,onChanged}){
 const [deposit,setDeposit]=useState(null),[amount,setAmount]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false);
 const run=async(fn)=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await fn();}catch(e){setError(e.message);}finally{lock.current=false;setBusy(false);}};
 if(!journeys.length)return null;
 return <section className="space-y-2" aria-label="Prop journeys">
  <div className="flex items-center gap-1"><h2 className="text-sm font-semibold text-text-primary">Prop journeys</h2><InfoTooltip text="Each Combine is a virtual account below, named after its journey. Open it there to trade."/></div>
  {error&&<p role="alert" className="text-sm text-negative">{error}</p>}
  <div className="grid gap-2 lg:grid-cols-2">{journeys.map(j=><div key={j.id} className="rounded-xl border border-border bg-bg-surface p-3 space-y-2">
   <div className="flex items-start justify-between gap-2"><div className="min-w-0 flex-1"><div className="font-semibold truncate">{j.name}</div><div className="text-xs text-text-secondary">{j.rules.firm} · {j.size.label} · {j.rules.product}</div></div>
    <div className="shrink-0 text-right text-xs"><div className="tabular-nums text-text-primary">Budget {money(j.budgetLeft)}</div><div className={'tabular-nums '+(j.net<0?'text-negative':'text-positive')}>Net {money(j.net)}</div></div></div>
   <ul className="text-xs space-y-0.5">{j.accounts.map(a=><li key={a.accountId} className="flex justify-between gap-2"><span>{a.stage==='combine'?'Combine':'XFA'} {a.attempt}</span><span className={statusTone[a.status]}>{STATUS[a.status]}</span></li>)}</ul>
   <div className="flex flex-wrap items-center gap-2">
    {j.canReset&&<button type="button" className={primary} disabled={disabled||busy} onClick={()=>run(async()=>{const r=await post('/api/prop/journeys/'+encodeURIComponent(j.id)+'/reset');onChanged();onOpened(r.session);})}>Reset · {money(j.fees.reset)}</button>}
    {j.over&&<span className="text-xs text-negative">The budget cannot pay for a reset.</span>}
    <button type="button" className={secondary} disabled={disabled||busy} onClick={()=>{setAmount('');setDeposit(j);}}>Add money</button>
    <span className="text-xs text-text-muted ml-auto">Fees {money(j.feesPaid)} · Payouts {money(j.payoutsReceived)}</span>
   </div>
  </div>)}</div>
  {deposit&&<AppModal title={'Add money to '+deposit.name} busy={busy} onCancel={()=>{if(!lock.current)setDeposit(null);}}><form className="space-y-3" onSubmit={e=>{e.preventDefault();void run(async()=>{await post('/api/prop/journeys/'+encodeURIComponent(deposit.id)+'/deposit',{amount:Number(amount)});setDeposit(null);onChanged();});}}>
   <p className="text-xs text-text-secondary">Shown in the journey's money as added budget, separate from fees and payouts.</p>
   <label className="block text-sm text-text-secondary">Amount ($)<input autoFocus type="number" min="0.01" step=".01" required className={input+' mt-1'} value={amount} onChange={e=>setAmount(e.target.value)}/></label>
   <div className="flex justify-end gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>setDeposit(null)}>Cancel</button><button className={primary} disabled={busy||!(Number(amount)>0)}>Add</button></div>
  </form></AppModal>}
 </section>;
}
module.exports={PropJourneyDialog,PropJourneyList};
