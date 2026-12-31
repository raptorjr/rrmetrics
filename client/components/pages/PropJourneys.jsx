const React=require('react');
const {useState,useEffect,useRef}=React;
const {AppModal,useConfirm}=require('../shared/AppModal');
const InfoTooltip=require('../shared/InfoTooltip');
const ActionMenu=require('../shared/ActionMenu');
const {authFetch}=require('../../helper');
const {journeySummary}=require('../../utils/propJourneySummary');
const {toDraft}=require('../../utils/propRuleSetDraft');
const {PropRuleSetEditor}=require('./PropRuleSetEditor');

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
 // Own rules: copy any rule set, edit or delete own ones, then pick it.
 const [editing,setEditing]=useState(null),[editBusy,setEditBusy]=useState(false),[editError,setEditError]=useState('');
 const reloadRules=async select=>{const d=await request('/api/prop/rule-sets');setRuleSets(d.ruleSets);const pick=select?d.ruleSets.find(r=>r.id===select):d.ruleSets[0];if(pick)setRuleKey(pick.id+':'+pick.version);};
 const saveRules=async({name:ruleName,rules})=>{
  if(lock.current)return;lock.current=true;setEditBusy(true);setEditError('');
  try{
   const own=editing.id;
   const r=own?await request('/api/prop/rule-sets/'+encodeURIComponent(own),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:ruleName,version:editing.version,rules})})
    :await post('/api/prop/rule-sets',{name:ruleName,rules});
   await reloadRules(r.ruleSet.id);setEditing(null);
  }catch(e){setEditError(e.message);}finally{lock.current=false;setEditBusy(false);}
 };
 const askConfirm=useConfirm();
 const deleteRules=async()=>{
  if(lock.current)return;
  if(!(await askConfirm({title:'Delete these rules?',message:'Remove '+editing.draft.name+' from your rules. Journeys already started keep their own copy.',danger:true,confirmLabel:'Delete rules'})))return;
  lock.current=true;setEditBusy(true);setEditError('');
  try{await request('/api/prop/rule-sets/'+encodeURIComponent(editing.id),{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:editing.version})});await reloadRules(null);setEditing(null);}
  catch(e){setEditError(e.message);}finally{lock.current=false;setEditBusy(false);}
 };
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
 if(editing)return <AppModal title={editing.id?'Edit rules':'Your own rules'} wide busy={editBusy} onCancel={()=>{if(!lock.current)setEditing(null);}}>
  <PropRuleSetEditor initial={editing.draft} editingOwn={!!editing.id} busy={editBusy} error={editError} onSave={saveRules} onDelete={deleteRules} onBack={()=>{setEditError('');setEditing(null);}}/>
 </AppModal>;
 return <AppModal title="New prop journey" busy={busy} onCancel={onCancel}><form onSubmit={submit} className="space-y-4">
  {loadError&&<p role="alert" className="text-sm text-negative">{loadError}</p>}
  {!ruleSets&&!loadError&&<p role="status" className="text-sm text-text-secondary">Loading rule sets…</p>}
  {ruleSet&&<>
   <div className="space-y-2"><div className="flex items-center gap-1"><h4 className="text-sm font-semibold">{ruleSet.rules.firm} Trading Combine</h4><InfoTooltip text={'Rules and prices as they were when RR added them'+(ruleSet.rules.checkedOn?' ('+ruleSet.rules.checkedOn+')':'')+'. They may have changed since; you can change the fees below or create your own rules. A journey keeps the rules it started with.'}/></div>
    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Payment path">{ruleSets.map(r=>{const key=r.id+':'+r.version,on=key===ruleKey,free=r.rules.sizes.every(z=>z.fees.activation===0);return <button key={key} type="button" role="radio" aria-checked={on} disabled={busy} onClick={()=>setRuleKey(key)} className={'rounded-lg border px-3 py-2 text-left disabled:opacity-40 '+(on?'border-accent bg-bg-input':'border-border')}><div className="text-sm font-semibold">{r.builtIn?r.name.replace(/^Topstep /,''):r.name}</div><div className="text-[11px] text-text-secondary">{r.builtIn?(free?'Higher monthly price · free XFA activation':'Lower monthly price · '+money(r.rules.sizes[0].fees.activation??0)+' XFA activation'):'Your own rules'}</div></button>;})}</div>
    <div className="flex flex-wrap gap-2">{ruleSet&&<button type="button" className={secondary+' !px-3 !py-1.5 text-xs'} disabled={busy} onClick={()=>{setEditError('');setEditing({draft:toDraft(ruleSet.rules,ruleSet.builtIn?'My '+ruleSet.name:ruleSet.name+' copy')});}}>Copy and change…</button>}
     {ruleSet&&!ruleSet.builtIn&&<button type="button" className={secondary+' !px-3 !py-1.5 text-xs'} disabled={busy} onClick={()=>{setEditError('');setEditing({id:ruleSet.id,version:ruleSet.version,draft:toDraft(ruleSet.rules,ruleSet.name)});}}>Edit rules…</button>}</div></div>
   <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Account size">{ruleSet.rules.sizes.map(z=>{const on=z.key===sizeKey;return <button key={z.key} type="button" role="radio" aria-checked={on} aria-label={z.label} disabled={busy} onClick={()=>setSizeKey(z.key)} className={'rounded-lg border px-2 py-2 text-center disabled:opacity-40 '+(on?'border-accent bg-bg-input':'border-border')}><div className="text-sm font-semibold">${z.label}</div><div className="text-xs text-text-secondary tabular-nums">{z.fees.price==null?'Enter price':money(z.fees.price)+(ruleSet.rules.priceModel==='monthly'?' /month':'')}</div></button>;})}</div>
   {size&&<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs" aria-label="Combine rules">{[
    ['Profit Target',money(size.profitTarget)],
    ...(ruleSet.rules.consistencyPercent!=null?[['Consistency Target',ruleSet.rules.consistencyPercent+'%']]:[]),
    ['Max Loss Limit',money(size.maxLossLimit)+(ruleSet.rules.mllType==='trailing_eod'?' · trails end of day':' · static')],
    ['Max contracts',size.maxMinis+' mini / '+size.maxMinis*ruleSet.rules.microsPerMini+' micro'],
    ...(size.dailyLossLimit!=null?[['Daily Loss Limit',money(size.dailyLossLimit)+' · optional']]:[]),
    ['Minimum days',String(ruleSet.rules.minTradingDays)],
   ].map(([k,v])=><React.Fragment key={k}><dt className="text-text-secondary">{k}</dt><dd className="text-right tabular-nums">{v}</dd></React.Fragment>)}</dl>}
   <label className="block text-sm text-text-secondary">Journey name<input required maxLength={120} className={input+' mt-1'} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label>
   <section className="space-y-2 border border-border rounded-lg p-3"><div className="flex items-center gap-1"><h4 className="text-sm font-semibold">Money</h4><InfoTooltip text="The budget is your own virtual money for this journey. Fees are paid from it and payouts go into it. When it cannot pay for another reset, the journey ends. Prices are prefilled where the firm shows them; enter the rest."/></div>
    <label className="block text-xs text-text-secondary">Budget ($)<input type="number" min="1" step=".01" required className={input+' mt-1'} value={budget} disabled={busy} onChange={e=>setBudget(e.target.value)}/></label>
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">{fee('price',ruleSet.rules.priceModel==='monthly'?'Monthly price ($)':'Price ($)')}{resets&&fee('reset','Reset ($)')}{fee('activation','XFA activation ($)')}</div>
    {!feesValid&&<p className="text-xs text-warning">Enter every fee.</p>}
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
// Journey actions (reset, start XFA, new Combine, add money) with their
// dialogs, shared by the journey rows of the Virtual Trading list.
function usePropJourneyActions({disabled,onOpened,onChanged}){
 const [xfaFor,setXfaFor]=useState(null),[payoutPath,setPayoutPath]=useState('standard');
 const [summary,setSummary]=useState(null);
 const [deposit,setDeposit]=useState(null),[amount,setAmount]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false);
 const askConfirm=useConfirm();
 const run=async(fn)=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await fn();}catch(e){setError(e.message);}finally{lock.current=false;setBusy(false);}};
 const small=' !px-3 !py-1.5 text-xs';
 const limitHint=j=>j.xfaLimitReached?'Most XFAs at once ('+j.maxXfas+') reached. Close an XFA to start another.':undefined;
 // Per-account actions on a journey's child row: close an active XFA by
 // hand (for example to free a place), or reactivate a lost one (Back2Funded).
 const accountActions=(j,a)=>{
  if(!j||a.stage!=='xfa'||a.status==='active')return null;
  if(!a.back2Funded)return null;
  const b=a.back2Funded,full=j.maxXfas!=null&&j.activeXfas>=j.maxXfas;
  return <button type="button" className={primary+small} title={full?'Most XFAs at once ('+j.maxXfas+') reached. Close an XFA first.':b.ready?undefined:'The budget does not cover Back2Funded.'} disabled={disabled||busy||!b.ready} onClick={()=>void run(async()=>{
   if(!(await askConfirm({title:'Back2Funded for '+accountLabel(a)+'?',message:'A new XFA of the same size and payout path starts at the next trading day, with a $0 balance and no winning days.'+(b.left>1?' '+(b.left-1)+' more after this one.':' This is the last one for this XFA.'),confirmLabel:b.fee>0?'Reactivate · '+money(b.fee):'Reactivate'})))return;
   const r=await post('/api/prop/journeys/'+encodeURIComponent(j.id)+'/back2funded',{accountId:a.accountId});onChanged();onOpened(r.session);})}>Back2Funded{b.fee>0?' · '+money(b.fee):''}</button>;
 };
 const actions=j=><div className="flex flex-wrap items-center justify-end gap-2">
  {j.canReset&&<button type="button" className={primary+small} disabled={disabled||busy} onClick={()=>run(async()=>{const r=await post('/api/prop/journeys/'+encodeURIComponent(j.id)+'/reset');onChanged();onOpened(r.session);})}>Reset · {money(j.fees.reset)}</button>}
  {j.xfaPending&&<button type="button" className={primary+small} title={limitHint(j)} disabled={disabled||busy||!j.canStartXfa} onClick={()=>{setPayoutPath('standard');setXfaFor(j);}}>Start XFA{j.fees.activation>0?' · '+money(j.fees.activation):''}</button>}
  {j.newCombineReady===false&&j.xfaLimitReached&&!j.xfaPending&&<span className="text-xs text-text-secondary">{limitHint(j)}</span>}
  {j.canNewCombine&&<button type="button" className={primary+small} disabled={disabled||busy} onClick={()=>run(async()=>{const r=await post('/api/prop/journeys/'+encodeURIComponent(j.id)+'/new-combine');onChanged();onOpened(r.session);})}>New Combine · {money(j.fees.price)}</button>}
  {menu(j)}
 </div>;
 const modals=<>
  {summary&&<PropJourneySummary journey={summary} onClose={()=>setSummary(null)}/>}
  {error&&<AppModal title="Prop journey" onCancel={()=>setError('')}><p role="alert" className="text-sm text-negative">{error}</p><div className="flex justify-end mt-3"><button type="button" className={secondary} onClick={()=>setError('')}>Close</button></div></AppModal>}
  {xfaFor&&<AppModal title="Start the Express Funded Account" busy={busy} onCancel={()=>{if(!lock.current)setXfaFor(null);}}><form className="space-y-3" onSubmit={e=>{e.preventDefault();void run(async()=>{const r=await post('/api/prop/journeys/'+encodeURIComponent(xfaFor.id)+'/xfa',{payoutPath});setXfaFor(null);onChanged();onOpened(r.session);});}}>
   <p className="text-sm text-text-secondary">The XFA starts at a $0 balance with a {money(xfaFor.size.maxLossLimit)} Maximum Loss Limit and the Scaling Plan. Choose how you want to earn payouts; it is fixed for this XFA.</p>
   <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Payout path">{[['standard','Standard',xfaFor.rules.xfa.standard.winningDays+' winning days of $'+xfaFor.rules.xfa.standard.minDayProfit+'+'],['consistency','Consistency',xfaFor.rules.xfa.consistency.tradingDays+' trading days, best day max '+xfaFor.rules.xfa.consistency.bestDayPercent+'%']].map(([key,label,hint])=>{const on=payoutPath===key,cap=xfaFor.size.xfa.payoutCaps[key+(xfaFor.options.dailyLossLimit?'WithDll':'')];return <button key={key} type="button" role="radio" aria-checked={on} disabled={busy} onClick={()=>setPayoutPath(key)} className={'rounded-lg border px-3 py-2 text-left disabled:opacity-40 '+(on?'border-accent bg-bg-input':'border-border')}><div className="text-sm font-semibold">{label}</div><div className="text-[11px] text-text-secondary">{hint}</div><div className="text-[11px] text-text-secondary">Up to {money(cap)} per payout</div></button>;})}</div>
   <div className="flex justify-end gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>setXfaFor(null)}>Cancel</button><button className={primary} disabled={busy}>{xfaFor.fees.activation>0?'Activate · '+money(xfaFor.fees.activation):'Start XFA'}</button></div>
  </form></AppModal>}
  {deposit&&<AppModal title={'Add money to '+deposit.name} busy={busy} onCancel={()=>{if(!lock.current)setDeposit(null);}}><form className="space-y-3" onSubmit={e=>{e.preventDefault();void run(async()=>{await post('/api/prop/journeys/'+encodeURIComponent(deposit.id)+'/deposit',{amount:Number(amount)});setDeposit(null);onChanged();});}}>
   <p className="text-xs text-text-secondary">Shown in the journey's money as added budget, separate from fees and payouts.</p>
   <label className="block text-sm text-text-secondary">Amount ($)<input autoFocus type="number" min="0.01" step=".01" required className={input+' mt-1'} value={amount} onChange={e=>setAmount(e.target.value)}/></label>
   <div className="flex justify-end gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>setDeposit(null)}>Cancel</button><button className={primary} disabled={busy||!(Number(amount)>0)}>Add</button></div>
  </form></AppModal>}
 </>;

 // Menu items for a Combine or XFA row.
 const accountMenu=(j,a)=>[{label:'Close XFA',icon:'close',hidden:!j||a.stage!=='xfa'||a.status!=='active',onSelect:()=>void run(async()=>{
  if(!(await askConfirm({title:'Close '+accountLabel(a)+'?',message:'The XFA becomes read-only. Its trades and payouts stay in the journey.',danger:true,confirmLabel:'Close XFA'})))return;
  await post('/api/prop/journeys/'+encodeURIComponent(j.id)+'/close-xfa',{accountId:a.accountId});onChanged();})}];
 const deleteJourney=j=>void run(async()=>{
  const combines=j.accounts.filter(a=>a.stage==='combine').length,xfas=j.accounts.length-combines;
  const parts=[combines&&combines+' '+(combines===1?'Combine':'Combines'),xfas&&xfas+' '+(xfas===1?'XFA':'XFAs')].filter(Boolean).join(' and ');
  if(!(await askConfirm({title:'Delete '+j.name+'?',message:'This deletes the whole journey'+(parts?': '+parts+' with their trades and drawings,':'')+' and its budget, fees and payouts. It cannot be undone.',danger:true,confirmLabel:'Delete journey'})))return;
  await request('/api/prop/journeys/'+encodeURIComponent(j.id),{method:'DELETE'});onChanged();});
 const menu=j=><ActionMenu label={'Actions for '+j.name} title="Journey actions" disabled={disabled||busy} items={[
  {label:'Summary',icon:'summary',onSelect:()=>setSummary(j)},
  {label:'Add money',icon:'money',onSelect:()=>{setAmount('');setDeposit(j);}},
  {label:'Delete journey',icon:'delete',tone:'danger',onSelect:()=>deleteJourney(j)},
 ]}/>;
 return {actions,modals,accountActions,accountMenu};
}

