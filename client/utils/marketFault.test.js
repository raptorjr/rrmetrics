const {test}=require('node:test');
const assert=require('node:assert/strict');
const {marketFaultText}=require('./marketFault');
const {practiceMarketReadiness,marketFeedState}=require('./practiceMarketReadiness');
const {liveChartStatus}=require('./liveChartStatus');
const {readMarketEvents}=require('./liveMirrorEvents');
const now=Date.parse('2026-12-09T16:00:00Z'),id='CON.F.US.MGC.G27';
const series=(ageMs,feed,over={})=>({status:'Connected',market:{instrument:'MGC'},contract:{id},price:3800,receivedAt:now-ageMs,feed,livePriceObservation:{contractId:id,price:3800,observedAt:now-ageMs,receivedAt:now-ageMs},...over});
const feed=(state,over={})=>({state,receivedAt:now-1000,lastMs:now-40000,...over});
const ready=s=>practiceMarketReadiness(true,s,'MGC',id,now);

test('each broken part has its own text; a slow market has none',()=>{
 for(const s of ['Connected','WebSocket · waiting for market data','Connecting WebSocket market stream','WebSocket market stream · REST history','',null])assert.equal(marketFaultText(s),null);
 assert.equal(marketFaultText('WebSocket disconnected — server unreachable · WebSocket network or origin failure · retrying in 2s'),'No contact with the server');
 assert.equal(marketFaultText('WebSocket disconnected — relay heartbeat timed out'),'No contact with the server');
 assert.equal(marketFaultText('WebSocket disconnected — Market stream heartbeat timed out · retrying in 2s'),'TopstepX is not responding');
 assert.equal(marketFaultText('WebSocket disconnected — Prices from TopstepX have stopped · retrying in 2s'),'Prices from TopstepX have stopped');
 assert.equal(marketFaultText('WebSocket disconnected — history unavailable'),'Market data unavailable');
});
test('an old price is usable only while the server confirms a slow market',()=>{
 assert.equal(ready(series(40000,feed('quiet'))).ready,true);
 assert.equal(liveChartStatus(series(40000,feed('quiet')),{instrument:'MGC'},now).connection.message,'Live');
 // Outdated word, a newer price at the server, no word, or no price at all.
 assert.equal(ready(series(40000,feed('quiet',{receivedAt:now-12000}))).code,'market-stale');
 assert.equal(ready(series(40000,feed('quiet',{lastMs:now-39000}))).ready,false);
 assert.equal(ready(series(40000,feed('quiet',{lastMs:null}))).ready,false);
 assert.equal(ready(series(16000,null)).code,'market-stale');
 assert.equal(ready(series(40000,feed('quiet'),{livePriceObservation:null})).code,'market-no-observation');
 assert.equal(marketFeedState({feed:feed('quiet',{receivedAt:now+1})},now),null);
 // Every other gate stays: a wrong device clock, another price on screen.
 assert.equal(ready(series(40000,feed('quiet'),{price:3801})).code,'market-price-mismatch');
 assert.equal(ready(series(40000,feed('quiet'),{livePriceObservation:{contractId:id,price:3800,observedAt:now+4000,receivedAt:now}})).code,'market-clock');
});
test('trading waits without a text while the check runs, and says when prices have stopped',()=>{
 assert.equal(ready(series(16000,feed('checking'))).code,'market-checking');
 assert.equal(ready(series(31000,feed('checking'))).code,'market-stale');
 assert.deepEqual(ready(series(16000,feed('stopped'))),{ready:false,reason:'Prices from TopstepX have stopped',code:'market-stopped'});
 assert.equal(liveChartStatus({...series(16000,feed('stopped')),status:'Prices from TopstepX have stopped'},{instrument:'MGC'},now).connection.message,'No prices');
});
test('the relay accepts only a well-formed feed state for its own contracts',async()=>{
 const read=async f=>{
  const batch={status:'connected',events:[],overflow:false,revoked:false,replaced:false,feed:f},out=[];
  const fetcher=async()=>new Response('data: '+JSON.stringify(batch)+'\n\n',{headers:{'content-type':'text/event-stream'}});
  await readMarketEvents(null,'c',[id],new AbortController().signal,b=>out.push(b),fetcher);return out.length;
 };
 const line={silentMs:10,answers:true,pingMs:4},contract={contractId:id,state:'quiet',quote:{ms:now,price:3800,bid:3799.9,ask:3800.1},trade:null};
 assert.equal(await read({line,contracts:[contract]}),1);assert.equal(await read({line:null,contracts:[]}),1);
 for(const bad of [null,{line},{line:{},contracts:[]},{line,contracts:[{...contract,contractId:'other'}]},{line,contracts:[{...contract,state:'fine'}]},{line,contracts:[{...contract,quote:{ms:now}}]}])await assert.rejects(read(bad));
});
