const {test}=require('node:test');
const assert=require('node:assert/strict');
const {normalizeHistory,tradeEvent,quoteEvent,createMinuteSeries}=require('./liveMarketData');
const cutoff=Date.parse('2026-12-02T12:00:00Z');
const iso=ms=>new Date(ms).toISOString();
test('history sorted, deduplicated and excludes overlap or malformed bars',()=>{
 const row=(t,o=10)=>({t:iso(t),o,h:o+2,l:o-1,c:o+1,v:3});
 const rows=normalizeHistory([row(cutoff-60000),row(cutoff),row(cutoff-120000),row(cutoff-60000,20),{...row(cutoff-180000),v:-1}],cutoff);
 assert.deepEqual(rows.map(b=>[b.time,b.open]),[[(cutoff-120000)/1000,10],[(cutoff-60000)/1000,20]]);
});
test('trade aggregation separates history, uses source minute, and handles late events',()=>{
 const base={time:(cutoff-60000)/1000,open:1,high:2,low:1,close:2,volume:3};
 const series=createMinuteSeries([base],cutoff);
 assert.equal(series.add({ms:cutoff-1,price:8,volume:4}),false);
 series.add({ms:cutoff+5000,price:12,volume:2});
 series.add({ms:cutoff+2000,price:10,volume:1});
 series.add({ms:cutoff+60000,price:20,volume:3});
 series.add({ms:cutoff+3000,price:14,volume:4});
 assert.deepEqual(series.snapshot(),[base,{time:cutoff/1000,open:10,high:14,low:10,close:12,volume:7},{time:(cutoff+60000)/1000,open:20,high:20,low:20,close:20,volume:3}]);
 assert.equal(base.volume,3);
});
test('quotes never interpreted as trades; invalid timestamps rejected',()=>{
 assert.equal(tradeEvent({timestamp:iso(cutoff),lastPrice:10,volume:1}),null);
 assert.equal(tradeEvent({timestamp:'invalid',price:10,volume:1}),null);
 assert.deepEqual(quoteEvent({timestamp:iso(cutoff),lastPrice:10}),{ms:cutoff,price:10});
});

test('batched market trades build and roll candles, while sparse quote updates are not invalid trades',()=>{
 const {decodeMarketEvent}=require('./projectxMarketEvents');
 const id='CON.TEST',trade=(ms,price,volume)=>({timestamp:iso(ms),price,volume});
 const series=createMinuteSeries([],cutoff);
 const batch=decodeMarketEvent('GatewayTrade',[id,[trade(cutoff+100,10,2),trade(cutoff+200,12,3),trade(cutoff+60000,11,1),{timestamp:'bad',price:5,volume:1}]],id);
 assert.equal(batch.tradeBatches,1);assert.equal(batch.trades.length,3);assert.equal(batch.invalidTrades,1);assert.equal(batch.invalidTradeReasons.timestamp,1);
 batch.trades.forEach(t=>series.add(t));
 assert.deepEqual(series.snapshot(),[{time:cutoff/1000,open:10,high:12,low:10,close:12,volume:5},{time:(cutoff+60000)/1000,open:11,high:11,low:11,close:11,volume:1}]);
 const q=decodeMarketEvent('GatewayQuote',[id,[{bestBid:10},{lastPrice:11,timestamp:iso(cutoff),volume:9999},{lastPrice:'bad',timestamp:iso(cutoff)}]],id);
 assert.equal(q.sparseQuotes,1);assert.equal(q.quotes.length,1);assert.equal(q.invalidQuotes,1);assert.equal(q.trades.length,0);
 assert.equal(decodeMarketEvent('GatewayTrade',['other',trade(cutoff,10,1)],id).trades.length,0);
 assert.equal(decodeMarketEvent('GatewayTrade',[id,trade(cutoff,10,1)],id).trades.length,1);
});
test('disconnect is a distinct button outside the connection form',()=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../components/pages/LiveChartWorkspace.jsx'),'utf8');
 assert.match(source,/\{!active&&<button key="connect" type="submit"/);
 const formEnd=source.indexOf('</form>',source.indexOf('<form onSubmit={connect}'));
 assert.ok(formEnd>0);
 assert.ok(source.indexOf('{active&&<button key="disconnect" type="button"',formEnd)>formEnd);
 assert.match(source,/const current=session.current;session.current=null;current\?\.abort\(\)/);
});