// Journey summary: what the prop path cost and paid, and how the Combines
// and XFAs went, in trading days rather than calendar months.
function PropJourneySummary({journey:j,onClose}){
 const s=journeySummary(j);
 const Stat=({label,value,hint})=><div className="rounded-lg border border-border p-2"><div className="text-[11px] text-text-secondary">{label}</div><div className="text-sm font-semibold tabular-nums">{value}</div>{hint&&<div className="text-[11px] text-text-muted">{hint}</div>}</div>;
 const days=n=>n==null?'—':n+(n===1?' day':' days');
 let balance=j.budget;
 const rows=j.ledger.map(l=>{balance+=l.amount;return {...l,balance};});
 return <AppModal title={j.name+' · summary'} onCancel={onClose}><div className="space-y-4 text-sm">
  <section className="space-y-2" aria-label="Money"><h4 className="font-semibold">Money</h4>
   <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
    <Stat label="Net" value={money(j.net)} hint={'payouts minus fees'}/><Stat label="Budget left" value={money(j.budgetLeft)} hint={'of '+money(j.budget)+(s.deposits?' + '+money(s.deposits)+' added':'')}/>
    <Stat label="Fees" value={money(j.feesPaid)} hint={[s.fees.subscription&&'subscriptions '+money(s.fees.subscription),s.fees.reset&&'resets '+money(s.fees.reset),s.fees.activation&&'activations '+money(s.fees.activation),s.fees.reactivation&&'Back2Funded '+money(s.fees.reactivation)].filter(Boolean).join(' · ')||null}/>
    <Stat label="Payouts received" value={money(j.payoutsReceived)} hint={s.payouts?s.payouts+(s.payouts===1?' payout':' payouts')+' of '+money(s.paidOut):null}/>
   </div></section>
  <section className="space-y-2" aria-label="Combines"><h4 className="font-semibold">Combines</h4>
   <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
    <Stat label="Attempts" value={s.combines} hint={s.passed+' passed · '+s.failed+' failed'}/><Stat label="Pass rate" value={s.passRate==null?'—':s.passRate+'%'}/>
    <Stat label="Days to pass" value={days(s.daysToPass)} hint="average trading days"/><Stat label="Days to fail" value={days(s.daysToFail)} hint={s.failed?'Maximum Loss Limit':null}/>
   </div></section>
  {s.xfas>0&&<section className="space-y-2" aria-label="Express Funded Accounts"><h4 className="font-semibold">Express Funded Accounts</h4>
   <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
    <Stat label="XFAs" value={s.xfas} hint={s.xfaClosed+' closed'+(s.back2Funded?' · '+s.back2Funded+' Back2Funded':'')}/><Stat label="Lasted" value={days(s.xfaDays)} hint="average trading days"/>
    <Stat label="Payouts" value={s.payouts} hint={money(s.paidOut)+' gross'}/><Stat label="You received" value={money(j.payoutsReceived)}/>
   </div></section>}
  <section className="space-y-2" aria-label="Ledger"><h4 className="font-semibold">Ledger</h4>
   <div className="max-h-56 overflow-auto"><table className="w-full text-xs"><thead className="text-text-muted"><tr><th className="text-left p-1">Entry</th><th className="text-right p-1">Amount</th><th className="text-right p-1">Budget</th></tr></thead>
    <tbody><tr className="border-t border-border"><td className="p-1">Starting budget</td><td/><td className="p-1 text-right tabular-nums">{money(j.budget)}</td></tr>
     {rows.map(l=><tr key={l.id} className="border-t border-border"><td className="p-1">{l.note||l.kind}</td><td className={'p-1 text-right tabular-nums '+(l.amount<0?'text-negative':'text-positive')}>{money(l.amount)}</td><td className="p-1 text-right tabular-nums">{money(l.balance)}</td></tr>)}</tbody></table></div>
  </section>
  <p className="text-xs text-text-secondary">The journey's trades are in Dashboard and Analytics as the virtual account "{j.name} · journey".</p>
  <div className="flex justify-end"><button type="button" className={secondary} onClick={onClose}>Close</button></div>
 </div></AppModal>;
}

