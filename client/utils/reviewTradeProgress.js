// Reconstruct the same weighted-average inventory as Virtual Trading.
// Samples: execution prices, completed-bar closes, and highs/lows only
// where the same position was held for the entire base bar. No intrabar
// sequence is inferred; peak-to-trough is measured from ordered marks.
const {INSTRUMENT_SPECS}=require('./backtestingReplay');
const {aggregateCandles}=require('./historicalReplay');
function reviewTradeProgress(trade,reveal,result,baseInterval){
 const spec=INSTRUMENT_SPECS[trade.instrument];
 if(!spec||!result||!Number.isFinite(baseInterval)||baseInterval<=0)return null;
 // Legacy reviews may have finer raw source candles than the simulator's
 // execution interval. Do not infer exposure in the middle of an execution
 // bar; aggregate to the exact simulator interval for these observations.
 const interval=Math.max(baseInterval,Number.isFinite(reveal.interval)?reveal.interval:baseInterval);
 const bars=interval===baseInterval?result.bars:aggregateCandles(result.bars.map(b=>({...b,time:b.time/1000})),interval+'s').map(b=>({...b,time:b.time*1000}));
 const fills=reveal.fills,dir=trade.direction==='long'?1:trade.direction==='short'?-1:0;
 if(!dir||!Array.isArray(fills)||fills.some(f=>!Number.isFinite(f.price)||!Number.isSafeInteger(f.quantity)||f.quantity<=0||!Number.isFinite(f.time)))return null;
 let qty=0,avg=0,realized=0,best=0,worst=0,peak=0,drawdown=0,current=0,mark=null,i=0,started=false,invalid=false;
 const at=price=>realized+(qty?dir*(price-avg)*qty:0);
 const extrema=value=>{best=Math.max(best,value);worst=Math.min(worst,value);};
 const sample=price=>{current=at(price);mark=price;extrema(current);peak=Math.max(peak,current);drawdown=Math.max(drawdown,peak-current);};
 const apply=f=>{
  if(f.kind==='entry'&&(f.direction==='long'?1:-1)===dir){
   if(qty)sample(f.price);
   avg=(avg*qty+f.price*f.quantity)/(qty+f.quantity);qty+=f.quantity;started=true;sample(f.price);
  }else if(f.kind==='exit'&&(f.direction==='long'?1:-1)===-dir&&qty>=f.quantity){
   sample(f.price);realized+=dir*(f.price-avg)*f.quantity;qty-=f.quantity;sample(f.price);
  }else invalid=true;
 };
 let complete=!result.truncated;
 if(fills.length&&(!bars.length||bars[0].time/1000>fills[0].time))complete=false;
 for(const bar of bars){
  const t=bar.time/1000,end=t+interval;
  if(t>trade.exitTime)break;
  while(i<fills.length&&fills[i].time<t){complete=false;apply(fills[i++]);}
  const wasOpen=qty>0,startIndex=i;
  while(i<fills.length&&fills[i].time<end)apply(fills[i++]);
  if(wasOpen&&i===startIndex&&qty>0){extrema(at(bar.high));extrema(at(bar.low));}
  if(qty>0)sample(bar.close);
 }
 // A fill is known even if the visible bar window is incomplete.
 while(i<fills.length){complete=false;apply(fills[i++]);}
 if(invalid||!started)return {empty:true,complete};
 const scale=spec.pointValue,round=n=>Math.round(n*100)/100;
 return {quantity:qty,averagePrice:qty?avg:null,mark,unrealized:round((current-realized)*scale),realized:round(realized*scale),total:round(current*scale),best:round(best*scale),worst:round(worst*scale),drawdown:round(drawdown*scale),points:round(current),complete};
}
// Keep only a verified, earlier snapshot of this very trade/decision. Pair
// its bars with its own revealed fills: never mix old prices and new fills,
// and never expose a later position or P/L while rewinding.
function selectReviewProgress(snapshot,target){
 if(!snapshot?.result||!target?.reveal||snapshot.session!==target.session||snapshot.trade!==target.trade||snapshot.stageKey!==target.stageKey)return null;
 if(snapshot.decisionKey===target.decisionKey)return snapshot;
 const prior=snapshot.reveal,next=target.reveal;
 if(target.stageKey!=='management'||prior.selectedTime>next.selectedTime||prior.through>next.through||prior.fills.length>next.fills.length)return null;
 if(!prior.fills.every((fill,i)=>fill===next.fills[i]))return null;
 return snapshot;
}
function retainReviewProgress(previous,update){
 if(update.error||!update.source)return null;
 if(update.result)return update;
 if(previous?.source!==update.source)return null;
 return selectReviewProgress(previous,update);
}
module.exports={reviewTradeProgress,selectReviewProgress,retainReviewProgress};
