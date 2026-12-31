// The real Live workspace and Practice ticket at phone size, with an offline
// TopstepX in the page. See waiting-entries-preview.cjs.
require('../client/styles/globals.css');
const React=require('react'),{createRoot}=require('react-dom/client');
const LiveMirrorWorkspace=require('../client/components/pages/LiveMirrorWorkspace');
const {ConfirmationProvider}=require('../client/components/shared/AppModal');
const {ChartWidgetGrid}=require('@tradecanvas/chart/widget');
const widgetsOf=ChartWidgetGrid.prototype.getWidgets;
ChartWidgetGrid.prototype.getWidgets=function(...a){window.chart=()=>widgetsOf.call(this)[0]?.getChart();return widgetsOf.apply(this,a);};
const contractId='CON.F.US.MGC.G27',tick=.1,r=v=>Number((Math.round(v/tick)*tick).toPrecision(14));
const now=()=>new Date().toISOString();
const T=window.T={mark:3642.4,orders:[],position:null,ended:new Map(),next:100,sent:[],prefs:{live:{MGC:{bracketEntry:{enabled:true,stopTicks:40,targetTicks:null},quantity:2}}},misses:[]};
// ?xfa: the selected account is an XFA with trading turned on, beside a second one.
const XFA=location.search.includes('xfa');if(XFA)T.prefs.live.MGC.quantity=10;T.other=null;T.otherReads=0;T.trading={enabled:!location.search.includes('off'),maxMinis:null,accountSize:'50k'};T.balance=1700;T.pnl=0;
const NAME=XFA?'EXPRESS-V2-1':'PRAC-V2-1-1';
const listeners=new Set();const changed=()=>{for(const f of listeners)f();};
const sign=()=>T.position.type===1?1:-1;
function trade(side,size,price){const n=(T.position?sign()*T.position.size:0)+(side===0?1:-1)*size,opened=!T.position||n!==0&&Math.sign(n)!==sign();
 if(!n){T.position=null;T.orders=T.orders.filter(o=>o.customTag);return;}
 if(opened){T.position=null;T.orders=T.orders.filter(o=>o.customTag);}
 T.position={id:5,accountId:7,contractId,creationTimestamp:now(),type:n>0?1:2,size:Math.abs(n),averagePrice:T.position?.averagePrice??price};
 if(opened)for(const type of [4,1]){const d=500/T.position.size*tick*(type===4?-1:1)*sign();T.orders.push(row({type,side:n>0?1:0,size:Math.abs(n),[type===4?'stopPrice':'limitPrice']:r(T.position.averagePrice+d)}));}
 T.orders=T.orders.map(o=>o.customTag?o:{...o,size:T.position.size});}
const row=o=>({id:T.next++,accountId:7,contractId,symbolId:'F.US.MGC',creationTimestamp:now(),updateTimestamp:now(),status:1,limitPrice:null,stopPrice:null,trailPrice:null,filledPrice:null,fillVolume:0,customTag:null,parentOrderId:null,linkedOrderId:null,...o});
T.fill=i=>{const o=T.orders.filter(o=>/^rrp-en/.test(o.customTag??''))[i];T.orders=T.orders.filter(x=>x!==o);T.ended.set(o.id,{...o,status:2,fillVolume:o.size,updateTimestamp:now()});T.mark=o.limitPrice??o.stopPrice;trade(o.side,o.size,T.mark);changed();};
T.stopOut=()=>{trade(T.position.type===1?1:0,T.position.size,T.mark);changed();};
const api={'Auth/loginKey':()=>({token:'t'}),'Account/search':()=>({accounts:[{id:7,name:NAME,balance:50000,canTrade:true,isVisible:true,simulated:true}]}),
 'Contract/searchById':()=>({contract:{id:contractId,name:'MGCG7',description:'Micro Gold',tickSize:.1,tickValue:1,activeContract:true,symbolId:'F.US.MGC'}}),
 'Order/v2/query':b=>b?.filter?.accountId===8?(T.otherReads++,{orders:[],totalCount:0}):({orders:T.orders,totalCount:T.orders.length}),'Order/searchOpen':()=>({orders:T.orders}),'Position/searchOpen':b=>b?.accountId===8?{positions:T.other?[{id:9,accountId:8,contractId:'CON.F.US.GCE.G27',type:T.other==='short'?2:1,size:1,averagePrice:3642}]:[]}:({positions:T.position?[T.position]:[]}),
 'Order/searchById':b=>({order:T.ended.get(b.orderId)??T.orders.find(o=>o.id===b.orderId)}),'Trade/search':()=>({trades:[]}),
 'Order/place':b=>{if(b.type===2){trade(b.side,b.size,T.mark);return {orderId:T.next++};}const o=row({...b,...(b.type>5?{limitPrice:r(T.mark+(b.side===0?-.2:.2))}:{})});T.orders.push(o);return {orderId:o.id};},
 'Order/modify':b=>{T.orders=T.orders.map(o=>o.id===b.orderId?{...o,...(b.size!=null?{size:b.size}:{}),...(b.stopPrice!=null?{stopPrice:b.stopPrice}:{}),...(b.limitPrice!=null?{limitPrice:b.limitPrice}:{}),updateTimestamp:now()}:o);return {};},
 'Order/cancel':b=>{const o=T.orders.find(o=>o.id===b.orderId);T.orders=T.orders.filter(x=>x!==o);if(o)T.ended.set(o.id,{...o,status:3});return {};},
 'Position/closeContract':()=>{if(T.position)trade(T.position.type===1?1:0,T.position.size,T.mark);return {};},'Position/partialCloseContract':b=>{trade(T.position.type===1?1:0,b.size,T.mark);return {};}};
