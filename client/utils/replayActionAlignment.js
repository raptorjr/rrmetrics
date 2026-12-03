// Manual price-sensitive actions require an actual completed source mark.
// A sparse/mixed source can briefly lag the common clock during playback.
// Never synthesize a mark, rewind, or jump across a genuine market gap.
const {marketBook}=require('./multiMarketReplay');
const {workingOrders}=require('./replayOrderQueue');
function hasCurrentActionMark(state,book){
 return !!book?.lastBar&&book.lastBar.time+book.intervalSeconds===state.clock;
}
function hasShortActionGap(state,book){
 if(!book?.lastBar)return false;
 const age=state.clock-(book.lastBar.time+book.intervalSeconds);
 return age>0&&age<=Math.min(book.intervalSeconds,300);
}
// The caller must not reinterpret a reduce-only intent as a new entry or
// silently move the wrong protection after an intervening execution.
function sameActionBook(before,after){
 if(!before||!after||before.key!==after.key||before.position!==after.position)return false;
 const a=workingOrders(before),b=workingOrders(after);
 return a.length===b.length&&a.every((o,i)=>o===b[i]);
}
async function prepareReplayAction(initial,key,{playing,valid,advance,readModel,waitForCharts,canAct,onAlignment=()=>{}}){
 if(!initial||!valid())throw Error('Replay action context changed.');
 if(canAct(initial))return initial;
 const old=marketBook(initial.state,key);
 if(!playing||!hasShortActionGap(initial.state,old)||initial.endedMarkets.includes(key)||initial.selectionDirty||initial.overridePending)
  throw Error('Wait for a current completed candle for this market.');
 const target=await initial.loaded.merged.nearbyTradeableClock(key,initial.state.clock,{forwardOnly:true});
 if(!valid()||readModel()!==initial)throw Error('Replay action context changed.');
 if(target==null||target<=initial.state.clock||target-initial.state.clock>Math.min(old.intervalSeconds,300))
  throw Error('No nearby completed candle for this market.');
 onAlignment({from:initial.state.clock,target});
 // Use ordinary lifecycle advancement; orders/risk in every intervening
 // frame remain authoritative. Never submit the new action retroactively.
 if(!await advance(initial,target))throw Error('Could not reach the next completed market candle.');
 if(!valid())throw Error('Replay action context changed.');
 let current=readModel();
 if(!current||current.loaded!==initial.loaded||current.state.clock!==target||!sameActionBook(old,marketBook(current.state,key)))
  throw Error('Order or position changed while waiting for the next candle. Review the current setup.');
 await waitForCharts();
 if(!valid()||readModel()!==current||!canAct(current))throw Error('Wait for a current completed candle and synchronized charts.');
 return current;
}
module.exports={hasCurrentActionMark,hasShortActionGap,sameActionBook,prepareReplayAction};
