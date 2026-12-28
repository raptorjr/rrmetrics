const {test}=require('node:test');
const assert=require('node:assert/strict');
const {liveTodayStatistics,liveAccountSummary}=require('./liveAccountStatistics');
const time=Date.parse('2026-12-07T16:00:00Z'),risk={net:-17.6,day:'2026-12-07'};
const leg=(id,profitAndLoss)=>({id,profitAndLoss,creationTimestamp:new Date(time).toISOString()});
const legs=[leg(1,100),leg(2,-80)];
const history={grouped:{incomplete:false},trades:legs};
const rows=[{exitTime:time/1000,pnl:95,fills:[{raw:legs[0]}]},{exitTime:time/1000,pnl:-90,fills:[{raw:legs[1]}]}];
test('current trading-day closed trade statistics use verified net round trips while realized P/L stays provider-based',()=>{
 const result=liveTodayStatistics(risk,history,rows);
 assert.equal(result.total,2);assert.equal(result.wins,1);assert.equal(result.losses,1);assert.equal(result.winRate,50);
 assert.equal(result.profitFactor,95/90);assert.equal(result.netPnl,5);assert.equal(result.realizedPnl,-17.6);
 assert.equal(liveTodayStatistics(risk,history,rows.slice(0,1)),null);
 assert.equal(liveTodayStatistics(risk,{...history,grouped:{incomplete:true}},rows),null);
 assert.equal(liveTodayStatistics({...risk,net:null},history,rows),null);
 assert.equal(liveTodayStatistics({...risk,net:0},{grouped:{incomplete:false},trades:[]},[]).total,0);
});
test('flat fresh account has zero unrealized and known equity; open or stale positions remain unknown',()=>{
 const account={balance:150000},view={complete:true,positions:[]};
 assert.deepEqual(liveAccountSummary(account,view,true,risk),{balance:150000,realized:-17.6,equity:150000,unrealized:0});
 assert.equal(liveAccountSummary(account,{...view,positions:[{}]},true,risk).equity,null);
 assert.equal(liveAccountSummary(account,view,false,risk).unrealized,null);
 assert.equal(liveAccountSummary(account,{complete:false,positions:[]},true,risk).unrealized,null);
});

test('live views prefer current day, fall back to imported data and never add overlapping history',()=>{
 const {liveStatisticsViews}=require('./liveAccountStatistics');
 const day='2026-12-07',stored={day,scopes:{today:{total:4,realizedPnl:40},month:{total:20,realizedPnl:200},account:{total:100,realizedPnl:1000}}};
 let v=liveStatisticsViews(day,{total:5,realizedPnl:50},55,stored);assert.deepEqual(v.today,{total:5,realizedPnl:55});assert.equal(v.todaySource,'live');assert.equal(v.month.total,20);assert.equal(v.account.total,100);
 v=liveStatisticsViews(day,null,55,stored);assert.equal(v.today.total,4);assert.equal(v.today.realizedPnl,55);assert.equal(v.todaySource,'mixed');
 v=liveStatisticsViews(day,null,null,stored);assert.equal(v.todaySource,'imported');assert.equal(v.today.realizedPnl,40);
 v=liveStatisticsViews('2027-01-01',null,null,stored);assert.equal(v.today,null);assert.equal(v.month,null);assert.equal(v.account.total,100);
 v=liveStatisticsViews(day,null,0,{status:'unimported',scopes:null});assert.deepEqual(v.today,{realizedPnl:0});assert.equal(v.month,null);assert.equal(v.account,null);
});

const {mirrorView}=require('./liveMirrorView');
const {createStreamingChartSource}=require('./liveStreamingCharts');
const mgc={id:'CON.F.US.MGC.G27',name:'MGCG7',tickSize:.1,tickValue:1,activeContract:true};
const practice={id:17,balance:100000,currencyCode:'USD'};
const long={id:42,accountId:17,contractId:mgc.id,side:'Long',size:1,averagePrice:3683.7};
const selectedView=positions=>mirrorView({accounts:[practice],snapshots:[{accountId:17,positions,orders:[]}]},'17');

