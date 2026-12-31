// Read-only chart projection of the selected account's reconciled snapshot.
const {liveMarketSpec}=require('./liveMarketCatalogue');
const {practiceMarketReadiness,livePriceReadiness}=require('./practiceMarketReadiness');
const {replayPositionColors}=require('./backtestingReplay');
const {asWorkingOrder}=require('./joinOrders');
const finite=Number.isFinite;
const positiveSize=n=>Number.isSafeInteger(n)&&n>0;
const readOnlyButtons=Object.freeze({reverse:false,trailStop:false,addStops:false,cancel:false,close:false,removeStops:false});
const executionButtons=Object.freeze({...readOnlyButtons,addStops:true,cancel:true,close:true,removeStops:true});
function nativeOrder(row,accountId){
 const o=asWorkingOrder(row);
 if(!positiveSize(o.size)||!['Buy','Sell'].includes(o.side))return null;
 let type,price,stopPrice;
 // Do not guess bracket associations, trailing stop levels or prices for
 // market orders or a join order without a price. Those remain visible in the account table.
 if(o.type===1){type='limit';price=o.limitPrice;}
 else if(o.type===4){type='stop';price=o.stopPrice;}
 else if(o.type===3&&finite(o.limitPrice)&&finite(o.stopPrice)){
  type='stopLimit';price=o.limitPrice;stopPrice=o.stopPrice;
 }else return null;
 if(!finite(price))return null;
 return {id:'provider:'+accountId+':order:'+o.id,side:o.side==='Buy'?'buy':'sell',type,price,...(stopPrice!==undefined?{stopPrice}:{}),quantity:o.size,draggable:false,...(o.status!==undefined?{meta:{providerStatus:o.status,parentOrderId:o.parentOrderId??null,fillVolume:Number.isSafeInteger(o.fillVolume)?o.fillVolume:null}}:{})};
}
function projectLiveAccountOverlays({active,paperActive,state,markets,demo=false}){
 const result={bySymbol:{},unplotted:0,selected:false};
 if(!active||paperActive||!state?.selected)return result;
 const account=state.accounts.find(a=>String(a.id)===state.selected);
 if(!account)return result;
 result.selected=true;
 const snapshot=state.snapshot?.accountId===account.id?state.snapshot:null;
 if(!snapshot)return result;
 const byContract=new Map(markets.map(m=>[m.key,m.displaySymbol]));
 const fresh=state.sync==='current'&&(state.stream==='connected'||state.accountFresh===true);
 for(const m of markets)result.bySymbol[m.displaySymbol]={contractId:m.key,positions:[],orders:[],fresh,editable:demo&&account.id==='RR-DEMO-PRACTICE'&&fresh&&!snapshot.suspended?.[m.key]};
 for(const p of snapshot.positions){
  const symbol=byContract.get(p.contractId),book=result.bySymbol[symbol];
  if(!book||!positiveSize(p.size)||!finite(p.averagePrice)||!['Long','Short'].includes(p.side)){result.unplotted++;continue;}
  book.positions.push({id:'provider:'+account.id+':position:'+p.id,side:p.side==='Long'?'buy':'sell',entryPrice:p.averagePrice,quantity:p.size,...(demo&&p.demoProtection?{stopLoss:p.demoProtection.stopLoss??undefined,takeProfit:p.demoProtection.takeProfit??undefined}:{}),...(demo&&p.pausedReason?{pausedReason:p.pausedReason}:{})});
 }
 for(const o of snapshot.orders){
  if(demo&&o.demoProtection)continue; // explicitly linked Demo SL/TP is rendered on the position.
  const symbol=byContract.get(o.contractId),book=result.bySymbol[symbol],order=nativeOrder(o,account.id);
  if(demo&&o.type===2)continue;
  if(!book||!order){result.unplotted++;continue;}
  book.orders.push({...order,draggable:book.editable,...(demo&&o.intent?{meta:{intent:o.intent}}:{})});
 }
 return result;
}
// Only explicit provider parent IDs identify bracket children.
 // An opposite-side stop or limit no larger than the current net position
 // can reduce it, but is not necessarily a broker-linked SL/TP. Show a
 // conditional projection, not a claimed bracket or guaranteed fill.