T.watching=[];T.refresh=()=>changed();
if(location.search==='?watching')window.pushManager={getSubscription:async()=>({endpoint:'https://push.example/phone'})};
window.fetch=async(url,init={})=>{const u=new URL(url,location.href),body=init.body?JSON.parse(init.body):null,json=(v,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{'Content-Type':'application/json'}});
 const route=Object.keys(api).find(k=>u.pathname.endsWith('/'+k));
 if(route&&u.origin!==location.origin){await new Promise(f=>setTimeout(f,/place/.test(route)&&T.slowPlace||60));if(/place/.test(route)&&T.refuse){T.refuse=false;T.sent.push([route,body]);return json({success:false,errorCode:2,errorMessage:'no'});}const v=api[route](body);if(/place|modify|cancel|close/i.test(route)){T.sent.push([route,body]);setTimeout(changed,80);}return json(structuredClone({success:true,errorCode:0,errorMessage:null,...v}));}
 if(u.pathname==='/api/live/device-credentials')return json({username:'u',apiKey:'k',tradingExpiresAt:Date.now()+36e5});
 if(u.pathname==='/api/live/trading-authorization')return json({tradingExpiresAt:Date.now()+36e5});
 if(u.pathname==='/api/backtesting/order-ticket-preferences'){if(body?.draft&&body.accountId){T.prefs.liveAccounts??={};const a=T.prefs.liveAccounts[body.accountId]??={};a[body.instrument]={...a[body.instrument],...body.draft};}if(body?.waitingEntry)T.prefs.waitingEntries=[...(T.prefs.waitingEntries??[]).filter(p=>p.tag!==body.waitingEntry.tag),body.waitingEntry];if(body?.removeWaitingEntry)T.prefs.waitingEntries=T.prefs.waitingEntries.filter(p=>p.tag!==body.removeWaitingEntry);return json({settings:structuredClone(T.prefs)});}
 if(u.pathname==='/api/live/practice-reservation'){
  // As the server does it, on a slow phone line: a status answer can cross an order.
  await new Promise(f=>setTimeout(f,body.action==='status'?500:80));
  const own=T.lock===body.nonce;
  if(body.action==='reserve'){if(T.lock&&!own)return json({ok:false,busy:true,owned:false},409);T.lock=body.nonce;return json({ok:true,busy:true,owned:true});}
  if(body.action==='release'){if(T.lock&&!own)return json({ok:false,busy:true,owned:false},409);T.lock=null;return json({ok:true,busy:false,owned:false});}
  const answer={ok:true,busy:!!T.lock,owned:!!T.lock&&own};await new Promise(f=>setTimeout(f,500));return json(answer);}
 if(u.pathname.startsWith('/api/backtesting/live-layout/'))return json({layout:null});
 if(u.pathname==='/api/backtesting/indicator-preferences')return json({preferences:{}});
 if(u.pathname==='/api/backtesting/chart-settings')return json({settings:null});
 if(u.pathname==='/api/position-monitor/watching'){T.watching.push(body);return json({needed:true});}
 T.misses.push(u.pathname);return json({},404);};
