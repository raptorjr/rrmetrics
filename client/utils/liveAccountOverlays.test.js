const {test}=require('node:test');
const assert=require('node:assert/strict');
const {projectLiveAccountOverlays,applyReadOnlyAccountOverlay,nativeOrder,readOnlyButtons}=require('./liveAccountOverlays');
const markets=[{key:'CON.MNQ',displaySymbol:'MNQZ6'},{key:'CON.MGC',displaySymbol:'MGCZ6'}];
const p=(contractId,id=1)=>({contractId,id,side:'Long',size:2,averagePrice:100});
const o=(contractId,id=2,extra={})=>({contractId,id,side:'Sell',size:2,type:4,stopPrice:98,...extra});
const state={accounts:[{id:7},{id:8}],selected:'7',sync:'current',stream:'connected',snapshot:{accountId:7,positions:[p('CON.MNQ')],orders:[o('CON.MNQ'),o('CON.MGC',3,{type:1,limitPrice:110}),o('CON.OLD',4),o('CON.MGC',5,{type:5,trailPrice:2})]}};
const project=(s=state,extra={})=>projectLiveAccountOverlays({active:true,paperActive:false,state:s,markets,...extra});
test('account chart lines are exact-contract scoped and unsupported orders remain unplotted',()=>{
 const r=project();
 assert.equal(r.bySymbol.MNQZ6.positions.length,1);
 assert.equal(r.bySymbol.MNQZ6.orders.length,1);
 assert.equal(r.bySymbol.MGCZ6.positions.length,0);
 assert.equal(r.bySymbol.MGCZ6.orders[0].price,110);
 assert.equal(r.bySymbol.MGCZ6.orders[0].draggable,false);
 assert.equal(r.unplotted,2);
 assert.equal(r.bySymbol.MNQZ6.positions[0].stopLoss,undefined,'never infer bracket ownership');
 assert.equal(nativeOrder(o('CON.MNQ',6,{type:3,limitPrice:97}),7).stopPrice,98);
 assert.equal(nativeOrder(o('CON.MNQ',6,{type:3,limitPrice:null}),7),null);
 assert.equal(nativeOrder(o('CON.MNQ',6,{type:4,stopPrice:null}),7),null);
});
test('account switch, disconnect, paper activation and failed reads remove provider overlays',()=>{
 for(const r of [project({...state,selected:'8'}),project({...state,snapshot:null}),project(state,{active:false}),project(state,{paperActive:true})])assert.deepEqual(r.bySymbol,{});
 const changed=project({...state,snapshot:{accountId:7,positions:[],orders:[o('CON.MGC',2,{type:1,limitPrice:90})]}});
 assert.deepEqual(changed.bySymbol.MNQZ6.positions,[]);
 assert.deepEqual(changed.bySymbol.MNQZ6.orders,[]);
 assert.equal(changed.bySymbol.MGCZ6.orders.length,1);
 assert.equal(project({...state,stream:'reconnecting'}).bySymbol.MNQZ6.fresh,false);
});
test('native read-only projection locks drags and disables every management button, even when clearing',()=>{
 const capture={};
 const chart={setFeatures:v=>capture.features=v,setTradingLocked:v=>capture.locked=v,setTradingConfig:v=>capture.config=v,setOrders:v=>capture.orders=v,setPositions:v=>capture.positions=v};
 const book=project().bySymbol.MNQZ6,series={status:'Connected',price:101,contract:{tickSize:.25,tickValue:.5}};
 applyReadOnlyAccountOverlay(chart,book,series,'right',['currency'],()=>'$4.00');
 assert.equal(capture.locked,true);assert.deepEqual(capture.config.lineButtons,readOnlyButtons);
 assert.ok(Object.values(capture.config.lineButtons).every(v=>v===false));
 assert.equal(capture.positions[0].pointValue,2);
 assert.equal(capture.config.positionLabel({side:'buy'}),'Long $4.00');
 applyReadOnlyAccountOverlay(chart,{...book,fresh:false},series,'right',[],()=>assert.fail('stale pnl'));
 assert.equal(capture.config.positionLabel({side:'buy'}),'Long · last known');
 applyReadOnlyAccountOverlay(chart,null,series,'right',[],()=>{});
 assert.deepEqual(capture.positions,[]);assert.deepEqual(capture.orders,[]);
});
test('demo fixture has visible price levels across MNQ and MGC and external changes reconcile',async()=>{
 const {createDemoAccountReader}=require('./liveAccounts');
 const {createDemoMarket}=require('./demoMarketData');
 const reader=createDemoAccountReader(()=>42);
 const before=await reader.snapshot('RR-DEMO-PRACTICE');
 const mnq=createDemoMarket('MNQ',60000).snapshot().bars.at(-1).close;
 const mgc=createDemoMarket('MGC',60000).snapshot().bars.at(-1).close;
 assert.equal(before.positions[0].contractId,'RR-DEMO:MNQ');
 assert.ok(Math.abs(before.positions[0].averagePrice-mnq)<10);
 assert.ok(Math.abs(before.orders.find(o=>o.contractId==='RR-DEMO:MGC').limitPrice-mgc)<5);
 reader.simulate();
 const after=await reader.snapshot('RR-DEMO-PRACTICE');
 assert.equal(after.positions.length,0);assert.equal(after.orders.length,1);assert.equal(after.orders[0].side,'Buy');
});

