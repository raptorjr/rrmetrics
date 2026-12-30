const React=require('react');
const {useState}=React;
const InfoTooltip=require('../shared/InfoTooltip');
const {fromDraft,blankSize}=require('../../utils/propRuleSetDraft');

// Editor for the trader's own prop firm rules, shown inside the journey
// dialog. Saving creates a new version; journeys keep the version they used.
const input='w-full bg-bg-input border border-border rounded-lg px-2 py-1.5 text-sm text-text-primary';
const primary='bg-accent text-accent-text px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40';
const secondary='bg-bg-input border border-border text-text-primary px-3 py-2 rounded-lg text-sm disabled:opacity-40';
// The ? sits outside the label, so the label still names its field.
function Field({label,hint,children}){
 const id=React.useId();
 return <div className="block text-xs text-text-secondary"><div className="flex items-center gap-1"><label htmlFor={id}>{label}</label>{hint&&<InfoTooltip text={hint}/>}</div><div className="mt-1">{React.cloneElement(children,{id})}</div></div>;
}
function PropRuleSetEditor({initial,editingOwn,busy,error,onSave,onDelete,onBack}){
 const [d,setD]=useState(initial),[errors,setErrors]=useState([]);
 const set=(key,value)=>setD(old=>({...old,[key]:value}));
 const setX=(key,value)=>setD(old=>({...old,xfa:{...old.xfa,[key]:value}}));
 const setSize=(i,key,value)=>setD(old=>({...old,sizes:old.sizes.map((s,j)=>j===i?{...s,[key]:value}:s)}));
 const text=(value,onChange,props={})=><input className={input} value={value} disabled={busy} onChange={e=>onChange(e.target.value)} {...props}/>;
 const number=(value,onChange,props={})=>text(value,onChange,{inputMode:'decimal',...props});
 const save=e=>{
  e.preventDefault();
  const out=fromDraft(d);
  if(out.errors){setErrors(out.errors);return;}
  setErrors([]);onSave(out);
 };
 return <form onSubmit={save} className="space-y-4" aria-label="Edit rules">
  <p className="text-xs text-text-secondary">{editingOwn?'Saving makes a new version. Journeys already started keep the rules they began with.':'A copy you can change. The built-in rules stay as they are.'}</p>
  <Field label="Rule set name">{text(d.name,v=>set('name',v),{maxLength:120})}</Field>
  <section className="space-y-2 border border-border rounded-lg p-3" aria-label="Combine rules"><h4 className="text-sm font-semibold">Combine</h4>
   <div className="grid grid-cols-2 gap-2">
    <Field label="Firm">{text(d.firm,v=>set('firm',v),{maxLength:80})}</Field>
    <Field label="Product">{text(d.product,v=>set('product',v),{maxLength:120})}</Field>
    <Field label="Maximum Loss Limit"><select className={input} value={d.mllType} disabled={busy} onChange={e=>set('mllType',e.target.value)}><option value="trailing_eod">Trails end-of-day balance</option><option value="static">Static</option></select></Field>
    <Field label="Consistency Target (%)" hint="Best day as a share of the Profit Target. Leave empty for no consistency rule.">{number(d.consistencyPercent,v=>set('consistencyPercent',v),{placeholder:'none'})}</Field>
    <Field label="Minimum trading days">{number(d.minTradingDays,v=>set('minTradingDays',v))}</Field>
    <Field label="Micros per mini">{number(d.microsPerMini,v=>set('microsPerMini',v))}</Field>
    <Field label="Last entry (Central)">{text(d.lastEntryTime,v=>set('lastEntryTime',v),{placeholder:'15:08'})}</Field>
    <Field label="Close (Central)">{text(d.closeTime,v=>set('closeTime',v),{placeholder:'15:10'})}</Field>
    <Field label="Price"><select className={input} value={d.priceModel} disabled={busy} onChange={e=>set('priceModel',e.target.value)}><option value="monthly">Monthly</option><option value="one_time">One-time</option></select></Field>
    <label className="flex items-center gap-2 text-xs text-text-secondary self-end pb-2"><input type="checkbox" checked={d.resetsAllowed} disabled={busy} onChange={e=>set('resetsAllowed',e.target.checked)}/>Resets allowed</label>
   </div>
  </section>
  <section className="space-y-2" aria-label="Account sizes"><h4 className="text-sm font-semibold">Account sizes</h4>
   {d.sizes.map((s,i)=><div key={i} className="border border-border rounded-lg p-3 space-y-2" aria-label={'Size '+(s.label||i+1)}>
    <div className="flex items-end gap-2"><div className="flex-1"><Field label="Size name">{text(s.label,v=>setSize(i,'label',v),{maxLength:40})}</Field></div>{d.sizes.length>1&&<button type="button" className={secondary+' !py-1.5'} disabled={busy} onClick={()=>setD(old=>({...old,sizes:old.sizes.filter((_,j)=>j!==i)}))}>Remove</button>}</div>
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
     <Field label="Starting balance ($)">{number(s.startingBalance,v=>setSize(i,'startingBalance',v))}</Field>
     <Field label="Profit Target ($)">{number(s.profitTarget,v=>setSize(i,'profitTarget',v))}</Field>
     <Field label="Maximum Loss Limit ($)">{number(s.maxLossLimit,v=>setSize(i,'maxLossLimit',v))}</Field>
     <Field label="Max contracts (minis)">{number(s.maxMinis,v=>setSize(i,'maxMinis',v))}</Field>
     <Field label="Daily Loss Limit ($)" hint="Optional; the trader chooses it when starting a journey. Leave empty if the firm has none.">{number(s.dailyLossLimit,v=>setSize(i,'dailyLossLimit',v),{placeholder:'none'})}</Field>
     <Field label={d.priceModel==='monthly'?'Monthly price ($)':'Price ($)'}>{number(s.price,v=>setSize(i,'price',v))}</Field>
     {d.resetsAllowed&&<Field label="Reset ($)">{number(s.reset,v=>setSize(i,'reset',v))}</Field>}
     <Field label="XFA activation ($)">{number(s.activation,v=>setSize(i,'activation',v))}</Field>
    </div>
    {d.hasXfa&&<div className="grid grid-cols-2 sm:grid-cols-3 gap-2 border-t border-border pt-2">
     <div className="col-span-2 sm:col-span-3"><Field label="XFA Scaling Plan" hint={'Balance from : contracts, for example "0:2, 1500:3, 2000:5". Starts at 0.'}>{text(s.scaling,v=>setSize(i,'scaling',v))}</Field></div>
     <Field label="Standard cap ($)">{number(s.standardCap,v=>setSize(i,'standardCap',v))}</Field>
     <Field label="… with Daily Loss Limit">{number(s.standardWithDll,v=>setSize(i,'standardWithDll',v))}</Field>
     <Field label="Consistency cap ($)">{number(s.consistencyCap,v=>setSize(i,'consistencyCap',v))}</Field>
     <Field label="… with Daily Loss Limit">{number(s.consistencyWithDll,v=>setSize(i,'consistencyWithDll',v))}</Field>
     <Field label="Back2Funded ($)" hint="Price to reactivate a lost XFA of this size. Leave empty for none.">{number(s.back2FundedFee,v=>setSize(i,'back2FundedFee',v))}</Field>
    </div>}
   </div>)}
   {d.sizes.length<12&&<button type="button" className={secondary} disabled={busy} onClick={()=>setD(old=>({...old,sizes:[...old.sizes,blankSize(old.sizes.length+1)]}))}>+ Add size</button>}
  </section>
  <section className="space-y-2 border border-border rounded-lg p-3" aria-label="Express Funded Account"><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={d.hasXfa} disabled={busy} onChange={e=>set('hasXfa',e.target.checked)}/>Express Funded Account after a pass</label>
   {d.hasXfa&&<div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
    <Field label="Minimum payout ($)">{number(d.xfa.payoutMinimum,v=>setX('payoutMinimum',v))}</Field>
    <Field label="You keep (%)">{number(d.xfa.profitSplit,v=>setX('profitSplit',v))}</Field>
    <Field label="Max share of balance (%)">{number(d.xfa.payoutPercent,v=>setX('payoutPercent',v))}</Field>
    <Field label="Standard: winning days">{number(d.xfa.winningDays,v=>setX('winningDays',v))}</Field>
    <Field label="Standard: day profit ($)">{number(d.xfa.minDayProfit,v=>setX('minDayProfit',v))}</Field>
    <Field label="Consistency: trading days">{number(d.xfa.consistencyDays,v=>setX('consistencyDays',v))}</Field>
    <Field label="Consistency: best day (%)">{number(d.xfa.bestDayPercent,v=>setX('bestDayPercent',v))}</Field>
    <Field label="Most XFAs at once" hint="Leave empty for no limit.">{number(d.xfa.maxActive,v=>setX('maxActive',v))}</Field>
    <Field label="Close after days without a trade" hint="Replay days counted across the XFA's months. Leave empty to never close.">{number(d.xfa.inactivityDays,v=>setX('inactivityDays',v))}</Field>
    <Field label="Back2Funded per XFA" hint="How many times a lost XFA can be reactivated, if it had no payout. Leave empty for none.">{number(d.xfa.back2FundedMax,v=>setX('back2FundedMax',v))}</Field>
    <Field label="Back2Funded discount with DLL ($)" hint="Taken off the Back2Funded price when the journey uses the Daily Loss Limit.">{number(d.xfa.back2FundedDllDiscount,v=>setX('back2FundedDllDiscount',v))}</Field>
   </div>}
  </section>
  {(errors.length>0||error)&&<div role="alert" className="text-sm text-negative space-y-0.5">{errors.map(e=><p key={e}>{e}</p>)}{error&&<p>{error}</p>}</div>}
  <div className="flex flex-wrap justify-end gap-2">
   {editingOwn&&<button type="button" className={secondary+' mr-auto text-negative'} disabled={busy} onClick={onDelete}>Delete rules</button>}
   <button type="button" className={secondary} disabled={busy} onClick={onBack}>Back</button>
   <button className={primary} disabled={busy}>{busy?'Saving…':'Save rules'}</button>
  </div>
 </form>;
}
module.exports={PropRuleSetEditor};
