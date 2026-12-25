const React=require('react');
const {useState}=React;
const {authFetch}=require('../../helper');
// Developer tool: reads the stored executions and says what does not add up.
function StoredTradeCheck({connectionId}){
 const [data,setData]=useState(null),[busy,setBusy]=useState(false);
 const run=async()=>{
  setBusy(true);
  try{const response=await authFetch('/api/projectx/reconstruction-diagnostics/'+encodeURIComponent(connectionId)),value=await response.json();if(!response.ok||value.error)throw Error(value.error||'The check failed');setData(value);}
  catch(error){setData({error:error.message||'The check failed'});}finally{setBusy(false);}
 };
 return <div className="space-y-2"><button type="button" className="text-sm underline disabled:opacity-40" disabled={busy} onClick={run}>{busy?'Checking stored trades…':'Check stored trades'}</button>
  {data&&<div className="rounded-lg border border-border bg-bg-surface/70 p-3 text-xs space-y-3">
  {data.error ? (
    <p className="text-negative">{data.error}</p>
  ) : (
    <>
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold text-text-primary">Read-only reconstruction diagnostics</div>
        <span className="text-[10px] text-text-muted">No broker API calls or database changes</span>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {[
          ['Raw execution legs', data.totalRawLegs],
          ['Accounts', data.uniqueAccounts],
          ['Account / contract pairs', data.uniqueContracts],
          ['Reconstructed positions', data.reconstructedPositions],
          ['Reconstruction warnings', data.warningCount],
          ['Affected instruments', data.unsafeInstrumentCount],
        ].map(([label, value]) => <div key={label} className="rounded-md bg-bg-page/70 p-2"><div className="text-text-muted">{label}</div><div className="text-text-primary font-semibold text-base tabular-nums">{value ?? '—'}</div></div>)}
      </div>
      <div>
        <div className="font-semibold text-text-primary mb-1">Accounts in stored history</div>
        <div className="space-y-1">{(data.accounts || []).map(account => <div key={account.accountId} className="flex justify-between gap-2 text-text-secondary"><span>{account.name} (ID {account.accountId})</span><span>{account.rawLegs} legs · {account.contracts} contracts</span></div>)}</div>
      </div>
      <div>
        <div className="font-semibold text-text-primary mb-1">Warnings by account, instrument and type</div>
        {data.warningGroups?.length ? (
          <div className="space-y-2">{data.warningGroups.map((group, index) => (
            <details key={index} className="rounded-md border border-border p-2">
              <summary className="cursor-pointer text-warning">{group.count} × {group.type} · Account {group.accountId} · {group.contractId}</summary>
              <div className="mt-2 space-y-2">{group.examples.map((example, i) => <div key={i} className="border-t border-border pt-2">
                <div className="text-text-primary">{example.warning}</div>
                {example.relatedLegs.map(leg => <div key={leg.id} className="text-[10px] text-text-muted">{leg.time} · Trade {leg.id} · Order {leg.orderId} · Fill {leg.fillId ?? '—'} · Side {leg.side} · Qty {leg.size} · Price {leg.price} · P&amp;L {leg.profitAndLoss ?? 'opening'} · {leg.voided ? 'Voided' : 'Active'}</div>)}
              </div>)}</div>
            </details>
          ))}</div>
        ) : <p className="text-positive">No reconstruction warnings found.</p>}
      </div>
    </>
  )}
</div>}
 </div>;
}
module.exports=StoredTradeCheck;
