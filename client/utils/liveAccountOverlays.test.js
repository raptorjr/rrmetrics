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