// What a journey or one of its accounts is doing now, in a few words.
function journeyProgress(j){
 const last=j.accounts.at(-1);
 if(!last)return 'No account';
 const label=shortLabel;
 const combine=j.accounts.filter(a=>a.stage==='combine').at(-1);
 const activeXfas=j.accounts.filter(a=>a.stage==='xfa'&&a.status==='active');
 const parts=[];
 if(combine?.status==='active')parts.push(label(combine)+' · day '+(combine.tradingDays??0));
 else if(j.xfaPending)parts.push(label(combine)+' passed · start the XFA');
 if(activeXfas.length===1)parts.push(label(activeXfas[0])+' · day '+(activeXfas[0].tradingDays??0));
 else if(activeXfas.length>1)parts.push(activeXfas.length+' XFAs active');
 if(parts.length)return parts.join(' · ');
 const ended=label(last)+(last.status==='closed'?' closed':last.stage==='xfa'?' closed':' failed');
 return j.over?ended+' · budget used up':ended;
}
function accountSummary(a){
 const days=(a.tradingDays??0)+' trading '+((a.tradingDays??0)===1?'day':'days');
 if(a.stage==='combine')return a.status==='passed'?'Passed in '+days:a.status==='failed'?'Failed after '+days+' · Maximum Loss Limit':'Active · '+days;
 const paid=a.payouts?' · '+a.payouts+(a.payouts===1?' payout':' payouts')+' '+money(a.paidOut):'';
 return (a.status==='failed'?'Closed after '+days+' · Maximum Loss Limit':a.status==='closed'?'Closed after '+days:'Active · '+days)+paid;
}
const shortLabel=a=>a.stage==='combine'?'Combine '+a.attempt:a.reactivation?'XFA '+a.rootAttempt+' · Back2Funded '+a.reactivation:'XFA '+(a.rootAttempt??a.attempt);
const accountLabel=a=>shortLabel(a)+(a.stage==='xfa'?' · '+(a.payoutPath==='consistency'?'Consistency':'Standard'):'');
// The journey's own row in the account table; its accounts follow as child rows.
function PropJourneyRow({journey:j,expanded,onToggle,actions}){
 const trades=j.accounts.reduce((n,a)=>n+(a.tradeCount??0),0),wins=j.accounts.reduce((n,a)=>n+(a.winningTradeCount??0),0),decisive=j.accounts.reduce((n,a)=>n+(a.decisiveTradeCount??0),0);
 const days=j.accounts.reduce((n,a)=>n+(a.tradingDays??0),0);
 return <tr className="border-t border-border bg-bg-input/60 text-text-primary" data-prop-journey={j.id}>
  <td className="p-3 w-12"><button type="button" aria-expanded={expanded} aria-label={(expanded?'Collapse ':'Expand ')+j.name} onClick={onToggle} className="inline-flex items-center justify-center w-9 h-9 rounded-lg hover:bg-bg-input text-text-secondary"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={expanded?'m6 9 6 6 6-6':'m9 18 6-6-6-6'}/></svg></button></td>
  <td className="p-3"><strong>{j.name}</strong><p className="text-xs text-text-secondary">Prop journey · {j.rules.firm} {j.rules.product.replace(/^Trading Combine, /,'')} · {j.size.label}</p></td>
  <td className="p-3 text-xs text-text-secondary">{days} trading {days===1?'day':'days'}</td>
  <td className="p-3 font-medium" title="Budget">{money(j.budget)}</td>
  <td className="p-3 font-medium" title="Budget left">{money(j.budgetLeft)}</td>
  <td className={'p-3 font-medium '+(j.net<0?'text-negative':'text-positive')} title={'Fees '+money(j.feesPaid)+' · payouts '+money(j.payoutsReceived)}>{money(j.net)}</td>
  <td className="p-3">{trades}</td>
  <td className="p-3">{decisive?(100*wins/decisive).toFixed(1):'0.0'}%</td>
  <td className={'p-3 text-xs '+(j.over?'text-negative':'text-text-secondary')}>{journeyProgress(j)}</td>
  <td className="p-3 text-right">{actions(j)}</td>
 </tr>;
}
module.exports={PropJourneySummary,PropJourneyDialog,PropJourneyRow,usePropJourneyActions,journeyProgress,accountSummary,accountLabel};
