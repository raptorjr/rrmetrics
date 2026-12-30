const ReplayTradeReview=require('./ReplayTradeReview');
const {authFetch}=require('../../helper');
const ReplayStrategyEvidence=require('./ReplayStrategyEvidence');
const React=require('react');
const FoldArrow=require('./FoldArrow');
const {useState,useMemo,useEffect}=React;
const {formatDateEST,formatTimeEST,formatDateTimeEST,getDisplayTimeZone}=require('../../utils/dateUtils');
const {replayHistoryRows,replayFillSide,historyDateMarkers,historyDateLabel}=require('../../utils/replayTradeHistory');
const {practiceTimeLabel}=require('../../utils/replayPracticeMask');
const money=n=>(n<0?'-$':'$')+Math.abs(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
const {formatMarketPrice,tradePriceDecimals}=require('../../utils/marketPriceFormat');
const PAGE_SIZE=25;
const control='rounded border border-border px-2 py-1 text-text-primary disabled:opacity-40';
function ReplayTradeHistory({trades,session,onReview,reviewDisabled=false,reviewRefresh,reviewEnabled=true,onProviderReview,showMarket=false,providerMode=false,currencyCode='USD',providerPage=null,groupByTradingDate=false,instrument,compact=false}) {
  const price=(n,trade)=>formatMarketPrice(n,tradePriceDecimals(trade,session,instrument));
  const time=n=>providerMode?formatDateTimeEST(n*1000):practiceTimeLabel(n,session);
  const amount=n=>providerMode&&currencyCode!=='USD'?n.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})+' '+currencyCode:money(n);
  const rows=useMemo(()=>replayHistoryRows(trades),[trades]);
  const [page,setPage]=useState(0),[expanded,setExpanded]=useState(null);
  const [review,setReview]=useState(null),[reviews,setReviews]=useState(null),[reviewError,setReviewError]=useState(''),[onlyPending,setOnlyPending]=useState(false);
  useEffect(()=>{
   if(!reviewEnabled)return;
   let alive=true;setReviewError('');
   authFetch('/api/backtesting/replay-sessions/'+encodeURIComponent(session.id)+'/reviews').then(async res=>{const data=await res.json();if(!res.ok)throw Error(data.error||'Could not load reviews.');return data.reviews;}).then(data=>{if(alive)setReviews(data);}).catch(e=>{if(alive){setReviews(null);setReviewError(e.message);}});
   return()=>{alive=false;};
  },[session.id,review,reviewRefresh,trades.length,reviewEnabled]);
  const reviewById=new Map((reviews??[]).map(r=>[r.tradeId,r]));
  const filtered=onlyPending&&reviews?rows.filter(t=>!reviewById.get(t.id)?.completed):rows;
  const reviewed=reviews?rows.filter(t=>reviewById.get(t.id)?.completed).length:null;
  const total=providerPage?providerPage.total:filtered.length,pages=Math.max(1,Math.ceil(total/PAGE_SIZE)),current=providerPage?providerPage.page:Math.min(page,pages-1);
  const pageRows=providerPage?filtered:filtered.slice(current*PAGE_SIZE,(current+1)*PAGE_SIZE);
  const dateMarkers=groupByTradingDate&&providerMode?historyDateMarkers(pageRows):[];
  const hasReview=reviewEnabled||!!onProviderReview;
  const columnCount=(hasReview?1:0)+(showMarket?1:0)+(providerMode?11:10);
  const changePage=next=>{if(providerPage)providerPage.onPage(next);else setPage(next);setExpanded(null);};
  if(!rows.length)return <p className="py-3 text-sm text-text-secondary">{providerMode?'No completed trades in this history window.':'No completed simulated trades yet.'}</p>;
  return <div className="space-y-2">
    {reviewEnabled&&<div className="flex items-center justify-between flex-wrap gap-2 text-xs text-text-secondary"><span>{reviewed===null?'Review status unavailable':reviewed+' / '+rows.length+' reviewed'}</span><label className="flex items-center gap-1"><input type="checkbox" disabled={!reviews} checked={onlyPending} onChange={e=>{setOnlyPending(e.target.checked);setPage(0);setExpanded(null);}}/>Pending reviews only</label></div>}
    {reviewError&&<p role="alert" className="text-xs text-negative">{reviewError}</p>}
    {!compact&&<p className="text-xs text-text-secondary">Completed round trips · newest first · {getDisplayTimeZone()} · {providerMode?'Net P/L after reported fees and commissions.':'P/L before fees and slippage.'} Expand a trade to inspect every execution.</p>}
    {compact?<div className="space-y-2">{pageRows.map((trade,index)=><React.Fragment key={trade.id}>
      {dateMarkers[index]&&<p className="text-xs text-text-secondary pt-2">{historyDateLabel(dateMarkers[index])}</p>}
      <details className="border border-border rounded-lg bg-bg-input p-3"><summary className="cursor-pointer list-none flex justify-between items-start gap-3"><span className="min-w-0 flex items-start gap-1.5"><FoldArrow className="mt-[3px]"/><span className="min-w-0"><strong className="block text-sm">{trade.instrument||'—'} · {trade.direction.toUpperCase()} × {trade.quantity}</strong><span className="text-xs text-text-secondary">{time(trade.exitTime)}</span></span></span><strong className={'shrink-0 '+(trade.pnl>0?'text-positive':trade.pnl<0?'text-negative':'text-text-primary')}>{amount(trade.pnl)}</strong></summary>
      <div className="mt-3 space-y-2 text-xs"><p>Entry: {price(trade.entryPrice,trade)} · {time(trade.entryTime)}</p><p>Exit: {price(trade.exitPrice,trade)} · {time(trade.exitTime)}</p>{providerMode&&<p>Gross {amount(trade.grossPL)} · Fees {amount(trade.fees)} · Commission {amount(trade.commissions)}</p>}<p className="font-semibold">Executions · {trade.fills.length}</p>{trade.fills.map((fill,i)=><p key={i}>{time(fill.time)} · {replayFillSide(fill)} {fill.quantity} @ {price(fill.price,trade)}</p>)}</div></details>
    </React.Fragment>)}</div>:<div className="overflow-x-auto"><table className="w-full min-w-[870px] text-xs text-left tabular-nums">
      <thead><tr className="border-b border-border text-text-secondary">{['',...(showMarket?['Market']:[]),'Side','Entry time','Exit time','Avg entry','Avg exit','Total qty',...(providerMode?['Gross P/L','Fees','Commission','Net P/L']:['P/L','R','Exit reason']),...(hasReview?['Review']:[])].map((label,i)=><th key={i} scope="col" className="p-2">{label}</th>)}</tr></thead>
      <tbody>{pageRows.map((trade,index)=><React.Fragment key={trade.id}>
        {dateMarkers[index]&&<tr><td colSpan={columnCount} className="px-2 py-2"><div className="flex items-center gap-2"><span aria-hidden="true" className="flex-1 border-t border-border"/><span className="shrink-0 rounded-sm bg-text-secondary text-bg-page px-2 py-0.5 text-[11px] font-medium whitespace-nowrap" title="Trading date · 18:00 New York rollover">{historyDateLabel(dateMarkers[index])}</span><span aria-hidden="true" className="flex-1 border-t border-border"/></div></td></tr>}
        <tr className="border-b border-border text-text-primary">
          <td className="p-2"><button type="button" className={control} aria-expanded={expanded===trade.id} aria-label={(expanded===trade.id?'Hide':'Show')+' executions for '+trade.id} onClick={()=>setExpanded(old=>old===trade.id?null:trade.id)}>{expanded===trade.id?'▾':'▸'} {trade.fills.length}</button></td>
          {showMarket&&<td className="p-2" title={trade.marketKey}>{trade.instrument||'—'}</td>}
          <td className={'p-2 font-semibold '+(trade.direction==='long'?'text-positive':'text-negative')}>{trade.direction.toUpperCase()}</td>
          <td className="p-2 whitespace-nowrap">{time(trade.entryTime)}</td><td className="p-2 whitespace-nowrap">{time(trade.exitTime)}</td>
          <td className="p-2">{price(trade.entryPrice,trade)}</td><td className="p-2">{price(trade.exitPrice,trade)}</td><td className="p-2">{trade.quantity}</td>
          {providerMode&&<><td className="p-2">{amount(trade.grossPL)}</td><td className="p-2">{amount(trade.fees)}</td><td className="p-2">{amount(trade.commissions)}</td></>}
          <td className={'p-2 font-semibold '+(trade.pnl>0?'text-positive':trade.pnl<0?'text-negative':'text-text-primary')}>{amount(trade.pnl)}</td>
          {!providerMode&&<><td className="p-2">{trade.rMultiple==null?'—':trade.rMultiple.toFixed(2)}</td><td className="p-2">{trade.reason||'—'}</td></>}{hasReview&&<td className="p-2"><button type="button" className={control+' whitespace-nowrap'} disabled={reviewDisabled||!!onProviderReview&&!trade.reviewSummary?.fingerprint} onClick={()=>onProviderReview?onProviderReview(trade):onReview?onReview(trade):setReview(trade)}>{onProviderReview?(trade.reviewSummary?.completed?'Reviewed':trade.reviewSummary?.revision?'Draft':trade.reviewSummary?.previousReview?'Review changed trade':'Review'):reviewById.get(trade.id)?.completed?'Reviewed':reviewById.has(trade.id)?'Draft':'Review'}</button></td>}
        </tr>
        {expanded===trade.id&&<tr><td colSpan={columnCount} className="p-3 bg-bg-input"><p className="font-semibold text-text-primary mb-2">Executions · recorded fill order</p>
          <table className="w-full text-xs text-left"><thead><tr className="text-text-secondary">{['#','Time','Type','Side','Quantity','Price',...(providerMode?['Gross P/L','Fees','Commission','Order / trade ID']:['Reason'])].map(label=><th scope="col" key={label} className="p-1">{label}</th>)}</tr></thead>
          <tbody>{trade.fills.map((fill,i)=><tr key={i} className="border-t border-border text-text-primary"><td className="p-1">{i+1}</td><td className="p-1">{time(fill.time)}</td><td className="p-1">{fill.kind==='entry'?'Entry':'Exit'}</td><td className="p-1">{replayFillSide(fill)}</td><td className="p-1">{fill.quantity}</td><td className="p-1">{price(fill.price,trade)}</td>{providerMode?<><td className="p-1">{fill.raw.profitAndLoss==null?'—':amount(fill.raw.profitAndLoss)}</td><td className="p-1">{fill.raw.fees==null?'—':amount(fill.raw.fees)}</td><td className="p-1">{fill.raw.commissions==null?'—':amount(fill.raw.commissions)}</td><td className="p-1" title={fill.raw.fillId==null?undefined:'Fill ID '+fill.raw.fillId}>{fill.raw.orderId} / {fill.raw.id}</td></>:<td className="p-1">{fill.reason||'—'}</td>}</tr>)}</tbody></table>
          {!providerMode&&<ReplayStrategyEvidence fills={trade.fills} session={session}/>}
        </td></tr>}
      </React.Fragment>)}</tbody>
    </table></div>}
    {!filtered.length&&<p className="text-xs text-text-secondary">No pending reviews.</p>}
    {reviewEnabled&&review&&<ReplayTradeReview trade={review} session={session} queue={filtered} onClose={()=>setReview(null)}/>}
    {pages>1&&<div className="flex items-center justify-end gap-2 text-xs text-text-secondary"><span>{current*PAGE_SIZE+1}–{Math.min((current+1)*PAGE_SIZE,total)} of {total}</span><button type="button" className={control} disabled={current===0} onClick={()=>changePage(current-1)}>Previous</button><button type="button" className={control} disabled={current===pages-1} onClick={()=>changePage(current+1)}>Next</button></div>}
  </div>;
}
module.exports=ReplayTradeHistory;
