const React=require('react');
const {useState,useEffect}=React;
const {formatDateTimeEST}=require('../../utils/dateUtils');
const {mirrorView,mirrorMarkets,mirrorMarketRows}=require('../../utils/liveMirrorView');
const {emptyAdvisory,liveAdvisoryRisk}=require('../../utils/liveMirrorAdvisory');
const {INSTRUMENT_SPECS}=require('../../utils/backtestingReplay');
const {TradingWorkspaceHeader,TradingWorkspaceBody,TradingWorkspaceHistory}=require('../shared/TradingWorkspaceLayout');
const ReplayAccountPanel=require('../shared/ReplayAccountPanel');
const TradingOrderPanel=require('../shared/TradingOrderPanel');
const OpenTradingPositions=require('../shared/OpenTradingPositions');
const ReplayRiskPanel=require('../shared/ReplayRiskPanel');
const ReplayStrategyPanel=require('../shared/ReplayStrategyPanel');
const format=(v,digits=8)=>Number.isFinite(v)?v.toLocaleString(undefined,{maximumFractionDigits:digits}):'—';
const money=(v,currency)=>Number.isFinite(v)?v.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})+' '+currency:'—';
const name=a=>a.displayName??a.name;
const th='text-left text-text-secondary font-medium whitespace-nowrap py-2 pr-3';
const td='py-2 pr-3 whitespace-nowrap';
const noop=()=>{};
function LiveMirrorWorkspace({snapshot,selected,setSelected,group,refresh,busy,stale=false,advisories,onAdvisory,left,right,status,locked,notice}){
 const [historyLimit,setHistoryLimit]=useState(25),[market,setMarket]=useState('');
 const view=selected?mirrorView(snapshot,selected):{rows:[],positions:[],orders:[],trades:[],complete:false};
 const {rows,trades}=view,account=rows[0]?.account,hasAccounts=!!account,all=false;
 const markets=mirrorMarkets(view);
 const focused=markets.find(m=>m.id===market)??markets[0]??null;
 // Exact delivery identity; never combine two contracts sharing a root.
 useEffect(()=>{setMarket('');setHistoryLimit(25);},[selected]);
 const {positions,orders}=mirrorMarketRows(view,focused?.id);
 const advisory=advisories?.[selected]??emptyAdvisory();
 const risk=liveAdvisoryRisk(advisory.profile,account,stale?null:rows[0]?.history,snapshot?.accountReceivedAt,Math.max(30000,(snapshot?.nextPollMs??10000)*(snapshot?.accounts?.length??1)*2+15000));
 const ready=!stale&&!!account&&!!rows[0]?.available;
 const spec=INSTRUMENT_SPECS[focused?.root]??INSTRUMENT_SPECS.MNQ;
 const position=positions.length===1?positions[0]:null;
 const accounts=(snapshot?.accounts??[]).filter(a=>a.monitored!==false);
 return <section data-live-workspace="true" className="flex flex-col overflow-hidden min-w-0 border border-border rounded-lg bg-bg-page text-text-primary" style={{height:'max(520px, calc(100dvh - 92px))'}}>
  <TradingWorkspaceHeader left={left} account={<ReplayAccountPanel providerAccounts={accounts} providerGroup={group} selectedAccount={selected} onSelectAccount={setSelected} disabled={locked||!accounts.length} balance={account?.balance} currencyCode={account?.currencyCode??'USD'}/>} right={right}/>
  {notice}
  <TradingWorkspaceBody chart={<>
   <div className="shrink-0 flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
    <select aria-label="Selected market" disabled={!markets.length} value={focused?.id??''} onChange={e=>setMarket(e.target.value)} className="bg-bg-input border border-border rounded px-2 py-1 text-sm">{!markets.length&&<option value="">Select market</option>}{markets.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select>
    <span className="text-xs text-text-secondary">{focused?.id??'No observed contracts'}</span>
    <span className="ml-auto text-sm font-mono">—</span>
   </div>
   <div className="relative flex flex-1 min-w-0 min-h-0 items-center justify-center p-6 text-center">
    <div className="space-y-2"><p className="text-sm font-semibold text-text-secondary">{locked?'Unlock Live':!account?'Select an account':'Market data unavailable'}</p><p className="text-xs text-text-secondary">{locked?'Unlock to read your Topstep accounts.':!account?'Choose a monitored account in the account bar.':'REST account monitoring only. No live chart or market subscription.'}</p></div>
   </div>
   <div className="shrink-0 border-t border-border px-3 py-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-text-secondary"><span role="status">{status}</span>{snapshot&&<span>{stale?'Last known':'Received'} {formatDateTimeEST(snapshot.accountReceivedAt)} · ~{Math.round(snapshot.nextPollMs/1000)} s + request time</span>}{!locked&&<button type="button" className="ml-auto underline disabled:opacity-40" disabled={busy} onClick={refresh}>Refresh</button>}</div>
  </>} sidebar={<>
   <TradingOrderPanel readOnly marketLabel={focused?.label} orderType="market" orderPrice="" spec={spec} quantity={1} quantityPresets={[1,2,3,5,10]} presetDraft={[]} editingPresets={false} currentPrice={0} historicalLoading compactPositions position={position} blocked={()=>true} closeDisabled changeOrderType={noop} setOrderPrice={noop} setError={noop} resetOrderPrice={noop} adjustQuantity={noop} setQuantity={noop} setPresetDraft={noop} setEditingPresets={noop} savePresets={noop} openPosition={noop} closeFromChart={noop} moveToBreakeven={noop}/>
   <OpenTradingPositions positions={positions} orders={orders} readOnly available={!!account&&!!rows[0]?.available&&!!focused} staleSnapshot={stale} compactMarkDetails liveMarks/>
   <ReplayRiskPanel key={'risk:'+selected} monitorOnly monitorReason={risk.reason} profile={advisory.profile} rows={risk.rows} ready={ready} canAssign={ready} onPause={noop} onAssign={profile=>onAdvisory(selected,{kind:'profile',profile})}/>
   <ReplayStrategyPanel key={'strategy:'+selected} monitorOnly selection={advisory.selection} canChange={ready} canEdit={ready} onPause={noop} onSelect={strategy=>onAdvisory(selected,{kind:'strategy',strategy})} onAnswer={(id,answer)=>onAdvisory(selected,{kind:'answer',id,answer})} onClear={()=>onAdvisory(selected,{kind:'clear'})}/>
   <div className="mt-auto shrink-0 bg-bg-surface border border-border rounded-lg p-3 space-y-2"><h3 className="text-sm font-semibold">Live statistics</h3><div className="grid grid-cols-2 gap-2">{[['Closed trades',null],['Win rate',null],['Realized P/L',risk.net==null?null:money(risk.net,account?.currencyCode??'USD')],['Profit factor',null],['Average win',null],['Average loss',null]].map(([label,value])=><div key={label}><div className="text-[10px] uppercase tracking-wider text-text-secondary">{label}</div><div className="text-lg font-semibold">{value??'—'}</div></div>)}</div><p className="text-[10px] text-text-secondary">Current trading-day reported P/L only; round-trip statistics unavailable.</p></div>
  </>}/>
  <TradingWorkspaceHistory title={'Trade history · '+trades.length+' execution legs'}><div className="p-3 space-y-2">
   <div className="flex flex-wrap gap-2 justify-between items-center"><h3 className="font-semibold text-sm">Recent execution legs · rolling 24 hours</h3><span className="text-xs text-text-secondary">Actual provider reports · not journal entries</span></div>
   <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">{rows.map(r=><span key={r.account.id}>{name(r.account)}: {r.history?.error?'Unavailable':r.history?.receivedAt?formatDateTimeEST(r.history.receivedAt)+(r.history.truncated?' · truncated':''):'Awaiting history'}</span>)}</div>
   <p className="text-xs text-text-secondary">One account's history is refreshed per snapshot cycle. Partial fills and corrections retain their provider IDs. Voided legs are shown for inspection but do not imply a valid execution. A blank gross P/L denotes an opening leg or unavailable value; these legs are not reconstructed trades.</p>
   {!trades.length?<p className="text-xs text-text-secondary">{hasAccounts&&rows.every(r=>r.history&&!r.history.error&&!r.history.truncated)?'No execution legs returned for these windows.':'No execution history available yet.'}</p>:<div className="overflow-auto"><table className="w-full text-xs"><thead><tr>{all&&<th className={th}>Account</th>}<th className={th}>Time</th><th className={th}>Contract</th><th className={th}>Side</th><th className={th}>Qty</th><th className={th}>Price</th><th className={th}>Gross P/L</th><th className={th}>Fees</th><th className={th}>Commission</th><th className={th}>Order / trade ID</th><th className={th}>Status</th></tr></thead><tbody>{trades.slice(0,historyLimit).map(t=><tr key={t.key} className={'border-t border-border '+(t.voided?'opacity-60':'')}>{all&&<td className={td}>{name(t.account)}</td>}<td className={td}>{formatDateTimeEST(t.creationTimestamp)}</td><td className={td}>{t.contractId}</td><td className={td}>{t.side===0?'Buy':'Sell'}</td><td className={td}>{t.size}</td><td className={td}>{format(t.price)}</td><td className={td}>{money(t.profitAndLoss,t.account.currencyCode??'USD')}</td><td className={td}>{money(t.fees,t.account.currencyCode??'USD')}</td><td className={td}>{money(t.commissions,t.account.currencyCode??'USD')}</td><td className={td} title={t.fillId!=null?'Fill ID '+t.fillId:undefined}>{t.orderId} / {t.id}</td><td className={td}>{t.voided?'Voided':'Reported'}</td></tr>)}</tbody></table></div>}
   {trades.length>historyLimit&&<button type="button" className="text-xs underline" onClick={()=>setHistoryLimit(n=>n+25)}>Show more ({Math.min(trades.length,historyLimit)} of {trades.length})</button>}
  </div></TradingWorkspaceHistory>
 </section>;
}
module.exports=LiveMirrorWorkspace;