test('PNL-01 streams account P/L and equity from quotes and trades without refreshing the account or polling REST',{timeout:6000},async()=>{
 const view=selectedView([long]),controller=new AbortController(),requests=[];
 let now=Date.parse('2026-12-09T16:00:05Z'),publish,latest,connected;
 const seeded=new Promise(resolve=>{connected=resolve;});
 const source=createStreamingChartSource({
  signal:controller.signal,now:()=>now,onStatus:()=>{},onRevoked:()=>{},
  request:async action=>{
   requests.push(action);
   return action==='market-catalogue'?{contracts:[mgc]}:{contractId:mgc.id,receivedAt:now,requestedEndAt:now,
    bars:[{time:Math.floor(now/60000)*60-60,open:3680,high:3681,low:3679,close:3680,volume:3}]};
  },
  readEvents:async(ids,signal,batch)=>{
   publish=batch;
   batch({status:'connected',events:[{contractId:mgc.id,quote:{ms:now,price:3685.2},trades:[]}]});
   await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
  },
  onChange:data=>{
   latest=liveAccountSummary(practice,view,true,risk,data.series,now);
   if(data.series.MGCG7?.livePriceObservation)connected();
  }
 });
 try{
  await source.start();await seeded;
  const initial=requests.slice();
  assert.equal(latest.unrealized,15);
  for(const [price,pnl,trade] of [[3685.8,21,true],[3683.7,0,false],[3683.2,-5,true]]){
   now+=250;
   const tick={ms:now,price,volume:1};
   publish({events:[{contractId:mgc.id,quote:trade?null:tick,trades:trade?[tick]:[]}]});
   assert.deepEqual(latest,{balance:100000,realized:risk.net,unrealized:pnl,equity:100000+pnl});
  }
  assert.deepEqual(requests,initial);
  publish({status:'revoked',events:[],revoked:true});
  assert.equal(latest.unrealized,null);
  assert.equal(latest.equity,null);
 }finally{controller.abort();}
});

test('PNL-01 requires fresh exact delivery marks for the entire account and preserves fractional average prices',()=>{
 const other={...long,id:43,contractId:'CON.F.US.MNQ.H27',side:'Short',size:2,averagePrice:21000.125};
 const view=selectedView([long,other]);
 const seriesItem=(contract,price)=>({contract,livePriceObservation:{contractId:contract.id,price,receivedAt:time,observedAt:time}});
 const series={gold:seriesItem(mgc,3685.2),index:seriesItem({id:other.contractId,tickSize:.25,tickValue:.5},21001)};
 const summary=(data,at=time)=>liveAccountSummary(practice,view,true,risk,data,at);
 assert.equal(summary(series).unrealized,11.5);
 assert.equal(summary({gold:series.gold}).unrealized,null);
 assert.equal(summary(series,time+15001).equity,null);
 assert.equal(liveAccountSummary(practice,view,false,risk,series,time).unrealized,null);
 for(const bad of [{contractId:'CON.F.US.MGC.J27'},{observedAt:time-20000},{receivedAt:time-20000},{price:NaN}]){
  const gold={...series.gold,livePriceObservation:{...series.gold.livePriceObservation,...bad}};
  assert.equal(summary({...series,gold}).unrealized,null);
 }
 assert.equal(liveAccountSummary(practice,selectedView([{...long,accountId:99}]),true,risk,series,time).unrealized,null);
});

test('PNL-01 Live workspace forwards chart updates to the shared desktop and mobile account bar',()=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../components/pages/LiveMirrorWorkspace.jsx'),'utf8');
 assert.match(source,/onChange:setChartData/);
 assert.match(source,/const markSeries=.*chartData\.series/);
 assert.match(source,/const accountSummary=liveAccountSummary\(account,view,displayReady,displayRisk,markSeries,markTime\)/);
 assert.match(source,/const ready=!stale&&!!account&&!!rows\[0\]\?\.available/);
 assert.match(source,/const displayReady=ready\|\|\(!displayStale/);
 assert.match(source,/accountAge<=accountMaxAge\);\n \/\/ 30 s matches/);
 assert.match(source,/const accountMaxAge=accountMaxAgeMs\(snapshot,30000\)/);
 assert.match(source,/const accountProps=.*\.\.\.accountSummary/);
 assert.match(source,/<ReplayAccountPanel \{\.\.\.accountProps\} part=\{mobile\?"summary":"all"\}/);
});
