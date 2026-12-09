const React=require('react');
const signed=(v,digits=2)=>(v>0?'+':'')+v.toFixed(digits);
function MarketDailyStrip({rows,onSelect,live=false}){
 return <div className="flex w-max items-center whitespace-nowrap text-xs bg-bg-input border border-border rounded-lg px-2 py-1.5 divide-x divide-border" data-rr-market-daily-strip aria-label="Market daily change">
  {rows.map(({symbol,index,change,active})=><button type="button" key={symbol} onClick={()=>onSelect(index)} aria-pressed={active} title={change?(change.stale?'Stale market price · ':'')+change.source+' · Previous close '+change.baseline+' · Current '+change.current+' · '+signed(change.points)+' pts':(live?'Waiting for provider previous close or fresh market data':'Previous close or fresh market data unavailable')} className={'flex items-center gap-2 px-2 py-1 tabular-nums hover:text-text-primary focus-visible:outline focus-visible:outline-1 '+(active?'text-text-primary':'text-text-secondary')}>
   <span className={active?'font-semibold':'font-medium'}>{symbol}</span><span className={!change||change.stale?'text-text-secondary':change.percent>0?'text-positive':change.percent<0?'text-negative':'text-text-secondary'}>{change?signed(change.percent)+'%':'—'}</span>
  </button>)}
 </div>;
}
module.exports=MarketDailyStrip;
