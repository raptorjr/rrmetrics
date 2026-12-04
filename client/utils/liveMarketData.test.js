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