test('Demo pending lines stay draggable on price-only updates, real provider remains locked',()=>{
 const s={...state,accounts:[{id:'RR-DEMO-PRACTICE'}],selected:'RR-DEMO-PRACTICE',snapshot:{accountId:'RR-DEMO-PRACTICE',positions:[],orders:[o('CON.MGC',3,{type:1,limitPrice:110,intent:'reduce'})]}};
 const book=project(s,{demo:true}).bySymbol.MGCZ6;
 let orders=[],positions=[],writes=0,locked=true;
 const chart={setFeatures(){},setTradingLocked:v=>locked=v,setTradingConfig(){},getOrders:()=>orders,getPositions:()=>positions,setOrders:v=>{orders=v;writes++;},setPositions:v=>{positions=v;writes++;}};
 const series={status:'Connected',price:100,contract:{tickSize:.1,tickValue:1}};
 applyReadOnlyAccountOverlay(chart,book,series,'right',[],()=> '');
 assert.equal(locked,false);assert.equal(orders[0].draggable,true);
 const previous=writes;applyReadOnlyAccountOverlay(chart,book,{...series,price:101},'right',[],()=> '');
 assert.equal(writes,previous);
 const real=project(s,{demo:false}).bySymbol.MGCZ6;
 applyReadOnlyAccountOverlay(chart,real,series,'right',[],()=> '');
 assert.equal(locked,true);assert.equal(orders[0].draggable,false);
});

test('provider position line uses the same theme profit, loss and break-even colors as replay without allowing execution',()=>{
 const capture={},chart={setFeatures(){},setTradingLocked:v=>capture.locked=v,setTradingConfig:v=>capture.config=v,setOrders(){},setPositions(){}};
 const colors={positive:'#123456',negative:'#654321',info:'#abcdef'};
 const book=project().bySymbol.MNQZ6;
 const series={status:'Connected',price:101,contract:{tickSize:.25,tickValue:.5}};
 const apply=(b,s)=>{applyReadOnlyAccountOverlay(chart,b,s,'right',[],()=>'',colors);assert.equal(capture.locked,true);return capture.config.positionColors.entry;};
 assert.equal(apply(book,series),colors.positive);
 assert.equal(apply(book,{...series,price:99}),colors.negative);
 assert.equal(apply(book,{...series,price:100}),colors.info);
 const short={...book,positions:[{...book.positions[0],side:'sell'}]};
 assert.equal(apply(short,series),colors.negative);
 assert.equal(apply(short,{...series,price:99}),colors.positive);
 assert.equal(apply({...book,fresh:false},series),colors.info);
 assert.equal(apply(book,{...series,status:'WebSocket · waiting for market data'}),colors.info);
 assert.equal(apply({...book,positions:[...book.positions,...book.positions]},series),colors.info);
});

