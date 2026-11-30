const React=require('react');
const money=value=>new Intl.NumberFormat(undefined,{style:'currency',currency:'USD'}).format(value);
function PracticeAccountSummary({accounts,mixed,onOpen}){
  return <section className="rounded-xl border border-border bg-bg-surface p-4 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold text-text-primary">Virtual practice accounts</h2>
      <button type="button" className="rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary hover:border-accent" onClick={onOpen}>Open Virtual Trading</button>
    </div>
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {accounts.map(account=><div key={account.key} className="rounded-lg border border-border bg-bg-page p-3 space-y-3">
        <div><h3 className="font-semibold text-sm text-text-primary break-words">{account.name}</h3>
          <p className="text-xs text-text-secondary">{account.periodName}{account.accountStatus==='depleted'?' · Capital exhausted':account.canContinue?' · Ready for next month':''}</p>
        </div>
        <div className="flex items-center gap-2 text-xs text-text-secondary"><div role="progressbar" aria-label="Current month progress" aria-valuenow={account.progress} aria-valuemin={0} aria-valuemax={100} className="h-1.5 rounded-full bg-bg-input flex-1"><div className="h-full rounded-full bg-accent" style={{width:account.progress+'%'}}/></div>{account.progress}%</div>
        <dl className="grid grid-cols-2 gap-3 text-sm tabular-nums">
          <div><dt className="text-xs text-text-secondary">Starting balance</dt><dd>{money(account.startingBalance)}</dd></div>
          <div><dt className="text-xs text-text-secondary">Saved balance</dt><dd>{money(account.balance)}</dd></div>
          <div><dt className="text-xs text-text-secondary">Realized P/L</dt><dd className={account.realizedPnl<0?'text-negative':'text-positive'}>{money(account.realizedPnl)}</dd></div>
          <div><dt className="text-xs text-text-secondary">Completed trades</dt><dd>{account.tradeCount}</dd></div>
          <div><dt className="text-xs text-text-secondary">Win rate</dt><dd>{account.tradeCount?account.winRate.toFixed(1)+'%':'—'}</dd></div>
        </dl>
      </div>)}
    </div>
    <p className="text-xs text-text-secondary">Saved account totals include realized partial exits, not unrealized P/L. {mixed?'The charts below show traditional backtests only. ':''}Practice account charts require a virtual calendar; they are not yet available here.</p>
  </section>;
}
module.exports=PracticeAccountSummary;
