// Fake TopstepX/ProjectX provider for the communication benchmark.
// Loopback only. Serves the read-only REST routes RR Metrics uses for Live
// account mirroring and charts, plus minimal JSON SignalR user and market
// hubs. Counts every request so a benchmark can compare provider usage
// between two commits. No order routes: an order call is counted and
// rejected, so the benchmark proves it never trades.
'use strict';
const http=require('node:http');
const {WebSocketServer}=require('ws');
const RS='\x1e';
const ACCOUNT={id:910001,name:'PRACTICE',balance:50000,canTrade:true,isVisible:true,simulated:true};
const CONTRACTS=[
 {id:'CON.F.US.MGC.G27',name:'MGCG7',description:'Micro Gold',tickSize:0.1,tickValue:1,activeContract:true,symbolId:'F.US.MGC'},
 {id:'CON.F.US.MNQ.H27',name:'MNQH7',description:'Micro Nasdaq',tickSize:0.25,tickValue:0.5,activeContract:true,symbolId:'F.US.MNQ'},
 {id:'CON.F.US.MES.H27',name:'MESH7',description:'Micro S&P',tickSize:0.25,tickValue:1.25,activeContract:true,symbolId:'F.US.MES'},
];
const ORDER_ROUTES=new Set(['Order/place','Order/modify','Order/cancel','Position/closeContract','Position/partialCloseContract']);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function bars(body,market=null){
 const start=Date.parse(body.startTime),end=Date.parse(body.endTime),unitMs={1:1000,2:60000,3:3600000,4:86400000}[body.unit]*(body.unitNumber||1);
 if(!Number.isFinite(start)||!Number.isFinite(end)||!unitMs)return [];
 const limit=Math.max(1,Math.min(Number(body.limit)||1000,20000)),out=[];
 // Newest first, like the provider; aligned, valid OHLC.
 // A quiet market makes no new candles; a stopped feed hides growing ones.
 const newest=market?.state==='quiet'?Math.min(end,market.since):end;
 for(let t=Math.floor(newest/unitMs)*unitMs;t>=start&&out.length<limit;t-=unitMs){
  if(!body.includePartialBar&&t+unitMs>end)continue;
  const base=2000+((t/unitMs)%50)/10;
  out.push({t:new Date(t).toISOString(),o:base,h:base+0.5,l:base-0.5,c:base+0.1,v:market?.state==='stopped'?10+Math.floor(Math.max(0,end-market.since)/1000):10});
 }
 return out;
}
function rest(route,body,accounts=[ACCOUNT],market=null){
 const ok=extra=>({success:true,errorCode:0,errorMessage:null,...extra});
 switch(route){
  case 'Auth/loginKey':case 'Auth/validate':return ok({token:'bench-token',newToken:'bench-token'});
  case 'Account/search':return ok({accounts});
  case 'Position/searchOpen':return ok({positions:[]});
  case 'Order/searchOpen':return ok({orders:[]});
  case 'Order/v2/query':return ok({orders:[],totalCount:0});
  case 'Order/search':return ok({orders:[]});
  case 'Trade/search':{const from=Date.parse(body.startTimestamp),to=Date.parse(body.endTimestamp);return ok({trades:(body.__legs??[]).filter(t=>t.accountId===body.accountId&&Date.parse(t.creationTimestamp)>=from&&Date.parse(t.creationTimestamp)<=to)});}
  case 'Contract/available':case 'Contract/search':return ok({contracts:CONTRACTS});
  case 'Contract/searchById':return ok({contract:CONTRACTS.find(c=>c.id===body.contractId)??null});
  case 'History/retrieveBars':return ok({bars:bars(body,market)});
  default:return null;
 }
}
/**
 * @param {{restLatencyMs?:number,barsLatencyMs?:number,tickIntervalMs?:number,tradeLegs?:number,quietAccounts?:number}} options
 * quietAccounts: extra Practice accounts with no positions, orders or trades.
 */