test('provider exit candidates show entry-relative projected P/L and risk/profit colors without claiming a bracket',()=>{
 const {formatTradingAmounts}=require('./replayTradingDisplay');
 const capture={},chart={setFeatures(){},setTradingLocked:v=>capture.locked=v,setTradingConfig:v=>capture.config=v,setOrders:v=>capture.orders=v,setPositions(){}};
 const colors={positive:'#123456',negative:'#654321',info:'#abcdef'};
 const s={...state,snapshot:{accountId:7,positions:[{...p('CON.MGC'),side:'Short',size:5,averagePrice:3804.6}],orders:[o('CON.MGC',2,{side:'Buy',size:5,stopPrice:3812.7}),o('CON.MGC',3,{side:'Buy',size:2,type:1,limitPrice:3796.5}),o('CON.MGC',4,{side:'Sell',size:1,stopPrice:3790}),o('CON.MGC',5,{side:'Buy',size:6,stopPrice:3815})]}};
 const book=project(s).bySymbol.MGCZ6;
 const series={status:'Connected',price:3805.3,contract:{id:'CON.MGC',tickSize:.1,tickValue:1}};
 const apply=(b=book,v=series)=>applyReadOnlyAccountOverlay(chart,b,v,'left',['currency','ticks'],formatTradingAmounts,colors);
 apply();
 const [sl,tp,entry,reversal]=capture.orders;
 assert.equal(capture.config.orderDetailLabel(sl,sl.price),'SL · If exit -$405.00 · -81 ticks');
 assert.equal(capture.config.orderColor(sl,sl.price),colors.negative);
 assert.equal(capture.config.orderDetailLabel(tp,tp.price),'TP · If exit +$162.00 · +81 ticks');
 assert.equal(capture.config.orderColor(tp,tp.price),colors.positive);
 assert.equal(sl.side,'buy');assert.equal(sl.label,undefined);
 assert.equal(capture.locked,true);assert.equal(sl.draggable,false);
 for(const o of [entry,reversal]){assert.equal(capture.config.orderColor(o,o.price),undefined);assert.equal(capture.config.orderDetailLabel(o,o.price),'');}
 apply({...book,practiceEditable:false},{...series,status:'WebSocket · waiting for market data'});assert.equal(capture.locked,true);assert.equal(capture.config.orderDetailLabel(sl,sl.price),'SL · If exit -$405.00 · -81 ticks');
 apply(book,{...series,price:3806});assert.equal(capture.config.orderDetailLabel(sl,sl.price),'SL · If exit -$405.00 · -81 ticks');
 apply({...book,fresh:false});assert.equal(capture.config.orderColor(sl,sl.price),undefined);assert.equal(capture.config.orderDetailLabel(sl,sl.price),'Last known');
 apply({...book,positions:[]});assert.equal(capture.config.orderColor(sl,sl.price),undefined);
 apply(book,{...series,contract:{...series.contract,id:'CON.OTHER'}});assert.equal(capture.config.orderColor(sl,sl.price),undefined);
});

test('Practice management exposes existing order drag/cancel and eligible position close; other books remain locked',()=>{
 let capture={};
 const chart={setFeatures(){},setTradingLocked:v=>capture.locked=v,setTradingConfig:v=>capture.config=v,setOrders:v=>capture.orders=v,setPositions:v=>capture.positions=v};
 const now=Date.parse('2026-12-09T16:00:00Z'),s={status:'WebSocket · first candle partial',price:101,market:{instrument:'MNQ'},contract:{id:'CON.MNQ',tickSize:.25,tickValue:.5},livePriceObservation:{contractId:'CON.MNQ',price:101,receivedAt:now,observedAt:now}};
 const book=project().bySymbol.MNQZ6;
 const editable={...book,practiceEditable:true,orders:book.orders.map(o=>({...o,draggable:true}))};
 applyReadOnlyAccountOverlay(chart,editable,s,'right',[],()=> '',undefined,now);
 assert.equal(capture.locked,false);assert.equal(capture.config.lineButtons.cancel,true);assert.equal(capture.config.lineButtons.close,false);assert.equal(capture.config.lineButtons.addStops,false);assert.equal(capture.orders[0].draggable,true);
 applyReadOnlyAccountOverlay(chart,{...editable,practiceProtectedClose:true},s,'right',[],()=> '',undefined,now);
 assert.equal(capture.config.lineButtons.close,true);assert.equal(capture.config.lineButtons.addStops,false);
 applyReadOnlyAccountOverlay(chart,{...editable,orders:[]},s,'right',[],()=> '',undefined,now);
 assert.equal(capture.config.lineButtons.close,true);
 applyReadOnlyAccountOverlay(chart,editable,{...s,contract:{...s.contract,id:'CON.MGC'}},'right',[],()=> '',undefined,now);
 assert.equal(capture.locked,true);
});