const snap=()=>({accountReceivedAt:Date.now(),nextPollMs:10000,accounts:[{id:7,name:NAME,displayName:XFA?'$50k Express':'Practice',balance:50000,canTrade:true,practiceEligible:!XFA||T.trading.enabled,...(XFA?{tradingType:'xfa',tradingEnabled:T.trading.enabled,maxMinis:T.trading.maxMinis,accountSize:T.trading.accountSize,currencyCode:'USD',balance:T.balance}:{})},...(XFA?[{id:8,name:'EXPRESS-V2-2',displayName:'$150k Express',balance:150000,canTrade:true,tradingType:'xfa',tradingEnabled:false,maxMinis:null}]:[])],snapshots:[...(XFA?[{accountId:8,available:true,receivedAt:Date.now(),orderCoverage:'open-only',positions:T.other?[{id:9,contractId:'CON.F.US.GCE.G27',side:T.other==='short'?'Short':'Long',size:1,averagePrice:3642}]:[],orders:[]}]:[]),{accountId:7,available:true,receivedAt:Date.now(),orderCoverage:'complete',positions:T.position?[{id:5,contractId,side:T.position.type===1?'Long':'Short',size:T.position.size,averagePrice:T.position.averagePrice}]:[],orders:T.orders.map(o=>({...o,side:o.side===0?'Buy':'Sell'}))}],histories:XFA?[{accountId:7,error:null,truncated:false,startAt:Date.now()-864e5,endAt:Date.now(),receivedAt:Date.now(),trades:T.pnl?[{id:1,accountId:7,contractId,creationTimestamp:new Date(Date.now()-1000).toISOString(),price:3642,profitAndLoss:T.pnl,fees:0,commissions:0,side:0,size:1,voided:false,orderId:1}]:[]}]:[]});
const noop=()=>{};
require('../client/utils/developerTools').setDeveloperTools(location.search!=='?fit');
function App(){
 const [s,set]=React.useState(snap);React.useEffect(()=>{const f=()=>set(snap());listeners.add(f);const t=setInterval(f,4000);return()=>{listeners.delete(f);clearInterval(t);};},[]);
 const request=React.useCallback(async(action,body)=>{const end=Math.floor(Date.now()/60000)*60,bar=(time,i,n)=>{const p=i===n-1?(window.T.live?window.T.mark:3642.4):r(3642.4+Math.sin(i/6)*7),o=i?r(p-.8*Math.cos(i/6)):p;return {time,open:o,high:r(Math.max(o,p)+1.2),low:r(Math.min(o,p)-1.2),close:p,volume:10};};
  if(action==='market-catalogue')return {contracts:[{id:contractId,name:'MGC',description:'Micro Gold',tickSize:.1,tickValue:1,activeContract:true}]};
  if(action==='market-bars'){if(body.history)return {contractId,timeframe:body.history.timeframe,before:body.history.before,receivedAt:Date.now(),bars:[],searchedFrom:0,nextBefore:null};return {contractId,receivedAt:Date.now(),requestedEndAt:Date.now(),bars:Array.from({length:120},(_,i)=>bar(end-(119-i)*60,i,120))};}
  throw Error('no '+action);},[]);
 return <ConfirmationProvider><div style={{height:'100dvh',display:'flex',flexDirection:'column'}}><LiveMirrorWorkspace {...(FIT?{requestJournalHistory:FIT.read,journalStatistics:T.partial?{...FIT.statistics,status:'incomplete'}:FIT.statistics,journalStatisticsStatus:'ready',advisories:T.advisories}:{})} onTradingAccounts={()=>{T.opened=true;}} mobile={window.innerWidth<768} visible chartEnabled locked={false} connectionId="c1" requestMarket={request} accountGroups={XFA?[{id:'c1',label:'TopstepX',accounts:s.accounts.map(a=>({...a,selectionKey:'c1:'+a.id}))}]:[]} selected="7" selectedKey="c1:7" snapshot={s} refresh={changed} onAdvisory={noop} left={null} right={null}/></div></ConfirmationProvider>;
}
// ?fit: the sections below the ticket, with a journal of two trades today.
function fitProps(){
 const day=require('../client/utils/replayDailyStats').replayTradingDay(Date.now()/1000),at=m=>new Date(Date.now()-m*6e4).toISOString(),stats={total:2,winRate:50,realizedPnl:9,netPnl:9,profitFactor:4,grossProfit:12,grossLoss:3,wins:1,losses:1,breakeven:0};
 const leg=(id,side,price,pnl,m)=>({id,accountId:7,contractId,creationTimestamp:at(m),side,size:1,price,profitAndLoss:pnl,fees:.5,commissions:0,voided:false,orderId:id+50});
 const history=scope=>({status:'ready',scope,page:0,otherPage:0,total:2,otherTotal:0,lastImportedAt:at(1),trades:[leg(1,0,3640,null,30),leg(2,1,3641.3,13,25),leg(3,1,3641,null,20),leg(4,0,3641.2,-2,15)],
  grouped:{positions:[[1,2,1,3640,3641.3,30,25,13],[3,4,-1,3641,3641.2,20,15,-2]].map(([a,b,direction,enterPrice,exitPrice,from,to,pnl])=>({positionKey:'p'+a,accountId:7,contractId,direction,quantity:1,tradeIds:[a,b],enterPrice,exitPrice,enterTime:at(from),exitTime:at(to),grossPL:pnl,netPL:pnl-1,fees:1,commissions:0}))}});
 const statistics={status:'ready',day,lastImportedAt:at(1),scopes:{today:stats,month:stats,account:stats}};
 const read=async body=>{if(T.historyFails)throw Error('no');return history(body.scope);};
 return {statistics,read};
}
const FIT=location.search==='?fit'?fitProps():null;
createRoot(document.getElementById('root')).render(<App/>);
