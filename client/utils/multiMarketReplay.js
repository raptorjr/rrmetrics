// Multi-market replay execution. The optional working-order queue is
// deliberately gated until its checkpoint and workspace integration land.
// Exact historical market keys, NOT chart indices or root symbols, own exposure.
const {
 INSTRUMENT_SPECS,validateReplayOrderDraft,applyReplayFill,advanceReplayOrders,
 updateReplayLevels,validateReplayEntry,validateReplayLevels,snapReplayPrice,
 calculateTradePnl,evaluateEntryOrder,evaluateCandleExit,
}=require('./backtestingReplay');
const {orderIntent,workingOrders,reconcileWorkingOrders,validateQueuedOrderCapacity,applyQueuedFill,ordersAfterClose}=require('./replayOrderQueue');
const {isBracketOrder,moveBracketOrder,replaceBracketLevels,trailReplayStops,nextBracketExit,setLine,positionSides,withLines}=require('./replayDynamicBrackets');

const {cleanExits}=require('./replayOrderExits');
const {beyondEntry}=require('./practiceWaitingEntries');
function createMultiMarketReplay(markets,{multipleOrders=false}={}){
 if(!Array.isArray(markets)||!markets.length)throw Error('At least one execution market is required.');
 const keys=new Set();
 const books=markets.map(({key,instrument,intervalSeconds})=>{
  if(typeof key!=='string'||!key||keys.has(key)||!Object.hasOwn(INSTRUMENT_SPECS,instrument)
     ||!Number.isSafeInteger(intervalSeconds)||intervalSeconds<=0)throw Error('Invalid execution market identity or resolution.');
  keys.add(key);
  return {key,instrument,intervalSeconds,position:null,...(multipleOrders?{pendingOrders:[]}:{pendingOrder:null}),lastBar:null};
 });
 return {clock:null,sequence:0,books,trades:[]};
}
function marketBook(state,key){return state.books.find(b=>b.key===key);}
const specOf=book=>INSTRUMENT_SPECS[book.instrument];
function replaceBook(state,book){
 return {...state,books:state.books.map(b=>b.key===book.key?book:b)};
}
function identifyTrade(book,trade,revealedAt){
 return {...trade,marketKey:book.key,instrument:book.instrument,revealedAt};
}
function applyResult(state,book,result,revealedAt){
 if(result.error)return {error:result.error};
 const trade=result.trade?identifyTrade(book,result.trade,revealedAt):null;
 const next=replaceBook(state,{...book,position:result.position,
  pendingOrder:trade?null:result.pendingOrder===undefined?book.pendingOrder:result.pendingOrder});
 return {state:trade?{...next,trades:[...next.trades,trade]}:next,trade};
}
// Queue-mode frame uses the same validated bars, prices and fill accounting
// as V2. Protective exits win; then all reductions, terminal settlement,
// and finally new exposure. Ties use configured market and submission order,
// not a guessed intrabar path. Newly filled entries do not receive a second
// protective evaluation on the same OHLCV candle.
function advanceQueuedFrame(state,clock,byKey,beforeExposure,ending,allowAdditionalExposure){
 let next={...state,clock};
 const outcomes=[];
 const put=book=>{next=replaceBook(next,book);};
 const cancel=(book,orders,reason)=>{
  if(!orders.length)return;
  const ids=new Set(orders.map(o=>o.id));
  put({...book,pendingOrders:book.pendingOrders.filter(o=>!ids.has(o.id))});
  for(const order of orders)outcomes.push({marketKey:book.key,orderId:order.id,reason});
 };
 // A waiting entry against the position closes contracts, and what is left of
 // it opens the other side with its own SL and TP. Both parts are new
 // executions, each with its own ID.
 const turn=(book,order,price,reason)=>{
  const closes=Math.min(order.quantity,book.position.quantity),opens=order.quantity-closes;
  if(!Number.isSafeInteger(next.sequence+2)){cancel(book,[order],'Order sequence exhausted.');return;}
  put({...book,pendingOrders:book.pendingOrders.filter(o=>o.id!==order.id)});
  next={...next,sequence:next.sequence+1};
  fill(marketBook(next,book.key),{id:'replay-'+next.sequence,direction:order.direction,quantity:closes},price,reason);
  if(!opens||marketBook(next,book.key).position)return;
  next={...next,sequence:next.sequence+1};
  const id='replay-'+next.sequence;
  fill(marketBook(next,book.key),{...order,id,quantity:opens,positionId:null,...(order.strategyEvidence?{strategyEvidence:{...order.strategyEvidence,orderId:id}}:{})},price,reason);
 };
 const fill=(book,order,price,reason)=>{
  if(order.intent==='entry'&&book.position&&book.position.direction!==order.direction){turn(book,order,price,reason);return;}
  const result=applyQueuedFill(book.position,order,price,book.lastBar.time,specOf(book),reason);
  if(result.error){cancel(book,order.id?[order]:[],'Invalid working order cancelled');outcomes.push({marketKey:book.key,orderId:order.id,error:result.error});return;}
  const remaining=book.pendingOrders.filter(o=>o.id!==order.id);
  const reconciled=result.trade?ordersAfterClose(result.trade.direction,remaining):reconcileWorkingOrders(result.position,remaining,{opposite:true});
  const trade=result.trade?identifyTrade(book,result.trade,clock):null;
  put({...book,position:result.position,pendingOrders:reconciled.kept});
  if(trade)next={...next,trades:[...next.trades,trade]};
  outcomes.push({marketKey:book.key,orderId:order.id,reason,price,trade});
  for(const o of reconciled.cancelled)outcomes.push({marketKey:book.key,orderId:o.id,reason:'Position changed; working order cancelled'});
 };
 const process=(key,intent)=>{
  for(const id of marketBook(next,key).pendingOrders.filter(o=>o.intent===intent).map(o=>o.id)){
   const book=marketBook(next,key),order=book.pendingOrders.find(o=>o.id===id);
   if(!order)continue;
   if(intent==='entry'&&allowAdditionalExposure&&!allowAdditionalExposure(next)){cancel(book,[order],'Account capital exhausted: working order cancelled');continue;}
   const hit=evaluateEntryOrder(order,book.lastBar);
   if(hit)fill(book,order,hit.price,hit.reason);
  }
 };
 for(const original of state.books){
  const bar=byKey.get(original.key);
  if(bar)put({...original,lastBar:bar});
 }
 for(const original of state.books){
  if(!byKey.has(original.key))continue;
  let book=marketBook(next,original.key),p=book.position;
  if(p?.dynamicBracket){
   let hit=nextBracketExit(p,book.lastBar,specOf(book)),protectedFill=false;
   while(hit){
    // Give every partial protective exit a fresh global execution ID so
    // the existing V3 immutable-fill validator can reconcile it.
    if(!Number.isSafeInteger(next.sequence+1))return {error:'Order sequence exhausted.'};
    next={...next,sequence:next.sequence+1};
    const priorQuantity=p.quantity;
    fill(book,{id:'replay-'+next.sequence,direction:p.direction==='long'?'short':'long',quantity:hit.quantity,dynamicExit:{kind:hit.kind,priceTicks:hit.priceTicks}},hit.price,hit.reason);
    protectedFill=true;
    book=marketBook(next,original.key);p=book.position;
    if((p?.quantity??0)>=priorQuantity)return {error:'Dynamic bracket fill did not reduce the position.'};
    hit=nextBracketExit(p,book.lastBar,specOf(book));
   }
   if(!protectedFill)process(book.key,'reduce');
  }else{
   const exit=evaluateCandleExit(p,book.lastBar);
   if(exit)fill(book,{direction:p.direction==='long'?'short':'long',quantity:p.quantity},exit.price,exit.reason);
   else process(book.key,'reduce');
  }
 }
 for(const key of ending){
  const book=marketBook(next,key),p=book.position;
  if(p)fill(book,{direction:p.direction==='long'?'short':'long',quantity:p.quantity},book.lastBar.close,'End of period');
  cancel(marketBook(next,key),marketBook(next,key).pendingOrders,'End of period: working order cancelled');
 }
 const allow=beforeExposure?beforeExposure(next):true;
 for(const original of state.books){
  const book=marketBook(next,original.key);
  if(!allow)cancel(book,book.pendingOrders.filter(o=>o.intent==='entry'),'Personal risk lockout: working exposure cancelled');
  else if(byKey.has(book.key)&&!ending.has(book.key))process(book.key,'entry');
 }
 return {state:next,outcomes};
}