async function startFakeTopstepX({restLatencyMs=150,barsLatencyMs=250,tickIntervalMs=500,tradeLegs=0,quietAccounts=0}={}){
 const accounts=[ACCOUNT,...Array.from({length:quietAccounts},(_,i)=>({...ACCOUNT,id:ACCOUNT.id+1+i,name:'PRAC-V2-BENCH'+(i+1)}))];
 // A realistic trading day: round trips (entry + exit legs) spread over the
 // last 24 h, so account payload sizes resemble real use.
 const started=Date.now(),legs=[];
 for(let i=0;i<tradeLegs;i++){const trip=Math.floor(i/2),exit=i%2===1,at=started-86400000+Math.round((trip+0.5)*(86400000/Math.max(1,Math.ceil(tradeLegs/2))))+(exit?60000:0);legs.push({id:700001+i,accountId:ACCOUNT.id,contractId:CONTRACTS[trip%2].id,creationTimestamp:new Date(Math.min(at,started-1000)).toISOString(),price:2000+trip%17,profitAndLoss:exit?(trip%3?12.5:-20):null,fees:0.37,commissions:0.5,side:(trip%2)^(exit?1:0),size:1,voided:false,orderId:800001+i,fillId:900001+i});}
 const calls=[],marketSockets=new Set(),userSockets=new Set(),emitted=[],orders=[];let nextOrderId=500001;
 let tickSeq=0,orderAttempts=0;const market={state:'live',since:0};
 const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://fake');
  let raw='';for await(const chunk of req)raw+=chunk;
  const route=url.pathname.replace(/^\/api\//,'');
  calls.push({at:Date.now(),route});
  if(ORDER_ROUTES.has(route)){orderAttempts++;res.writeHead(403).end();return;}
  let body={};try{body=raw?JSON.parse(raw):{};}catch{}
  if(process.env.RR_BENCH_TRACE)process.stderr.write(route+' '+raw.slice(0,200)+'\n');
  if(route==='Trade/search')body.__legs=legs;
  const result=route==='Order/v2/query'||route==='Order/searchOpen'?{success:true,errorCode:0,errorMessage:null,orders:orders.filter(o=>o.accountId===body?.filter?.accountId||o.accountId===body?.accountId),...(route==='Order/v2/query'?{totalCount:orders.filter(o=>o.accountId===body?.filter?.accountId).length}:{})}:rest(route,body,accounts,market);
  await sleep(route==='History/retrieveBars'?barsLatencyMs:restLatencyMs);
  if(!result){res.writeHead(404).end();return;}
  res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(result));
 });
 const wss=new WebSocketServer({noServer:true});
 server.on('upgrade',(req,socket,head)=>{
  const hub=new URL(req.url,'http://fake').pathname.replace(/^\/hubs\//,'');
  if(hub!=='user'&&hub!=='market'){socket.destroy();return;}
  calls.push({at:Date.now(),route:'hub/'+hub});
  wss.handleUpgrade(req,socket,head,ws=>{
   let ready=false;const subscriptions=new Set();
   ws.on('message',data=>{
    for(const text of String(data).split(RS).filter(Boolean)){
     let frame;try{frame=JSON.parse(text);}catch{continue;}
     if(!ready){ready=true;ws.send('{}'+RS);(hub==='market'?marketSockets:userSockets).add(ws);ws.subscriptions=subscriptions;continue;}
     if(frame.type===1&&frame.invocationId){
      calls.push({at:Date.now(),route:'invoke/'+frame.target});
      if(hub==='market'&&Array.isArray(frame.arguments)&&typeof frame.arguments[0]==='string'&&frame.target.startsWith('Subscribe'))subscriptions.add(frame.target.replace('SubscribeContract','')+':'+frame.arguments[0]);
      ws.send(JSON.stringify({type:3,invocationId:frame.invocationId})+RS);
     }
    }
   });
   ws.on('close',()=>{marketSockets.delete(ws);userSockets.delete(ws);});
  });
 });
 // SignalR keep-alive on the account stream, as TopstepX sends it: a quiet
 // stream without it is rightly taken for a dead one.
 const pinger=setInterval(()=>{for(const ws of userSockets)if(ws.readyState===1)ws.send(JSON.stringify({type:6})+RS);},10_000);
 // Trades carry a unique, increasing price so a client can match each
 // arrival to its emission time without trusting clocks across processes.
 const ticker=setInterval(()=>{
  if(market.state!=='live')return;
  const at=Date.now(),seq=++tickSeq;
  for(const contract of CONTRACTS){
   const price=Math.round((1000+seq*0.1)*10)/10,timestamp=new Date(at).toISOString();
   for(const ws of marketSockets){
    if(ws.readyState!==1)continue;
    if(ws.subscriptions.has('Trades:'+contract.id))ws.send(JSON.stringify({type:1,target:'GatewayTrade',arguments:[contract.id,[{symbolId:contract.symbolId,price,timestamp,type:0,volume:1}]]})+RS);
    if(ws.subscriptions.has('Quotes:'+contract.id))ws.send(JSON.stringify({type:1,target:'GatewayQuote',arguments:[contract.id,{symbol:contract.symbolId,lastPrice:price,bestBid:price-0.1,bestAsk:price+0.1,change:1,timestamp,lastUpdated:timestamp}]})+RS);
   }
   if(marketSockets.size)emitted.push({seq,price,contractId:contract.id,at:performance.now()});
  }
  if(emitted.length>20000)emitted.splice(0,emitted.length-20000);
 },tickIntervalMs);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const port=server.address().port;
 return {
  origin:'http://127.0.0.1:'+port,
  calls,emitted,
  orderAttempts:()=>orderAttempts,
  /** live; quiet: no trades anywhere; stopped: trades in REST only, line open; dead: the line no longer answers. */
  setMarket(state){market.state=state;market.since=Date.now();for(const ws of marketSockets)ws._autoPong=state!=='dead';},
  /**
   * Fixture working order that appears in REST order queries. With announce
   * the User Hub event is sent too; without it the event is "dropped", which
   * the stream shadow check must detect. No order route is involved.
   */
  fixtureOrder({announce}){
   const now=new Date().toISOString(),o={id:nextOrderId++,accountId:ACCOUNT.id,contractId:CONTRACTS[0].id,creationTimestamp:now,updateTimestamp:now,status:1,type:1,side:0,size:1,limitPrice:1500,stopPrice:null,trailPrice:null,filledPrice:null,fillVolume:0,parentOrderId:null,linkedOrderId:null};
   orders.push(o);
   if(announce)for(const ws of userSockets)if(ws.readyState===1)ws.send(JSON.stringify({type:1,target:'GatewayUserOrder',arguments:[{...o}]})+RS);
   return o.id;
  },
  /** Emit one user-hub order event (no real order exists; read-only fixture). */
  userEvent(target,args){for(const ws of userSockets)if(ws.readyState===1)ws.send(JSON.stringify({type:1,target,arguments:args})+RS);},
  async close(){clearInterval(ticker);clearInterval(pinger);for(const ws of [...marketSockets,...userSockets])ws.terminate();wss.close();await new Promise(r=>server.close(r));},
 };
}
module.exports={startFakeTopstepX,ACCOUNT,CONTRACTS};
