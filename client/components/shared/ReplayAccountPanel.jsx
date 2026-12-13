const React=require('react');
const formatMoney=value=>(value<0?'-$':'$')+Math.abs(value).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
// One account selector and summary for both persisted execution workspaces.
function ReplayAccountPanel({session,sessions=[],disabled,onSwitchSession,startingBalance,balance,equity,realized,unrealized,providerAccounts,providerGroup,providerGroups,selectedAccount,onSelectAccount,currencyCode='USD',realizedLabel='Realized P/L',compact=false}){
 return (<div className="min-w-0 overflow-x-auto">
          <div data-replay-account-group="true" className={(compact?"rr-mobile-account ":"flex w-max mx-auto items-center gap-4 whitespace-nowrap ")+"text-xs bg-bg-input border border-border rounded-lg px-3 py-1.5"}>
            {providerAccounts!==undefined?<select aria-label="Provider account" disabled={disabled} value={selectedAccount??''} onChange={e=>void onSelectAccount?.(e.target.value)} className="shrink-0 bg-bg-input rounded px-2 py-1 text-sm font-semibold disabled:opacity-40"><option value="">Select account</option>{(providerGroups??[{id:'provider',label:providerGroup||'TopstepX',accounts:providerAccounts}]).map(g=><optgroup key={g.id} label={g.label}>{g.accounts.map(a=><option key={a.selectionKey??a.id} value={a.selectionKey??String(a.id)}>{a.displayName??a.name}</option>)}</optgroup>)}</select>:<select aria-label="Switch replay session" disabled={disabled} value={session.id} onChange={e=>void onSwitchSession?.(e.target.value)} title={session.accountName+' · '+session.name} className="shrink-0 bg-bg-input rounded px-2 py-1 text-sm font-semibold disabled:opacity-40">
              <option value={session.id}>{session.accountName} · {session.name}</option>{sessions.filter(s=>s.id!==session.id).map(s=><option key={s.id} value={s.id}>{s.accountName} · {s.name}</option>)}
            </select>}
            <div aria-hidden="true" className="self-stretch w-px bg-border"/>
            {[['Starting',startingBalance],['Balance',balance],['Equity',equity],[realizedLabel,realized],['Unrealized P/L',unrealized]].filter(([label])=>!compact||['Balance',realizedLabel,'Unrealized P/L'].includes(label)).map(([label,value])=><div key={label}><span className="text-text-secondary mr-2">{label}</span><strong className={label.includes('P/L')?(value==null?'text-text-secondary':value<0?'text-negative':'text-positive'):'text-text-primary'}>{Number.isFinite(value)?(currencyCode==='USD'?formatMoney(value):value.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})+' '+currencyCode):'—'}</strong></div>)}
          </div>
        </div>);
}
module.exports=ReplayAccountPanel;
