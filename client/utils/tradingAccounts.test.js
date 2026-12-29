const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {setTradingAccounts,mayTrade,marketOf,tenthsOf,contractsWithin,accountBook,largestTenths,createEntryCheck}=require('./tradingAccounts');
const {practiceEligibility}=require('./projectxPracticeExecution');
const {ticketSettings,restoredLiveTicket}=require('./orderTicketPreferences');
const {topstep,accountId:fakeAccount}=require('./testing/fakeTopstep');
const MGC='CON.F.US.MGC.G27',GC='CON.F.US.GCE.G27',MNQ='CON.F.US.MNQ.H27',NQ='CON.F.US.ENQ.H27',ES='CON.F.US.EP.H27',SIL='CON.F.US.SIL.H27',MBT='CON.F.US.MBT.F27',CL='CON.F.US.CLE.G27';
const xfa={id:2,name:'EXPRESS-V2-1',canTrade:true,isVisible:true,simulated:true};
const position=(contractId,type,size)=>({id:1,contractId,type,size,averagePrice:1});
const order=(id,contractId,side,size,more={})=>({id,contractId,side,size,type:1,status:1,fillVolume:0,...more});

test('an account is traded only when the server says so, and only under the same name',()=>{
 setTradingAccounts('c',[]);assert.equal(practiceEligibility([xfa],2),false);
 for(const bad of [{tradingEnabled:false,maxMinis:2},{tradingEnabled:'yes',maxMinis:2},{tradingEnabled:true,maxMinis:null},{tradingEnabled:true}]){setTradingAccounts('c',[{...xfa,...bad}]);assert.equal(practiceEligibility([xfa],2),false);}
 setTradingAccounts('c',[{...xfa,tradingEnabled:true,maxMinis:2}]);assert.equal(practiceEligibility([xfa],2),true);
 for(const change of [{name:'EXPRESS-V2-9'},{simulated:false},{simulated:undefined},{canTrade:false},{isVisible:false},{id:3}])assert.equal(practiceEligibility([{...xfa,...change}],change.id??2),false,JSON.stringify(change));
 setTradingAccounts('c',[{...xfa,tradingEnabled:true,maxMinis:null,accountSize:'50k'}]);assert.equal(mayTrade(xfa),true);setTradingAccounts('c',[{...xfa,tradingEnabled:true,maxMinis:null,accountSize:'60k'}]);assert.equal(mayTrade(xfa),false);
 setTradingAccounts('c',[{...xfa,tradingEnabled:true,maxMinis:2}]);setTradingAccounts('other',[]);assert.equal(mayTrade(xfa),true);setTradingAccounts('c',[]);assert.equal(mayTrade(xfa),false);
 assert.equal(mayTrade({id:1,name:'PRAC-V2-1'}),true);assert.equal(mayTrade({}),false);
});
test('sizes in minis: micros, Micro Silver and Micro Bitcoin',()=>{
 assert.deepEqual([MGC,GC,SIL,MBT].map(c=>contractsWithin(2,c)),[20,2,10,2]);assert.equal(contractsWithin(.5,GC),0);
 assert.deepEqual([.1,2.5,150].map(tenthsOf),[1,25,1500]);for(const v of [0,-1,.05,150.1,NaN,null,'2'])assert.equal(tenthsOf(v),null);
 assert.deepEqual([marketOf(MGC),marketOf(MNQ),marketOf(NQ),marketOf(ES),marketOf(CL)],['GC','NQ','NQ','ES','CL']);
});
test('exits do not count as size; waiting entries do, in every market',()=>{
 const book=accountBook({positions:[position(MGC,1,5)],orders:[order(1,MGC,1,5),order(2,MGC,1,5,{type:4}),order(3,MGC,1,2,{customTag:'rrp-in-1'}),order(4,MGC,0,3,{customTag:'rrp-en-1'}),order(5,MNQ,0,4),order(6,MNQ,1,4),order(7,MNQ,1,1,{parentOrderId:9})]});
 assert.equal(largestTenths(book),5+3+4);
 // RR's own waiting sell stop is an entry even while a long position is open.
 assert.equal(accountBook({positions:[{contractId:MGC,side:'Long',size:5}],orders:[{id:8,contractId:MGC,side:'Sell',size:2}]},new Set([8])).entries.length,1);
});
const setup=({others=[],fresh,limit=2,age=0}={})=>{
 const reads=[],now=1e6;
 const snapshot={accountReceivedAt:now-age,accounts:[{id:2,name:'EXPRESS-V2-1'},{id:9,name:'PRAC-V2-1'},...others.map(o=>({id:o.id,name:o.name??'50KTC-'+o.id,displayName:o.label}))],snapshots:[{accountId:9,positions:[{contractId:MGC,side:'Short',size:1}],orders:[]},...others.filter(o=>o.row).map(o=>({accountId:o.id,...o.row}))]};
 return {reads,check:createEntryCheck({accountId:2,contractId:MGC,getLimit:()=>limit===null?null:{minis:limit,source:'own',known:true},getSnapshot:()=>snapshot,readBook:async id=>{reads.push(id);const b=fresh?.[id];if(!b)throw Error('read');return b;},now:()=>now})};
};
const flat={positions:[],orders:[]};
test('the size limit counts the new order with everything else, and is exact at the limit',async()=>{
 const {check}=setup();
 assert.equal(await check({book:flat,direction:'long',quantity:20}),null);
 assert.match(await check({book:flat,direction:'long',quantity:21}),/2\.1 minis.*own limit is 2\. Nothing was sent/);
 assert.match(await check({book:{positions:[position(GC,1,1)],orders:[order(1,MNQ,0,6)]},direction:'long',quantity:5}),/2\.1 minis/);
 // Under the limit both ways: a waiting buy and sell in one market cancel out.
 assert.equal(await check({book:{positions:[],orders:[order(1,MGC,1,20)]},direction:'long',quantity:20}),null);
 assert.match(await setup({limit:null}).check({book:flat,direction:'long',quantity:1}),/Choose the account size first/);
});
test('opposite positions and waiting orders in the same market are stopped, other markets and Practice are not',async()=>{
 const short={positions:[position(GC,2,1)],orders:[]},row={positions:[{contractId:GC,side:'Short',size:1}],orders:[]};
 const a=setup({others:[{id:5,label:'XFA 2',row}],fresh:{5:short}});
 assert.match(await a.check({book:flat,direction:'long',quantity:1}),/You are short GC in XFA 2\. Topstep does not allow opposite positions/);
 assert.deepEqual(a.reads,[5]);assert.equal(await a.check({book:flat,direction:'short',quantity:1}),null);
 const b=setup({others:[{id:5,label:'XFA 2',row:{positions:[],orders:[{id:1,contractId:MGC,side:'Sell',size:1}]}}],fresh:{5:{positions:[],orders:[order(1,MGC,1,1)]}}});
 assert.match(await b.check({book:flat,direction:'long',quantity:1}),/A sell order for MGC is waiting in XFA 2/);
 const c=setup({others:[{id:5,row:{positions:[{contractId:CL,side:'Short',size:1}],orders:[]}}]});
 assert.equal(await c.check({book:flat,direction:'long',quantity:1}),null);assert.deepEqual(c.reads,[]);
 // Its SL and TP do not make a long account look short.
 const d=setup({others:[{id:5,row:{positions:[{contractId:MGC,side:'Long',size:2}],orders:[{id:1,contractId:MGC,side:'Sell',size:2},{id:2,contractId:MGC,side:'Sell',size:2}]}}]});
 assert.equal(await d.check({book:flat,direction:'long',quantity:1}),null);
});
test('missing or old data of another account is read again; if that fails nothing is sent',async()=>{
 const row={positions:[],orders:[]};
 for(const options of [{others:[{id:5}]},{others:[{id:5,row:{...row,error:'x'}}]},{others:[{id:5,row}],age:60000}]){
  const ok=setup({...options,fresh:{5:flat}});assert.equal(await ok.check({book:flat,direction:'long',quantity:1}),null);assert.deepEqual(ok.reads,[5]);
  assert.match(await setup(options).check({book:flat,direction:'long',quantity:1}),/could not check your other accounts/);
 }
 // A conflict that is already over does not stop the entry.
 assert.equal(await setup({others:[{id:5,row:{positions:[{contractId:MGC,side:'Short',size:1}],orders:[]}}],fresh:{5:flat}}).check({book:flat,direction:'long',quantity:1}),null);
});
test('the order engine asks before every entry, and never before an exit',async()=>{
 const {createBracketTrading}=require('./practiceBracketTrading');
 let problem='No.',asked=[];
 const t=topstep(),stored=[],engine=createBracketTrading({io:t.io,contractId:MGC,tickSize:.1,mark:t.mark,delay:t.delay,clock:t.clock,plans:{load:async()=>stored,save:async p=>{stored.push(p);},remove:async()=>{}},allowSplit:false,entryCheck:async v=>{asked.push([v.direction,v.quantity,v.book.positions.length]);return problem;}});
 const market={direction:'long',quantity:2,seen:null,stopTicks:50,targetTicks:50},limit={direction:'long',type:'limit',price:3640,quantity:1,seen:null};
 for(const o of [await engine.enter(market),await engine.placeWaiting(limit)])assert.deepEqual([o.status,o.message,o.code],['blocked','No.','account-rule']);
 assert.deepEqual([t.sent.length,stored.length],[0,0],'nothing sent and no plan saved');assert.deepEqual(asked,[['long',2,0],['long',1,0]]);
 problem=null;assert.equal((await engine.enter(market)).status,'done');problem='No.';asked=[];
 const seen={side:'long',size:2},n=t.sent.length;
 // Split lines wait for the position monitor; the whole line still moves.
 const split=await engine.setLine({kind:'stop',quantity:1,price:3641});assert.equal(split.code,'no-split');assert.equal(t.sent.length,n);
 assert.equal((await engine.setLine({kind:'stop',price:3641})).status,'done');
 assert.equal((await engine.reduce({quantity:1,seen})).status,'done');assert.equal((await engine.reduce({quantity:1,seen:{side:'long',size:1}})).status,'done');
 assert.equal(t.view().position,null);assert.deepEqual(asked,[]);
});
test('a Combine or XFA starts at one contract and keeps its own ticket values',()=>{
 const settings={presets:[1,2,3,4,5],live:{MGC:{quantity:10}},liveAccounts:{2:{MGC:{quantity:3}}}};
 assert.equal(restoredLiveTicket(ticketSettings(settings,null),'MGC',20).quantity,10);
 assert.equal(restoredLiveTicket(ticketSettings(settings,2),'MGC',20).quantity,3);
 assert.equal(restoredLiveTicket(ticketSettings(settings,5),'MGC',20).quantity,1);assert.deepEqual(restoredLiveTicket(ticketSettings(settings,5),'MGC',20).presets,[1,2,3,4,5]);
});
test('test tools and the older order path stay Practice only',()=>{
 const ticket=readFileSync(join(__dirname,'../components/pages/PracticeEntryTicket.jsx'),'utf8');
 assert.ok(ticket.includes('const developerTools=useDeveloperTools()&&practiceAccount;'));
 assert.ok(ticket.includes("async function runScenario(source){\n  if(!practiceAccount)return;"));
 assert.ok(ticket.includes("if(route==='Order/place')throw Error('This order type is only available in Practice accounts."));
 assert.ok(ticket.includes('entryCheck,allowSplit:practiceAccount'));
});