test('provider chart reports partially filled orders without projecting full original exit quantity',()=>{
 const capture={},chart={setFeatures(){},setTradingLocked(){},setTradingConfig:v=>capture.config=v,setOrders:v=>capture.orders=v,setPositions(){}};
 const s={...state,snapshot:{accountId:7,positions:[p('CON.MNQ')],orders:[o('CON.MNQ',2,{status:1,size:2,fillVolume:1})]}};
 const book=project(s).bySymbol.MNQZ6,series={status:'Connected',price:101,contract:{id:'CON.MNQ',tickSize:.25,tickValue:.5}};
 applyReadOnlyAccountOverlay(chart,book,series,'right',[],()=> 'incorrect full-order estimate');
 const order=capture.orders[0];assert.equal(order.meta.fillVolume,1);assert.equal(capture.config.orderDetailLabel(order,order.price),'Filled 1 / 2');assert.equal(capture.config.orderColor(order,order.price),undefined);
});

test('native quantity opt-in is stripped when Practice permissions or market freshness are lost',()=>{
 const capture={},chart={setFeatures(){},setTradingLocked:v=>capture.locked=v,setTradingConfig(){},setOrders:v=>capture.orders=v,setPositions(){}};
 const now=Date.parse('2026-12-09T16:00:00Z'),series={status:'Connected',price:101,market:{instrument:'MNQ'},contract:{id:'CON.MNQ',tickSize:.25,tickValue:.5},livePriceObservation:{contractId:'CON.MNQ',price:101,receivedAt:now,observedAt:now}};
 const book={...project().bySymbol.MNQZ6,positions:[],practiceEditable:true};book.orders=book.orders.map(o=>({...o,quantityEditable:true,draggable:true}));
 const apply=(b,v=series)=>applyReadOnlyAccountOverlay(chart,b,v,'right',[],()=>'',undefined,now);
 apply(book);assert.equal(capture.orders[0].quantityEditable,true);
 apply({...book,practiceEditable:false});assert.equal(capture.orders[0].quantityEditable,false);
 apply({...book,fresh:false});assert.equal(capture.orders[0].quantityEditable,false);
 apply(book,{...series,contract:{...series.contract,id:'CON.MGC'}});assert.equal(capture.orders[0].quantityEditable,false);
});

test('native aggregate presentation keeps chart and every mutation control locked',()=>{
 const capture={},chart={setFeatures(){},setTradingLocked:v=>capture.locked=v,setTradingConfig:v=>capture.config=v,setOrders:v=>capture.orders=v,setPositions(){}};
 const now=Date.parse('2026-12-09T16:00:00Z'),series={status:'Connected',price:101,market:{instrument:'MNQ'},contract:{id:'CON.MNQ',tickSize:.25,tickValue:.5},livePriceObservation:{contractId:'CON.MNQ',price:101,receivedAt:now,observedAt:now}};
 const book=project().bySymbol.MNQZ6;
 book.nativeUnitAggregate=true;book.practiceEditable=true;book.practiceProtectedClose=true;
 book.orders=[{...book.orders[0],id:'rr-native-display:7:CON.MNQ:target:440',type:'limit',price:99,draggable:true,quantityEditable:true,quantitySplitDraggable:true,meta:{nativeUnitAggregate:true,nativeRole:'TP',providerStatus:1,fillVolume:0}}];
 applyReadOnlyAccountOverlay(chart,book,series,'right',[],()=>'-1',undefined,now);
 assert.equal(capture.locked,true);assert.deepEqual(capture.config.lineButtons,readOnlyButtons);assert.equal(capture.orders[0].draggable,false);assert.equal(capture.orders[0].quantityEditable,false);assert.equal(capture.orders[0].quantitySplitDraggable,false);assert.equal(capture.config.orderDetailLabel(capture.orders[0],99),'TP · If exit -1');
});