// A frame contains every actual candle completed at this shared timestamp.
// The caller owns merging/paging all registered streams and must prove that
// the frame is complete. A missing candle is never synthesized or filled.
// Raw candle.time stays the original source timestamp, not the reveal clock.
function advanceMarketFrame(state,clock,events,beforeExposure=null,endingMarkets=[],allowAdditionalExposure=null){
 if(!Number.isSafeInteger(clock)||clock<=0||(state.clock!==null&&clock<=state.clock)
    ||!Array.isArray(events)||!events.length)return {error:'Invalid or repeated replay clock.'};
 const byKey=new Map();
 for(const event of events){
  const book=marketBook(state,event?.marketKey),b=event?.bar;
  if(!book||byKey.has(book.key)||!b||!Number.isSafeInteger(b.time)||b.time<0
     ||b.time+book.intervalSeconds!==clock
     ||(book.lastBar&&b.time<=book.lastBar.time)
     ||![b.open,b.high,b.low,b.close].every(p=>Number.isFinite(p)&&p>0)
     ||b.high<Math.max(b.open,b.low,b.close)||b.low>Math.min(b.open,b.close)){
   return {error:'Invalid, duplicate or unrevealed market candle.'};
  }
  byKey.set(book.key,{...b});
 }
 // After an irrevocable capital failure, only reveal actual source marks.
 // The lifecycle liquidates each surviving book at its first eligible close;
 // old protective levels no longer compete with the forced liquidation.
 if(state.capitalFailureClock!=null)return {state:{...state,clock,books:state.books.map(b=>byKey.has(b.key)?{...b,lastBar:byKey.get(b.key)}:b)},outcomes:[]};
 const ending=new Set(endingMarkets);
 if([...ending].some(key=>!byKey.has(key))||ending.size&&!beforeExposure)return {error:'Invalid market settlement boundary.'};
 if(state.books.some(b=>Array.isArray(b.pendingOrders))){
  if(!state.books.every(b=>Array.isArray(b.pendingOrders)&&!Object.hasOwn(b,'pendingOrder')))return {error:'Mixed working-order book formats.'};
  return advanceQueuedFrame(state,clock,byKey,beforeExposure,ending,allowAdditionalExposure);
 }
 // Stable configured order for ties, not chart focus or arrival order.
 let next={...state,clock};
 const outcomes=[];
 const apply=(book,result)=>{
  if(!result)return;
  if(result.error){
   next=replaceBook(next,{...book,pendingOrder:result.pendingOrder});
   outcomes.push({marketKey:book.key,error:result.error});
   return;
  }
  const applied=applyResult(next,book,result,clock);
  next=applied.state;
  outcomes.push({marketKey:book.key,reason:result.reason,price:result.price,trade:applied.trade});
 };
 const adds=book=>book.pendingOrder&&(!book.position||book.position.direction===book.pendingOrder.direction);
 if(!beforeExposure){
  // Legacy preview semantics remain intact.
  for(const original of state.books){
   const bar=byKey.get(original.key);
   if(!bar)continue;
   const book={...marketBook(next,original.key),lastBar:bar};
   next=replaceBook(next,book);
   apply(book,advanceReplayOrders(book.position,book.pendingOrder,bar,specOf(book)));
  }
 }else{
  // Atomic risk-managed frame: publish marks, process protective exits
  // and reductions in ALL markets, then assess account-wide limits.
  // Never let an earlier configured market fill new exposure before a
  // later configured market's same-frame loss/reduction is known.
  for(const original of state.books){
   const bar=byKey.get(original.key);
   if(!bar)continue;
   const book={...marketBook(next,original.key),lastBar:bar};
   next=replaceBook(next,book);
   apply(book,advanceReplayOrders(book.position,adds(book)?null:book.pendingOrder,bar,specOf(book)));
  }
  // End each book on its own final eligible completed candle, after
  // protections/reductions and before any exposure-increasing fills.
  for(const key of ending){
   const book=marketBook(next,key);
   if(book.position){
    const position=book.position;
    const result=applyReplayFill(position,{direction:position.direction==='long'?'short':'long',quantity:position.quantity},book.lastBar.close,book.lastBar.time,specOf(book),'End of period');
    if(result.error)return result;
    apply(book,{...result,pendingOrder:null,reason:'End of period',price:book.lastBar.close});
   }else if(book.pendingOrder){
    next=replaceBook(next,{...book,pendingOrder:null});
    outcomes.push({marketKey:key,reason:'End of period: working order cancelled'});
   }
  }
  const allow=beforeExposure(next);
  for(const original of state.books){
   const book=marketBook(next,original.key);
   if(!adds(book))continue;
   if(!allow||(allowAdditionalExposure&&!allowAdditionalExposure(next))){
    next=replaceBook(next,{...book,pendingOrder:null});
    outcomes.push({marketKey:book.key,reason:'Personal risk lockout: working exposure cancelled'});
   }else if(byKey.has(book.key)){
    apply(book,advanceReplayOrders(book.position,book.pendingOrder,book.lastBar,specOf(book)));
   }
  }
 }
 return {state:next,outcomes};
}
// Initial core uses a currently completed candle as the submission mark.
// Never fill a manual market order using an old mark from a closed/lagging
// market. UI eligibility for mixed-resolution streams will be designed
// against the merged clock and verified source coverage before integration.
function currentBook(state,key){
 const book=marketBook(state,key);
 return book?.lastBar&&book.lastBar.time+book.intervalSeconds===state.clock?book:null;
}
// draft.exits: the SL and TP for a new position (replayOrderExits.js).
function submitMarketReplayOrder(state,key,draft){
 const book=currentBook(state,key);
 if(!book)return {error:'No current completed candle for this market.'};
 const queued=Array.isArray(book.pendingOrders);
 if(!queued&&book.pendingOrder)return {error:'Cancel the working order for this market first.'};
 if(!['long','short'].includes(draft?.direction)||!['market','limit','stop_market'].includes(draft?.type))return {error:'Invalid order type or direction.'};
 const {direction,type,quantity}=draft,spec=specOf(book),bar=book.lastBar;
 const {triggerPrice,error}=validateReplayOrderDraft(book.position,direction,quantity,type,draft.price,bar.close,spec);
 if(error)return {error};
 if(!Number.isSafeInteger(state.sequence+1))return {error:'Order sequence exhausted.'};
 const sequence=state.sequence+1;
 const order={id:'replay-'+sequence,direction,type,quantity,triggerPrice,stopPrice:null,targetPrice:null,positionId:book.position?.id??null,
  marketKey:book.key,instrument:book.instrument,...(draft.strategyEvidence?{strategyEvidence:draft.strategyEvidence}:{})};
 const next={...state,sequence};
 if(queued){
  const exits=book.position?null:cleanExits(draft.exits);
  const queuedOrder={...order,intent:orderIntent(book.position,direction),...(exits?{exits}:{})};
  if(type!=='market'){
   const capacityError=validateQueuedOrderCapacity(book,direction,type,quantity);
   if(capacityError)return {error:capacityError};
   const orders=[...book.pendingOrders,queuedOrder];
   return {state:replaceBook(next,{...book,pendingOrders:orders}),order:queuedOrder};
  }
  const reason=!book.position?'Market entry':book.position.direction===direction?'Scale in':'Scale out';
  const result=applyQueuedFill(book.position,queuedOrder,bar.close,bar.time,spec,reason);
  if(result.error)return result;
  const trade=result.trade?identifyTrade(book,result.trade,state.clock):null;
  const reconciled=trade?ordersAfterClose(trade.direction,book.pendingOrders):reconcileWorkingOrders(result.position,book.pendingOrders,{opposite:true});
  const updated=replaceBook(next,{...book,position:result.position,pendingOrders:reconciled.kept});
  return {state:trade?{...updated,trades:[...updated.trades,trade]}:updated,trade,cancelledOrders:reconciled.cancelled.map(o=>o.id)};
 }
 if(type!=='market')return {state:replaceBook(next,{...book,pendingOrder:order}),order};
 const reason=!book.position?'Market entry':book.position.direction===direction?'Scale in':'Scale out';
 const result=applyReplayFill(book.position,order,bar.close,bar.time,spec,reason);
 return applyResult(next,book,result,state.clock);
}
function changeMarketProtection(state,key,positionId,changes){
 const book=currentBook(state,key);
 if(!book?.position||book.position.id!==positionId)return {error:'Position or current market mark unavailable.'};
 const result=book.position.dynamicBracket||Array.isArray(book.pendingOrders)&&!changes.preserveTighterStops&&(changes.stopPrice===null||changes.targetPrice===null)?replaceBracketLevels(book.position,changes,book.lastBar.close,specOf(book)):updateReplayLevels(book.position,changes,book.lastBar.close,specOf(book));
 return result.error?result:{state:replaceBook(state,{...book,position:result.position})};
}
// One SL or TP gesture as in Live. Dropped past the price, those contracts
// leave at the current price and the other side loses its farthest lines.
function setMarketExitLine(state,key,line){
 const book=currentBook(state,key),p=book?.position;
 if(!p||!Array.isArray(book.pendingOrders)||line.positionId!==undefined&&line.positionId!==p.id)return {error:'The position changed just before this action.'};
 const r=setLine(p,specOf(book),book.lastBar.close,line);
 if(r.error)return r;
 if(r.position)return {state:replaceBook(state,{...book,position:r.position})};
 if(r.exit>=p.quantity)return closeMarketReplayPosition(state,key,p.id);
 const sold=submitMarketReplayOrder(state,key,{direction:p.direction==='long'?'short':'long',type:'market',quantity:r.exit});
 if(sold.error)return sold;
 // The dragged contracts are the ones that left; not the farthest of that side.
 const after=marketBook(sold.state,key),spec=specOf(book),sides=positionSides(after.position,spec);
 const lines=kind=>r.wants[kind]??new Map(sides[kind].lines.map(l=>[l.ticks,l.quantity]));
 return {...sold,state:replaceBook(sold.state,{...after,position:withLines(after.position,{stop:lines('stop'),target:lines('target')},spec)})};
}
// A limit or stop against the position is one of its TP or SL lines, taken
// from the contracts without one or from the outermost line, as in Live.
function placeMarketExitLine(state,key,{type,price,quantity}){
 const p=currentBook(state,key)?.position,kind=type==='limit'?'target':'stop',label=kind==='stop'?'SL':'TP';
 if(!p)return {error:'The position changed just before this action.'};
 const view=positionSides(p,specOf(marketBook(state,key)))[kind],free=view.lines.find(l=>l.native)?.quantity??view.none;
 if(free<1)return {error:'Every contract already has a '+label+' line. Drag one of those instead.'};
 return setMarketExitLine(state,key,{kind,price,quantity:Math.min(quantity,free)});
}
// Trail: moves every SL of the position `ticks` towards the market at the
// current completed mark. Without a current mark, or when the SL would reach
// the market, nothing changes ({skip:true}).
function trailMarketStops(state,key,positionId,ticks){
 const book=currentBook(state,key);
 if(!book)return {skip:true};
 if(!book.position||book.position.id!==positionId)return {error:'The position is closed.',code:'closed'};
 const result=trailReplayStops(book.position,ticks,book.lastBar.close,specOf(book));
 return result.error||result.skip?result:{state:replaceBook(state,{...book,position:result.position})};
}
function cancelMarketReplayOrder(state,key,orderId){
 const book=marketBook(state,key);
 if(Array.isArray(book?.pendingOrders)){
  if(!book.pendingOrders.some(o=>o.id===orderId))return {error:'Working order not found in this market.'};
  return {state:replaceBook(state,{...book,pendingOrders:book.pendingOrders.filter(o=>o.id!==orderId)})};
 }
 if(!book?.pendingOrder||book.pendingOrder.id!==orderId)return {error:'Working order not found in this market.'};
 return {state:replaceBook(state,{...book,pendingOrder:null})};
}
function moveMarketBracketOrder(state,key,intent){
 const book=currentBook(state,key);
 if(!Array.isArray(book?.pendingOrders)||!book.position)return {error:'Dynamic brackets require an active V3 Virtual position and current market price.'};
 const result=moveBracketOrder(book.position,specOf(book),book.lastBar.close,intent);
 return result.error?result:{state:replaceBook(state,{...book,position:result.position})};
}
// An exact SL or TP price has to stay on its own side of the order.
function exitProblem(order,exits,entry){
 for(const kind of ['stop','target'])if(exits?.[kind]?.price!==undefined&&!beyondEntry(order.direction,kind,exits[kind].price,entry))return kind==='stop'?'The SL must stay on the losing side of the order.':'The TP must stay on the winning side of the order.';
 return '';
}
// The only waiting order of a flat market can get another size, as in Live.
// The size belongs to an order's identity, so a new order takes its place.
function resizeMarketOrder(state,key,orderId,quantity){
 const book=marketBook(state,key),order=Array.isArray(book?.pendingOrders)?book.pendingOrders.find(o=>o.id===orderId):null;
 if(!order||book.position||book.pendingOrders.length!==1)return {error:'This order can no longer change size.'};
 if(!Number.isSafeInteger(quantity)||quantity<1||quantity>100)return {error:'Quantity must be a whole number between 1 and 100.'};
 if(!Number.isSafeInteger(state.sequence+1))return {error:'Order sequence exhausted.'};
 const id='replay-'+(state.sequence+1);
 return {state:replaceBook({...state,sequence:state.sequence+1},{...book,pendingOrders:[{...order,id,quantity,...(order.strategyEvidence?{strategyEvidence:{...order.strategyEvidence,orderId:id}}:{})}]})};
}
// Sets, moves or removes (price null) the planned SL or TP of a waiting entry.
function planMarketOrderExit(state,key,orderId,kind,price){
 const book=marketBook(state,key),order=Array.isArray(book?.pendingOrders)?book.pendingOrders.find(o=>o.id===orderId):null;
 if(!order||order.intent!=='entry'||!['stop','target'].includes(kind))return {error:'This order is no longer waiting.'};
 const snapped=price===null?null:snapReplayPrice(price,specOf(book));
 if(snapped!==null&&!(snapped>0))return {error:'Invalid SL or TP price.'};
 const {exits:old,...plain}=order,next={stop:null,target:null,...old,[kind]:snapped===null?null:{price:snapped}},problem=exitProblem(order,next,order.triggerPrice);
 if(problem)return {error:problem};
 const exits=cleanExits(next);
 return {state:replaceBook(state,{...book,pendingOrders:book.pendingOrders.map(o=>o.id===orderId?{...plain,...(exits?{exits}:{})}:o)})};
}
function moveMarketReplayOrder(state,key,orderId,newPrice){
 if(isBracketOrder(orderId))return moveMarketBracketOrder(state,key,{orderId,newPrice});
 const book=currentBook(state,key),order=workingOrders(book).find(o=>o.id===orderId);
 if(!order||order.id!==orderId)return {error:'Working order or current market mark unavailable.'};
 const spec=specOf(book),triggerPrice=snapReplayPrice(newPrice,spec);
 if(Array.isArray(book.pendingOrders)&&order.intent==='entry'){
  // Dropped across the market a waiting entry becomes the other type at that
  // price, as in Live (owner decision 2026-12-28).
  const mark=book.lastBar.close,type=triggerPrice===mark?order.type:(triggerPrice<mark)===(order.direction==='long')?'limit':'stop_market';
  const wrong=validateReplayEntry(order.direction,type,triggerPrice,mark)||exitProblem(order,order.exits,triggerPrice);
  return wrong?{error:wrong}:{state:replaceBook(state,{...book,pendingOrders:book.pendingOrders.map(o=>o.id===orderId?{...o,type,triggerPrice}:o)})};
 }
 const error=validateReplayEntry(order.direction,order.type,triggerPrice,book.lastBar.close)
  ||validateReplayLevels(order.direction,triggerPrice,order.stopPrice,order.targetPrice);
 if(error)return {error};
 return {state:replaceBook(state,Array.isArray(book.pendingOrders)?{...book,pendingOrders:book.pendingOrders.map(o=>o.id===orderId?{...o,triggerPrice}:o)}:{...book,pendingOrder:{...order,triggerPrice}})};
}
// Gross USD account totals, not a margin model. Partial realized exits
// belong to open books until the complete round trip enters closed history.
function closeMarketReplayPosition(state,key,positionId,reason='Manual close'){
 const book=currentBook(state,key);
 if(!book?.position||book.position.id!==positionId)return {error:'Position or current market mark unavailable.'};
 const position=book.position;
 const order={direction:position.direction==='long'?'short':'long',quantity:position.quantity};
 const result=applyReplayFill(position,order,book.lastBar.close,book.lastBar.time,specOf(book),reason);
 if(Array.isArray(book.pendingOrders)){
  if(result.error)return result;
  const trade=identifyTrade(book,result.trade,state.clock);
  const left=ordersAfterClose(position.direction,book.pendingOrders);
  return {state:{...replaceBook(state,{...book,position:null,pendingOrders:left.kept}),trades:[...state.trades,trade]},trade,cancelledOrders:left.cancelled.map(o=>o.id)};
 }
 // Close and cancel the adjustment for this position atomically.
 return applyResult(state,book,{...result,pendingOrder:null},state.clock);
}
function multiMarketTotals(state,startingBalance){
 if(!Number.isFinite(startingBalance))throw Error('Invalid starting balance.');
 const realized=state.trades.reduce((sum,t)=>sum+t.pnl,0)+state.books.reduce((sum,b)=>sum+(b.position?.realizedPnl??0),0);
 const unrealized=state.books.reduce((sum,b)=>sum+(b.position?calculateTradePnl(b.position,b.lastBar.close,specOf(b).pointValue):0),0);
 const cents=n=>Math.round(n*100)/100;
 return {realized:cents(realized),unrealized:cents(unrealized),balance:cents(startingBalance+realized),equity:cents(startingBalance+realized+unrealized)};
}
module.exports={resizeMarketOrder,setMarketExitLine,placeMarketExitLine,createMultiMarketReplay,marketBook,advanceMarketFrame,submitMarketReplayOrder,changeMarketProtection,trailMarketStops,cancelMarketReplayOrder,moveMarketReplayOrder,planMarketOrderExit,moveMarketBracketOrder,closeMarketReplayPosition,multiMarketTotals};
