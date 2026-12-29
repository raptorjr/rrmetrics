const React=require('react');
// The label gives way first; the P/L stays whole on a narrow phone.
// account: only for a Combine or XFA, so real accounts stand out in full screen.
function ChartStatusInfo({info,account=null,currencyCode='USD'}){
 const pnl=info.pnl;
 const amount=pnl==null?null:(pnl>0?'+':pnl<0?'−':'')+Math.abs(pnl).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
 const description=[account,info.label,amount&&'unrealized '+amount+' '+currencyCode,info.suffix].filter(Boolean).join(', ');
 return <span data-rr-chart-info className="inline-flex min-w-0 items-center gap-1.5 text-xs whitespace-nowrap tabular-nums" aria-label={description}>
  {account&&<strong className="min-w-0 truncate text-warning">{account}</strong>}
  {info.suffix&&<span className="min-w-0 truncate text-warning">{info.suffix}</span>}
  <span className={'min-w-0 truncate '+(info.tone==='warning'&&!info.suffix?'text-warning':'text-text-secondary')}>{info.label}</span>
  {amount!=null&&<strong className={'shrink-0 '+(pnl>0?'text-positive':pnl<0?'text-negative':'text-text-secondary')}>{amount}</strong>}
 </span>;
}
module.exports=ChartStatusInfo;