test('native merge magnet is configured only for an editable matching contract, using its real tick size',()=>{
 const capture={},chart={setFeatures(){},setTradingLocked:v=>capture.locked=v,setTradingConfig:v=>capture.config=v,setOrders(){},setPositions(){}};
 const now=Date.parse('2026-12-09T16:00:00Z'),book={...project().bySymbol.MNQZ6,practiceEditable:true,nativeUnitAggregate:true,nativeUnitMoveEditable:true};
 for(const tickSize of [.1,.25]){
  const series={status:'Connected',price:101,market:{instrument:'MNQ'},contract:{id:'CON.MNQ',tickSize,tickValue:.5},livePriceObservation:{contractId:'CON.MNQ',price:101,receivedAt:now,observedAt:now}};
  const apply=(b,s=series)=>applyReadOnlyAccountOverlay(chart,b,s,'left',[],()=>'',undefined,now);
  apply(book);assert.equal(capture.config.orderMergeTickSize,tickSize);
  apply({...book,nativeUnitMoveEditable:false});assert.equal(capture.config.orderMergeTickSize,undefined);
  apply(book,{...series,contract:{...series.contract,id:'CON.MGC'}});assert.equal(capture.config.orderMergeTickSize,undefined);
  apply(null);assert.equal(capture.config.orderMergeTickSize,undefined);
 }
});

test('verified compact position renders TP and SL handles through the actual chart adapter, but never enables them in read-only scope',()=>{
 const {aggregateNativeUnitOrders,enableNativeUnitDrag,compactNativeUnitOrders,compactPositionMoveIntent}=require('./liveNativeUnitOverlays');
 const now=Date.parse('2026-12-09T16:00:00Z'),contractId='CON.MGC',accountId=7;
 const snapshot={accountId,orderCoverage:'complete',positions:[{id:77,contractId,side:'Short',size:1,averagePrice:3640}],orders:[{id:11,contractId,side:'Buy',size:1,type:4,status:1,fillVolume:0,parentOrderId:10,stopPrice:4640},{id:12,contractId,side:'Buy',size:1,type:1,status:1,fillVolume:0,parentOrderId:10,linkedOrderId:11,limitPrice:2640}]};
 const projected=project({...state,snapshot}).bySymbol.MGCZ6;
 const native=aggregateNativeUnitOrders({book:projected,snapshot,accountId,tickSize:.1});assert.ok(native);
 const record={accountId,contractId,positionId:77,parentId:10,stopId:11,stopPrice:4640,targetId:12,targetPrice:2640};
 const compact=compactNativeUnitOrders(enableNativeUnitDrag(native,true),[record],3640);
 const capture={},chart={setFeatures(){},setTradingLocked:v=>capture.locked=v,setTradingConfig:v=>capture.config=v,setOrders:v=>capture.orders=v,setPositions:v=>capture.positions=v};
 const series={status:'Connected',price:3640,market:{instrument:'MGC'},contract:{id:contractId,tickSize:.1,tickValue:1},livePriceObservation:{contractId,price:3640,receivedAt:now,observedAt:now}};
 const apply=(b,v=series)=>applyReadOnlyAccountOverlay(chart,b,v,'right',[],()=>'',undefined,now);
 apply(compact);assert.equal(capture.locked,false);assert.equal(capture.config.lineButtons.addStops,true);assert.equal(capture.config.lineButtons.close,true);assert.equal(capture.config.lineButtons.removeStops,false);assert.equal(capture.orders.length,0);assert.equal(capture.positions[0].stopLoss,undefined);assert.equal(capture.positions[0].takeProfit,undefined);
 for(const [field,price,kind,original] of [['takeProfit',3630,'target',2640],['stopLoss',3650,'stop',4640]]){
  const intent=compactPositionMoveIntent(compact,{positionId:capture.positions[0].id,[field]:price},3640);assert.equal(intent.exitKind,kind);assert.equal(intent.previousPrice,original);assert.equal(intent.price,price);assert.equal(intent.moveQuantity,1);
 }
 apply({...compact,practiceEditable:false});assert.equal(capture.locked,true);assert.equal(capture.config.lineButtons.addStops,false);
 apply(compact,{...series,contract:{...series.contract,id:'OTHER'}});assert.equal(capture.locked,true);assert.equal(capture.config.lineButtons.addStops,false);
 assert.equal(snapshot.orders.length,2);
});

