const React=require('react');
const KEY='rr:market-daily-strip:collapsed';
const signed=(v,digits=2)=>(v>0?'+':'')+v.toFixed(digits);
function MarketDailyStrip({rows,onSelect}){
 const [collapsed,setCollapsed]=React.useState(()=>{try{return localStorage.getItem(KEY)==='true';}catch{return false;}});
 const toggle=()=>{const next=!collapsed;setCollapsed(next);try{localStorage.setItem(KEY,String(next));}catch{}};
 return <div className="flex items-center gap-2 min-w-0 text-xs" data-rr-market-daily-strip>
  <button type="button" onClick={toggle} aria-expanded={!collapsed} className="shrink-0 text-text-secondary px-1 py-1" title={collapsed?'Show market daily change':'Hide market daily change'}>{collapsed?'▸':'▾'} Markets</button>
  {!collapsed&&<div className="flex items-center flex-wrap gap-1 min-w-0">{rows.map(({symbol,index,change,active})=><button type="button" key={symbol} onClick={()=>onSelect(index)} aria-pressed={active} title={change?change.source+' · Previous close '+change.baseline+' · Current '+change.current+' · '+signed(change.points)+' pts':'Previous close or fresh market data unavailable'} className={'flex items-center gap-2 rounded border px-2 py-1 tabular-nums '+(active?'border-accent bg-bg-input':'border-border')}>
   <span className="font-medium">{symbol}</span><span className={!change?'text-text-secondary':change.percent>0?'text-positive':change.percent<0?'text-negative':'text-text-secondary'}>{change?signed(change.percent)+'%':'—'}</span>
  </button>)}</div>}
 </div>;
}
module.exports=MarketDailyStrip;