test('live session accepts batched trades through websocket, rolls bars, and stops on abort',async()=>{
 const {startMarketSession}=require('./liveMarketData');
 const {parseFrames}=require('./liveDiagnostics');
 const controller=new AbortController(),id='CON.TEST';
 let socket,userSocket,updates=[],reader,authCount=0,requests=[],userCalls=[],streamStatus,changes=0;
 const emit=(target,payload)=>socket.onmessage({data:JSON.stringify({type:1,target,arguments:[id,payload]})+'\x1e'});
 class FakeSocket{
  constructor(url){this.user=url.includes('/hubs/user?');if(this.user)userSocket=this;else socket=this;this.readyState=1;queueMicrotask(()=>this.onopen());}
  send(raw){
   const msg=parseFrames(raw)[0];
   if(msg.protocol)queueMicrotask(()=>this.onmessage({data:'{}\x1e'}));
   else if(msg.type===1){if(this.user)userCalls.push([msg.target,msg.arguments]);queueMicrotask(()=>this.onmessage({data:JSON.stringify({type:3,invocationId:msg.invocationId})+'\x1e'}));}
  }
  close(){this.readyState=3;}
 }
 const fetcher=async (url,options)=>{
  requests.push(url);
  assert.equal(options.headers.Authorization,'Bearer test-token');
  const data=url.endsWith('Account/search')?{accounts:[{id:1,name:'Practice sample',isVisible:true,canTrade:true,balance:50000}]}:url.endsWith('Position/searchOpen')?{positions:[]}:url.endsWith('Order/searchOpen')?{orders:[]}:url.endsWith('Contract/search')?{contracts:[{id,name:'MNQZ6',activeContract:true,tickSize:.25,tickValue:.5}]}:{bars:[{t:iso(cutoff-60000),o:10,h:12,l:9,c:11,v:4}]};
  return {ok:true,json:async()=>({success:true,errorCode:0,...data})};
 };
 const session=await startMarketSession({getSession:async()=>{authCount++;return {token:'test-token',expiresAt:cutoff+86400000};},onAccountReader:r=>{reader=r;},symbol:'MNQ',live:false,signal:controller.signal,onStatus:()=>{},onData:d=>updates.push(d),now:()=>cutoff+2000,fetcher,WebSocketImpl:FakeSocket});
 try{
  assert.ok(reader);assert.equal(authCount,1);
  assert.equal((await reader.list())[0].id,1);
  assert.deepEqual((await reader.snapshot(1)).positions,[]);
  assert.equal(authCount,1,'account snapshots reuse the market session token');
  reader.watch(1,{status:s=>streamStatus=s,changed:()=>changes++});
  for(let i=0;i<30&&streamStatus!=='connected';i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(streamStatus,'connected');assert.equal(authCount,1);
  assert.deepEqual(userCalls,[['SubscribeAccounts',[]],['SubscribeOrders',[1]],['SubscribePositions',[1]],['SubscribeTrades',[1]]]);
  const before=changes;userSocket.onmessage({data:JSON.stringify({type:1,target:'GatewayUserOrder',arguments:[{}]})+'\x1e'});assert.equal(changes,before+1);
  const first=updates.at(-1).bars;
  emit('GatewayQuote',{timestamp:iso(cutoff),lastPrice:12});
  await new Promise(r=>setTimeout(r,300));
  assert.equal(updates.at(-1).bars,first,'quote-only update must not reset chart');
  emit('GatewayTrade',[{timestamp:iso(cutoff+100),price:12,volume:2},{timestamp:iso(cutoff+60100),price:13,volume:3}]);
  await new Promise(r=>setTimeout(r,300));
  assert.equal(updates.at(-1).tradeCount,2);
  assert.equal(updates.at(-1).bars.length,3);
  assert.equal(updates.at(-1).bars.at(-1).close,13);
  assert.equal(updates.at(-1).bars.at(-1).volume,3);
  controller.abort();
  const requestCount=requests.length;
  await assert.rejects(reader.list(),/Account connection unavailable/);
  assert.equal(requests.length,requestCount,'no account requests after disconnect');
  const count=updates.length;
  emit('GatewayTrade',{timestamp:iso(cutoff+60200),price:14,volume:1});
  await new Promise(r=>setTimeout(r,300));
  assert.equal(updates.length,count);
  assert.equal(socket.readyState,3);assert.equal(userSocket.readyState,3);
 }finally{controller.abort();session.close();}
});

test('multiple live contracts share one login and market socket, with isolated history, trades and stale state',async()=>{
 const {startMarketSession}=require('./liveMarketData');
 const {parseFrames}=require('./liveDiagnostics');
 const controller=new AbortController(),sockets=[],calls=[],snapshots={},trades=[],requests=[];
 let logins=0,clock=cutoff+1000,reader;
 class Socket{
  constructor(){sockets.push(this);this.readyState=1;queueMicrotask(()=>this.onopen());}
  send(raw){const m=parseFrames(raw)[0];if(m.protocol)queueMicrotask(()=>this.onmessage({data:'{}\x1e'}));else if(m.type===1){calls.push([m.target,m.arguments]);queueMicrotask(()=>this.onmessage({data:JSON.stringify({type:3,invocationId:m.invocationId})+'\x1e'}));}}
  close(){this.readyState=3;}
  emit(target,id,payload){this.onmessage({data:JSON.stringify({type:1,target,arguments:[id,payload]})+'\x1e'});}
 }
 const fetcher=async(url,options)=>{
  const body=JSON.parse(options.body);requests.push([url,body]);
  assert.equal(options.headers.Authorization,'Bearer test-token');
  let data;
  if(url.endsWith('Contract/search')){
   const root=body.searchText;
   data={contracts:[{id:'CON.'+root,name:root+'Z6',activeContract:true,tickSize:root==='MNQ'?.25:.1,tickValue:root==='MNQ'?.5:1}]};
  }else if(url.endsWith('History/retrieveBars')){
   const n=body.contractId==='CON.MNQ'?20000:2700;
   data={bars:[{t:iso(cutoff-60000),o:n,h:n,l:n,c:n,v:4}]};
  }else if(url.endsWith('Account/search'))data={accounts:[]};
  else assert.fail('Unexpected endpoint '+url);
  return {ok:true,json:async()=>({success:true,errorCode:0,...data})};
 };
 const session=await startMarketSession({getSession:async()=>{logins++;return {token:'test-token',expiresAt:cutoff+86400000};},symbol:'MNQ',additionalSymbols:['MGC','MNQ','MGC'],live:false,signal:controller.signal,onStatus:()=>{},onData:d=>snapshots[d.symbol]=d,onTrade:(t,root)=>trades.push([t,root]),onAccountReader:r=>reader=r,now:()=>clock,fetcher,WebSocketImpl:Socket});
 const wait=()=>new Promise(r=>setTimeout(r,300));
 try{
  assert.equal(logins,1);assert.equal(sockets.length,1);assert.ok(reader);
  assert.deepEqual(calls,[['SubscribeContractQuotes',['CON.MNQ']],['SubscribeContractTrades',['CON.MNQ']],['SubscribeContractQuotes',['CON.MGC']],['SubscribeContractTrades',['CON.MGC']]]);
  assert.equal(snapshots.MNQ.bars.at(-1).close,20000);assert.equal(snapshots.MGC.bars.at(-1).close,2700);
  sockets[0].emit('GatewayTrade','CON.MNQ',{timestamp:iso(clock),price:20001,volume:2});
  sockets[0].emit('GatewayTrade','CON.MGC',{timestamp:iso(clock),price:2701,volume:3});
  sockets[0].emit('GatewayTrade','CON.UNKNOWN',{timestamp:iso(clock),price:1,volume:99});
  await wait();
  assert.equal(trades.length,2);assert.deepEqual(trades.map(([t,root])=>[t.contractId,root]),[['CON.MNQ','MNQ'],['CON.MGC','MGC']]);
  assert.equal(snapshots.MNQ.bars.at(-1).close,20001);assert.equal(snapshots.MGC.bars.at(-1).close,2701);
  assert.equal(snapshots.MNQ.bars.at(-1).volume,2);assert.equal(snapshots.MGC.bars.at(-1).volume,3);
  const gcBars=snapshots.MGC.bars;clock+=16000;
  sockets[0].emit('GatewayTrade','CON.MNQ',{timestamp:iso(clock),price:20002,volume:1});await wait();
  assert.equal(snapshots.MNQ.status,'Connected');assert.notEqual(snapshots.MGC.status,'Connected');assert.equal(snapshots.MGC.bars,gcBars);
  assert.equal(requests.filter(([u])=>u.endsWith('History/retrieveBars')).length,2);
  controller.abort();assert.equal(sockets[0].readyState,3);
  const before=trades.length;sockets[0].emit('GatewayTrade','CON.MGC',{timestamp:iso(clock),price:2702,volume:1});assert.equal(trades.length,before);
 }finally{controller.abort();session.close();}
});
test('contract discovery rejects ambiguous or mismatched roots, and chart series uses exact identities',()=>{
 const {resolveLiveContract,subscriptionSymbols,liveMarketCatalogue,liveChartSeries}=require('./liveMarketCatalogue');
 const contract={id:'CON.ES',name:'ESZ6',activeContract:true,tickSize:.25,tickValue:12.5};
 assert.equal(resolveLiveContract([{...contract,name:'MESZ6'},contract],'ES').id,'CON.ES');
 assert.throws(()=>resolveLiveContract([{...contract,name:'MESZ6'}],'ES'));
 assert.throws(()=>resolveLiveContract([contract,{...contract,id:'CON.ES2'}],'ES'));
 assert.throws(()=>resolveLiveContract([{...contract,tickSize:0}],'ES'));
 assert.deepEqual(subscriptionSymbols('ES',['ES','MNQ','MNQ']),['ES','MNQ']);
 assert.throws(()=>subscriptionSymbols('ES',['UNKNOWN']));
 const snapshots={ES:{contract,bars:[{close:1}],status:'Connected'},MNQ:{contract:{...contract,id:'CON.MNQ',name:'MNQZ6'},bars:[{close:2}],status:'Connected'}};
 const markets=liveMarketCatalogue(['ES','MNQ'],snapshots),series=liveChartSeries(markets,snapshots,true);
 assert.equal(series.ESZ6.candles,snapshots.ES.bars);assert.equal(series.MNQZ6.candles,snapshots.MNQ.bars);
 assert.equal(liveChartSeries(markets,snapshots,false).MNQZ6.status,'Disconnected');
 assert.equal(liveChartSeries(markets,{...snapshots,MNQ:{...snapshots.MNQ,contract}},true).MNQZ6,undefined);
});

test('authoritative completed candle replaces partial volume and ignores late overlapping ticks',()=>{
 const series=createMinuteSeries([],cutoff);
 series.add({ms:cutoff+40000,price:102,volume:5});
 series.add({ms:cutoff+61000,price:103,volume:2});
 const complete={time:cutoff/1000,open:100,high:104,low:98,close:102,volume:50};
 assert.equal(series.reconcile(complete),true);
 assert.equal(series.add({ms:cutoff+55000,price:101,volume:9}),false);
 assert.deepEqual(series.snapshot(),[complete,{time:(cutoff+60000)/1000,open:103,high:103,low:103,close:103,volume:2}]);
 assert.equal(series.reconcile({...complete,volume:-1}),false);
});

test('REST seed retains opening price and extrema, does not sum overlapping volume, and reconciles exactly',()=>{
 const seed={time:cutoff/1000,open:100,high:105,low:98,close:103,volume:20};
 const s=createMinuteSeries([],cutoff,seed,cutoff+30000);
 s.add({ms:cutoff+10000,price:97,volume:6});
 assert.deepEqual(s.snapshot()[0],{...seed,low:97});
 s.add({ms:cutoff+35000,price:106,volume:7});
 assert.deepEqual(s.snapshot()[0],{...seed,high:106,low:97,close:106});
 s.add({ms:cutoff+40000,price:104,volume:10});
 assert.equal(s.snapshot()[0].volume,23);
 s.add({ms:cutoff+60000,price:102,volume:2});
 const completed={...seed,high:106,low:97,close:104,volume:38};
 assert.equal(s.reconcile(completed),true);
 assert.equal(s.add({ms:cutoff+45000,price:101,volume:1}),false);
 assert.deepEqual(s.snapshot(),[completed,{time:cutoff/1000+60,open:102,high:102,low:102,close:102,volume:2}]);
 assert.equal(seed.volume,20);
});

test('quote preserves only a complete positive uncrossed bid and ask from the same message',()=>{
 const base={timestamp:iso(cutoff),lastPrice:100};
 assert.deepEqual(quoteEvent({...base,bestBid:99.9,bestAsk:100.1}),{ms:cutoff,price:100,bid:99.9,ask:100.1});
 for(const fields of [{bestBid:99},{bestAsk:101},{bestBid:101,bestAsk:100},{bestBid:0,bestAsk:100},{bestBid:'99',bestAsk:100}])assert.deepEqual(quoteEvent({...base,...fields}),{ms:cutoff,price:100});
});