test('enabled ordinary MGC native aggregate exposes position X but not child cancel or extra stops',()=>{
 const {aggregateNativeUnitOrders,enableNativeUnitDrag}=require('./liveNativeUnitOverlays');
 const now=Date.parse('2026-12-09T16:00:00Z'),contractId='CON.F.US.MGC.G27',accountId=7;
 const market={key:contractId,displaySymbol:'MGCG7'};
 const capture={},chart={setFeatures(){},setTradingLocked:v=>capture.locked=v,setTradingConfig:v=>capture.config=v,setOrders(){},setPositions(){}};
 const series={status:'Connected',price:3640,market:{instrument:'MGC'},contract:{id:contractId,tickSize:.1,tickValue:1},livePriceObservation:{contractId,price:3640,receivedAt:now,observedAt:now}};
 for(const qty of [1,2,3]){
  const snapshot={accountId,orderCoverage:'complete',positions:[{id:77,contractId,side:'Long',size:qty,averagePrice:3640}],orders:Array.from({length:qty},(_,i)=>[{id:11+i*10,contractId,side:'Sell',size:1,type:4,status:1,fillVolume:0,parentOrderId:10+i*10,stopPrice:3620},{id:12+i*10,contractId,side:'Sell',size:1,type:1,status:1,fillVolume:0,parentOrderId:10+i*10,linkedOrderId:11+i*10,limitPrice:3660}]).flat()};
  const projected=projectLiveAccountOverlays({active:true,state:{selected:'7',accounts:[{id:7}],snapshot,sync:'current',stream:'connected'},markets:[market]}).bySymbol.MGCG7;
  const book=enableNativeUnitDrag(aggregateNativeUnitOrders({book:projected,snapshot,accountId,tickSize:.1}),true);assert.ok(book);
  const apply=(b,s=series)=>applyReadOnlyAccountOverlay(chart,b,s,'right',[],()=>'',undefined,now);
  apply(book);assert.equal(capture.locked,false);assert.deepEqual(capture.config.lineButtons,{...readOnlyButtons,close:qty<=2});
  apply({...book,fresh:false});assert.equal(capture.locked,true);assert.deepEqual(capture.config.lineButtons,readOnlyButtons);
  apply(book,{...series,contract:{...series.contract,id:'OTHER'}});assert.equal(capture.locked,true);assert.deepEqual(capture.config.lineButtons,readOnlyButtons);
 }
});

test('Dynamic OCO lines offer the slide with the ticket amounts; other books do not',()=>{
 const {bracketBook}=require('./practiceBracketDisplay');
 const now=Date.parse('2026-12-09T16:00:00Z'),contractId='CON.F.US.MGC.G27',capture={},chart={setFeatures(){},setTradingLocked:v=>capture.locked=v,setTradingConfig:v=>capture.config=v,setOrders:v=>capture.orders=v,setPositions(){}};
 const series={status:'Connected',price:3640,market:{instrument:'MGC'},contract:{id:contractId,tickSize:.1,tickValue:1},livePriceObservation:{contractId,price:3640,receivedAt:now,observedAt:now}};
 const exit=(id,type,price,quantity)=>({id,side:'sell',type,price,quantity,draggable:true,meta:{providerStatus:1,parentOrderId:null,fillVolume:0}});
 const raw={contractId,fresh:true,practiceEditable:true,positions:[{id:'p',side:'buy',entryPrice:3640,quantity:12}],orders:[exit('S','stop',3630,12),exit('T','limit',3650,12),exit('t','limit',3645,2)]};
 const apply=b=>applyReadOnlyAccountOverlay(chart,b,series,'right',[],()=>'',undefined,now);
 const book=bracketBook(raw,.1);apply({...book,splitPresets:[1,4]});
 assert.equal(capture.locked,false);assert.deepEqual(capture.config.quantityPicker,{presets:[1,4]});assert.equal(capture.config.lineButtons.close,true);assert.equal(capture.config.orderMergeTickSize,.1);
 const [t,T]=['t','T'].map(id=>capture.orders.find(o=>o.id===id)),S=capture.orders.find(o=>o.id==='S');assert.equal(T.quantity,10);
 assert.equal(capture.config.orderMergeAllowed(t,T,1),true);assert.equal(capture.config.orderMergeAllowed(t,S,1),false);
 apply(raw);assert.equal(capture.config.quantityPicker,undefined);assert.equal(capture.config.orderMergeTickSize,undefined);
});