function potentialExit(order,price,book,spec){
 if(order.meta?.waiting||order.meta?.planLine||!book?.fresh||[7,8].includes(order.meta?.providerStatus)||order.meta?.fillVolume>0||book.positions.length!==1||!['limit','stop'].includes(order.type))return null;
 const p=book.positions[0];
 if(!['buy','sell'].includes(p.side)||!['buy','sell'].includes(order.side)||order.side===p.side||!positiveSize(order.quantity)||!positiveSize(p.quantity)||order.quantity>p.quantity||!finite(p.entryPrice)||p.entryPrice<=0||!finite(price)||price<=0||!finite(spec.tickSize)||spec.tickSize<=0||!finite(spec.pointValue)||spec.pointValue<=0)return null;
 // Use the same entry-relative calculation and units as Virtual Trading.
 return {side:p.side,entryPrice:p.entryPrice,currentPrice:price,openQuantity:order.quantity};
}
function applyReadOnlyAccountOverlay(chart,book,series,tagSide,labelUnits,formatAmount,colors,now=Date.now()){
 // No execution callback is wired here. The chart also has a host-side
 // execution guard independent of its own lock and button configuration.
 chart.setFeatures({trading:true});
 // simulated: a Virtual market (replayLiveBook.js), always at its current
 // completed candle. Same lines, buttons and labels.
 const simulated=book?.simulated===true;
 const practice=simulated?book.practiceEditable:!!book?.practiceEditable&&(!book.nativeUnitAggregate||book.nativeUnitMoveEditable)&&book.fresh&&series?.contract?.id===book.contractId;
 const editable=(!book?.nativeUnitAggregate||book.nativeUnitMoveEditable===true)&&!!(simulated&&practice||book?.editable&&series?.status==='Connected'||practice&&practiceMarketReadiness(book.fresh,series,series?.market?.instrument,book.contractId,now).ready)&&!book.positions.some(p=>p.pausedReason);
 chart.setTradingLocked(!editable);
 const spec=liveMarketSpec(series?.contract);
 const mark=series?.status==='Connected'||livePriceReadiness(series,book?.contractId,now).ready?series.price:null;
 // ProjectX reports a net position per contract. If multiple positions ever
 // appear, do not apply one position's P/L color to all of them.
 const position=book?.fresh&&book.positions.length===1&&finite(mark)&&finite(spec.pointValue)?book.positions[0]:null;
 const colorPosition=position?{direction:position.side==='sell'?'short':'long',entryPrice:position.entryPrice,quantity:position.quantity}:null;
 const exit=(order,price)=>!demoBook&&series?.contract?.id===book?.contractId?potentialExit(order,price,book,spec):null;
 const demoBook=book?.editable||book?.contractId?.startsWith('RR-DEMO:');
 const palette=replayPositionColors(colorPosition,mark,spec,colors);
 chart.setTradingConfig({lineButtons:editable&&book?.nativeCompact?{...readOnlyButtons,addStops:true,close:true}:editable&&book?.nativeUnitAggregate?{...readOnlyButtons,close:book.nativeCoordinatedClose===true}:editable&&!book?.nativeUnitAggregate?(practice?{...readOnlyButtons,addStops:!!book.bracketMissing?.length,cancel:true,close:book.orders.length===0||!!book.bracketSides||book.practiceProtectedClose===true}:executionButtons):readOnlyButtons,tagSide,pricePrecision:spec.decimals,
  positionColors:palette,
  orderMergeTickSize:editable&&(book?.nativeUnitMoveEditable||book?.bracketSides)&&Number.isFinite(series?.contract?.tickSize)&&series.contract.tickSize>0?series.contract.tickSize:undefined,
  // Hold the number on a line and slide sideways to choose how many contracts
  // to split off. Large lines offer the trader's own ticket amounts.
  quantityPicker:book?.bracketSides?{presets:book.splitPresets}:undefined,
  orderMergeAllowed:(source,destination,quantity)=>!!(editable&&book?.bracketSides&&source.meta?.bracketLine&&source.meta.bracketLine===destination.meta?.bracketLine)||!!(editable&&book?.nativeUnitMoveEditable&&practiceMarketReadiness(book.fresh,series,series?.market?.instrument,book.contractId,Date.now()).ready&&book.nativeMergeAllowed?.(source,destination,quantity,mark)),
  orderColor:(order,price)=>{if(order.meta?.planLine)return order.meta.planLine==='stop'?palette.loss:palette.profit;const ctx=exit(order,price);if(!ctx)return undefined;const delta=(ctx.currentPrice-ctx.entryPrice)*(ctx.side==='sell'?-1:1);return delta<0?palette.loss:delta>0?palette.profit:colors?.info||'#4c8dff';},
  positionLabel:ctx=>{
   const side=ctx.side==='buy'?'Long':'Short';
   if(!book?.fresh||!finite(mark)||!finite(spec.pointValue))return side+' · last known';
   const amount=formatAmount({...ctx,currentPrice:mark},spec,labelUnits);
   return side+(book.bracketNote?' · '+book.bracketNote:'')+(amount?' '+amount:'');
  },
  protectiveAmountLabel:ctx=>book?.fresh&&finite(mark)?formatAmount(ctx,spec,labelUnits):'',
  orderDetailLabel:(order,price)=>{
   if(!book?.fresh)return 'Last known';
   if(order.meta?.providerStatus===8)return 'Suspended'+(order.meta.parentOrderId?' · '+(order.type==='stop'?'SL':order.type==='limit'?'TP':'Bracket'):'');
   if(order.meta?.providerStatus===7)return 'Cancelling';
   if(order.meta?.planLine){
    const ctx={side:order.meta.planSide==='long'?'buy':'sell',entryPrice:order.meta.planEntry,currentPrice:price,openQuantity:order.quantity};
    const whose='For '+ctx.side;
    return finite(spec.pointValue)?(whose+' '+(formatAmount(ctx,spec,labelUnits)||'')).trim():whose;
   }
   if(order.meta?.fillVolume>0)return 'Filled '+order.meta.fillVolume+' / '+order.quantity;
   if(order.meta?.waiting)return order.meta.waitingText??'';
   const ctx=exit(order,price);
   if(ctx){const amount=formatAmount(ctx,spec,labelUnits);if(amount){const role=order.meta?.nativeRole??(order.type==='stop'?'SL':(ctx.currentPrice-ctx.entryPrice)*(ctx.side==='sell'?-1:1)>0?'TP':null);return (role?role+' · ':'')+'If exit '+amount;}}
   return order.type==='stopLimit'&&finite(order.stopPrice)?'Stop '+order.stopPrice.toFixed(spec.decimals):order.meta?.intent==='reduce'?'Reduce':'';
  },
 });
 // Do not replace native lines on every quote.
 const orders=(book?.orders??[]).map(o=>({...o,draggable:editable&&(!o.meta?.nativeUnitAggregate||book.nativeUnitMoveEditable)&&o.draggable&&(!practice||['limit','stop'].includes(o.type)),...(o.quantityEditable?{quantityEditable:editable&&practice&&!o.meta?.nativeUnitAggregate}: {}),...(o.meta?.nativeUnitAggregate?{quantityEditable:false,quantitySplitDraggable:!!(editable&&book.nativeUnitMoveEditable&&o.quantitySplitDraggable)}:{})}));
 // The chart offers an SL or TP button for each side the position has not
 // got. A side that already has its own line is marked with a level that is
 // never drawn, so only the missing one is offered.
 const taken=kind=>book?.bracketMissing?.length>0&&!book.bracketMissing.includes(kind);
 const positions=(book?.positions??[]).map(p=>({...p,...(taken('stop')?{stopLoss:NaN}:{}),...(taken('target')?{takeProfit:NaN}:{}),pointValue:finite(spec.pointValue)?spec.pointValue:1}));
 if(JSON.stringify(chart.getOrders?.())!==JSON.stringify(orders))chart.setOrders(orders);
 if(JSON.stringify(chart.getPositions?.())!==JSON.stringify(positions))chart.setPositions(positions);
}
module.exports={projectLiveAccountOverlays,nativeOrder,applyReadOnlyAccountOverlay,readOnlyButtons,executionButtons};
