const test=require('node:test');
const assert=require('node:assert/strict');
const {latestStreamPrice}=require('./liveStreamingCharts');
test('market price follows the most recent quote or trade without stale quote overriding new ticks',()=>{
 assert.equal(latestStreamPrice({ms:10,price:100},{ms:11,price:101},99),101);
 assert.equal(latestStreamPrice({ms:12,price:102},{ms:11,price:101},99),102);
 assert.equal(latestStreamPrice(null,null,99),99);
});

test('each history response uses its own request minute, including rollover while requests are queued',()=>{
 const {initializeStreamSeries}=require('./liveStreamingCharts');
 const t=Date.parse('2026-12-07T16:00:00Z');
 const bar=(at,price,volume)=>({time:at/1000,open:price,high:price,low:price,close:price,volume});
 const previous=bar(t-60000,99,20),completed=bar(t,100,50),partial=bar(t+60000,101,10);
 const a=initializeStreamSeries({candles:[previous,completed,partial],requestedEndAt:t+65000,partialBar:partial},[{ms:t+50000,price:100,volume:10},{ms:t+61000,price:101,volume:5},{ms:t+70000,price:102,volume:3}],t);
 assert.equal(a.cutoff,t+60000);assert.equal(a.seeded,true);
 assert.deepEqual(a.series.snapshot(),[previous,completed,{...partial,high:102,close:102}]);
 const b=initializeStreamSeries({candles:[previous,completed],requestedEndAt:t+65000,partialBar:null},[{ms:t+67000,price:103,volume:2}],t);
 assert.equal(b.seeded,false);assert.equal(b.series.snapshot().at(-1).volume,2);
});

test('market reconnect policy allows one replacement then pauses a competing API client, preserving rate cooldown',()=>{
 const {createMarketReconnectPolicy}=require('./liveStreamingCharts');let now=1000;
 const policy=createMarketReconnectPolicy(()=>now);
 assert.equal(policy.next('replaced'),2000);now+=3000;
 assert.equal(policy.next('replaced'),null);assert.equal(policy.paused(),true);
 policy.resume();assert.equal(policy.paused(),true); // never fight another API client
 policy.manual();assert.equal(policy.next('rate-limited',120000),120000);
 policy.manual();assert.equal(policy.remaining(),120000);
 now+=120000;assert.equal(policy.next('network'),2000);
 now+=2000;assert.equal(policy.next('network'),5000);
 now+=5000;assert.equal(policy.next('network'),15000);
 now+=15000;assert.equal(policy.next('network'),60000);assert.equal(policy.paused(),false);
 policy.resume();assert.equal(policy.remaining(),60000);now+=60000;
 policy.resume();assert.equal(policy.paused(),false);assert.equal(policy.next('network'),2000);
});

test('market source replaces its relay, resubscribes to the same contracts, and stops on logout', {timeout:9000}, async()=>{
 const {createStreamingChartSource}=require('./liveStreamingCharts'),controller=new AbortController();
 const at=Date.parse('2026-12-07T16:00:05Z'),id='CON.F.US.MGC.G27',contract={id,name:'MGCG7',tickSize:.1,tickValue:1,activeContract:true};
 const wallStart=Date.now(),signals=[],subscriptions=[],statuses=[];let revoked=0,resolveRevoked,resolveSeed;
 const ended=new Promise(resolve=>resolveRevoked=resolve);
 const seeded=new Promise(resolve=>resolveSeed=resolve);
 const bars=[{time:Math.floor(at/60000)*60-60,open:100,high:101,low:99,close:100,volume:3}];
 const source=createStreamingChartSource({signal:controller.signal,now:()=>at+Date.now()-wallStart,onChange:()=>{},onStatus:status=>{statuses.push(status);if(status==='WebSocket market stream · REST history')resolveSeed();},onRevoked:()=>{revoked++;resolveRevoked();},request:async(action,body)=>{
  if(action==='market-catalogue')return {contracts:[contract]};
  return {contractId:id,receivedAt:at,requestedEndAt:at,bars};
 },readEvents:async(ids,signal,batch)=>{
  subscriptions.push(ids);signals.push(signal);
  if(signals.length===1){batch({status:'replaced',events:[],replaced:true,revoked:false,overflow:false});return;}
  batch({status:'connected',events:[],replaced:false,revoked:false,overflow:false});
  await seeded;
  if(!signal.aborted)batch({status:'revoked',events:[],revoked:true,overflow:false});
 }});
 try{
  await source.start();
  await ended;
  assert.deepEqual(subscriptions,[[id],[id]]);assert.ok(signals.every(s=>s.aborted));assert.equal(revoked,1);
  assert.ok(statuses.some(s=>s.includes('Market data replaced')));assert.ok(statuses.some(s=>s.includes('authenticate before reconnecting')));
  source.reconnect();assert.equal(subscriptions.length,2);
 }finally{controller.abort();}
});

test('market relay publishes live price before initial candle verification and clears it on revoke', {timeout:6000}, async()=>{
 const {createStreamingChartSource}=require('./liveStreamingCharts'),{practiceMarketReadiness}=require('./practiceMarketReadiness');
 const controller=new AbortController(),at=Date.parse('2026-12-09T16:00:05Z'),id='CON.F.US.MGC.G27',contract={id,name:'MGCG7',tickSize:.1,tickValue:1,activeContract:true};
 const bars=[{time:Math.floor(at/60000)*60-60,open:100,high:101,low:99,close:100,volume:3}];
 let observation,revoked,resolveLive,resolveRevoked;
 const live=new Promise(r=>resolveLive=r),done=new Promise(r=>resolveRevoked=r);
 const source=createStreamingChartSource({signal:controller.signal,now:()=>at,onChange:data=>{const series=Object.values(data.series)[0];if(series?.livePriceObservation){observation=series;resolveLive();}if(series?.status.includes('revoked'))revoked=series;},onStatus:()=>{},onRevoked:resolveRevoked,request:async(action)=>action==='market-catalogue'?{contracts:[contract]}:{contractId:id,receivedAt:at,requestedEndAt:at,bars},readEvents:async(ids,signal,batch)=>{
  batch({status:'connected',events:[{contractId:id,quote:{ms:at,price:101,bid:100.9,ask:101.1},trades:[]}],revoked:false,overflow:false});
  await live;batch({status:'revoked',events:[],revoked:true,overflow:false});
 }});
 try{await source.start();await done;assert.notEqual(observation.status,'Connected');assert.equal(practiceMarketReadiness(true,observation,'MGC',id,at).ready,true);assert.deepEqual(observation.liveQuoteObservation,{contractId:id,bid:100.9,ask:101.1,observedAt:at,receivedAt:at});assert.equal(revoked.liveQuoteObservation,null);assert.equal(revoked.livePriceObservation,null);assert.equal(practiceMarketReadiness(true,revoked,'MGC',id,at).ready,false);}finally{controller.abort();}
});

test('same-epoch local recovery replaces complete and forming observed candles without overlap volume; late patches replace rather than sum',()=>{
 const {recoverObservedSeries,applyObservedUpdate}=require('./liveStreamingCharts');
 const bar=(time,price,volume)=>({time,open:price,high:price,low:price,close:price,volume});
 const prior={candles:[bar(60,99,2),bar(120,100,4),bar(180,101,1)],continuity:{epoch:'e',sequence:4,fromMs:180000,corrected:true}};
 const snapshot={epoch:'e',sequence:7,candidateFromMs:120000,invalid:false,bars:[bar(120,100,99),bar(180,101,5),bar(240,102,3),bar(300,103,2)]};
 const ch=recoverObservedSeries(prior,snapshot);
 assert.ok(ch);
 assert.deepEqual(ch.series.snapshot(),[...prior.candles.slice(0,2),...snapshot.bars.slice(1)]);
 const updated={...bar(300,103,5),high:104,close:104};
 assert.equal(applyObservedUpdate(ch,{epoch:'e',sequence:8,invalid:false,bars:[updated]},[{epoch:'e',sequence:8}]),true);
 assert.deepEqual(ch.series.snapshot().at(-1),updated);
 assert.equal(applyObservedUpdate(ch,{epoch:'e',sequence:10,invalid:false,bars:[updated]},[{epoch:'e',sequence:10}]),false);
 assert.equal(recoverObservedSeries(prior,{...snapshot,epoch:'new'}),null);
 assert.equal(recoverObservedSeries(prior,{...snapshot,candidateFromMs:240000}),null);
 assert.equal(recoverObservedSeries(prior,{...snapshot,invalid:true}),null);
 assert.equal(recoverObservedSeries({...prior,continuity:{...prior.continuity,corrected:false}},snapshot),null);
});

test('foreground resume recovers a same-epoch forming candle with no extra provider history read', {timeout:10000},async()=>{
 const {createStreamingChartSource}=require('./liveStreamingCharts');
 const controller=new AbortController(),start=Date.parse('2026-12-09T16:00:00Z'),id='CON.F.US.MGC.G27',contract={id,name:'MGCG7',tickSize:.1,tickValue:1,activeContract:true},epoch='same-epoch';
 let now=start+5000,historyReads=0,cycles=0,latest,send;const views=[],releases=[];
 const bar=(at,price,volume=1)=>({time:at/1000,open:price,high:price,low:price,close:price,volume});
 const snapshot=(sequence,bars)=>({epoch,sequence,observedSinceMs:start,candidateFromMs:start+60000,invalid:false,bars});
 const batch=(sequence,at,price,volume)=>({status:'connected',events:[{contractId:id,trades:[{ms:at,price,volume:1,epoch,sequence}],quote:null}],updates:[{contractId:id,update:{epoch,sequence,invalid:false,bars:[bar(Math.floor(at/60000)*60000,price,volume)]}}]});
 const source=createStreamingChartSource({signal:controller.signal,now:()=>now,onChange:d=>{latest=Object.values(d.series)[0];},onStatus:()=>{},request:async(action,body)=>{
  if(action==='market-catalogue')return {contracts:[contract]};
  historyReads++;
  return {contractId:id,receivedAt:now,requestedEndAt:now,bars:body.completedMinute!==undefined?[bar(body.completedMinute,100)]:[bar(start-60000,99),bar(start,100)]};
 },releaseView:view=>releases.push(view),readEvents:async(_ids,signal,accept,view)=>{
  cycles++;send=accept;views.push(view);
  const s=cycles===1?snapshot(0,[]):snapshot(3,[bar(start+60000,101),bar(start+120000,102),bar(start+180000,103,3)]);
  accept({status:'connected',continuity:1,snapshots:[{contractId:id,snapshot:s}],events:[]});
  await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
 }});
 const wait=async predicate=>{for(let i=0;i<120;i++){if(predicate())return;await new Promise(r=>setTimeout(r,40));}throw Error('Fixture condition not reached');};
 try{
  await source.start();await wait(()=>latest?.continuity?.epoch===epoch);
  now=start+65000;send(batch(1,now,101,1));
  await wait(()=>latest?.continuity?.corrected===true&&latest.candles.at(-1)?.time===(start+60000)/1000);
  const before=historyReads;
  now=start+185000;source.resume();
  await wait(()=>cycles===2&&latest?.candles.at(-1)?.time===(start+180000)/1000);
  assert.equal(historyReads,before);
  assert.equal(latest.livePriceObservation,null);
  assert.deepEqual(latest.candles.slice(-3).map(b=>[b.close,b.volume]),[[101,1],[102,1],[103,3]]);
  now+=1000;send(batch(4,now,104,4));await wait(()=>latest.candles.at(-1)?.close===104);
  assert.equal(latest.candles.at(-1).volume,4);assert.equal(latest.livePriceObservation.price,104);assert.equal(historyReads,before);
  if(views[0]){assert.equal(views[0].id,views[1].id);assert.equal(views[1].revision,views[0].revision+1);assert.deepEqual(releases,[]);}
 }finally{controller.abort();}
 if(views[0])assert.deepEqual(releases,[{id:views[0].id,revision:views[1].revision+1}]);
});


test('new browser joins an already warm server chart without a second history request or provisional volume',{timeout:6000},async()=>{
 const {createStreamingChartSource}=require('./liveStreamingCharts');
 const controller=new AbortController(),at=Date.parse('2026-12-09T16:00:05Z'),start=Math.floor(at/60000)*60000,id='CON.F.US.MGC.G27',epoch='warm-epoch',contract={id,name:'MGCG7',tickSize:.1,tickValue:1,activeContract:true};
 const bar=(ms,price,volume)=>({time:ms/1000,open:price,high:price,low:price,close:price,volume});
 let now=at,historyReads=0,latest,send;
 const native=bar(start-120000,98,30),previous=bar(start-60000,99,20),partial=bar(start,100,10),current={...partial,close:101,high:101,volume:12};
 const source=createStreamingChartSource({signal:controller.signal,now:()=>now,onChange:d=>{latest=Object.values(d.series)[0];},onStatus:()=>{},request:async(action,body)=>{
  if(action==='market-catalogue')return {contracts:[contract]};historyReads++;assert.equal(body.warm,true);return {contractId:id,receivedAt:at,requestedEndAt:at,bars:[native,previous,partial],observedEpoch:epoch,observedFromMs:start-60000};
 },readEvents:async(_ids,signal,accept)=>{
  send=accept;accept({status:'connected',continuity:1,snapshots:[{contractId:id,snapshot:{epoch,sequence:10,candidateFromMs:start-3600000,capturedAtMs:at+1,invalid:false,bars:[previous,current]}}],events:[]});
  await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
 }});
 const wait=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,30));}throw Error('Fixture condition not reached');};
 try{
  await source.start();await wait(()=>latest?.continuity?.corrected===true);
  assert.equal(historyReads,1);assert.deepEqual(latest.candles,[native,previous,current]);assert.equal(latest.livePriceObservation,null);
  now+=1000;const next={...current,close:102,high:102,volume:13};
  send({status:'connected',events:[{contractId:id,quote:null,trades:[{ms:now,price:102,volume:1,epoch,sequence:11}]}],updates:[{contractId:id,update:{epoch,sequence:11,invalid:false,bars:[next]}}]});
  await wait(()=>latest?.candles.at(-1)?.close===102);assert.equal(latest.candles.at(-1).volume,13);assert.equal(latest.status,'Connected');assert.equal(historyReads,1);
  const late={...previous,volume:21};
  send({status:'connected',events:[{contractId:id,quote:null,trades:[{ms:start-1000,price:99,volume:1,epoch,sequence:12}]}],updates:[{contractId:id,update:{epoch,sequence:12,invalid:false,bars:[late]}}]});
  await wait(()=>latest?.candles.at(-2)?.volume===21);assert.deepEqual(latest.candles,[native,late,next]);assert.equal(historyReads,1);
 }finally{controller.abort();}
});

test('fresh baseline refuses another epoch, uncovered prefix and obsolete snapshot',()=>{
 const {recoverObservedBaseline}=require('./liveStreamingCharts');
 const bar={time:60,open:100,high:100,low:100,close:100,volume:2},item={candles:[bar],requestedEndAt:125000,observedEpoch:'epoch'};
 const snapshot={epoch:'epoch',sequence:5,invalid:false,candidateFromMs:120000,capturedAtMs:126000,bars:[]};
 assert.ok(recoverObservedBaseline(item,snapshot));
 assert.equal(recoverObservedBaseline(item,{...snapshot,epoch:'new'}),null);
 assert.equal(recoverObservedBaseline(item,{...snapshot,candidateFromMs:180000}),null);
 assert.equal(recoverObservedBaseline(item,{...snapshot,capturedAtMs:124999}),null);
 assert.equal(recoverObservedBaseline(item,{...snapshot,invalid:true}),null);
});

for(const seconds of [30,300,600,1800,14400,43200])test('resume '+seconds+'s with overlapping complete and forming OHLCV',()=>{
 const {recoverObservedSeries}=require('./liveStreamingCharts');
 const start=180000;
 const bar=i=>({time:start/1000+i*60,open:i+1,high:i+5,low:i,close:i+2,volume:i+10});
 const prior={candles:[bar(-1),{...bar(0),volume:1}],continuity:{epoch:'A',sequence:4,fromMs:start,corrected:true}};
 const bars=Array.from({length:1+Math.floor(seconds/60)},(_,i)=>bar(i));
 const snapshot={epoch:'A',sequence:5+bars.length,candidateFromMs:start,invalid:false,bars};
 const ch=recoverObservedSeries(prior,snapshot);
 assert.deepEqual(ch.series.snapshot(),[bar(-1),...bars]);
 assert.equal(recoverObservedSeries(prior,{...snapshot,epoch:'other-market'}),null);
 assert.equal(recoverObservedSeries(prior,{...snapshot,candidateFromMs:start+60000}),null);
});


test('foreground market recovery bypasses layout debounce but never provider cooldown',()=>{
 const {marketReconnectDelay,createMarketReconnectPolicy}=require('./liveStreamingCharts');
 let now=1000;const policy=createMarketReconnectPolicy(()=>now);
 assert.equal(marketReconnectDelay(policy.remaining()),750);
 assert.equal(marketReconnectDelay(policy.remaining(),true),0);
 policy.next('rate-limited',60000);policy.resume();
 assert.equal(marketReconnectDelay(policy.remaining(),true),60000);
 now+=59500;assert.equal(marketReconnectDelay(policy.remaining(),true),500);
 now+=500;assert.equal(marketReconnectDelay(policy.remaining(),true),0);
});

test('initial recovered price accepts only genuine fresh current-cycle notices and exact overlapping trade sequence',()=>{
 const {initialRecoveredPriceEvent}=require('./liveStreamingCharts');
 const at=Date.parse('2026-12-09T16:00:05Z'),id='CON.F.US.MGC.G27',ch={epoch:'epoch',sequence:7};
 const quote={ms:at,price:101,bid:100.9,ask:101.1};
 const trade={ms:at+1,price:102,volume:1,epoch:'epoch',sequence:7};
 const referenceQuote={ms:at,price:999,previousClose:998};
 const notice={contractId:id,quote,trades:[{...trade,ms:at-1},{...trade,epoch:'other'},{...trade,sequence:8},trade],referenceQuote};
 assert.deepEqual(initialRecoveredPriceEvent(notice,ch,at,at+2),{contractId:id,quote,trades:[trade],referenceQuote});
 for(const [q,t,received] of [[{...quote,ms:at-1},{...trade,ms:at-1},at+2],[{...quote,ms:at+4000},{...trade,ms:at+4000},at+2],[quote,trade,at+16001],[null,null,at+2]]){
  const row=initialRecoveredPriceEvent({contractId:id,quote:q,trades:t?[t]:[],referenceQuote},ch,at,received);
  assert.equal(row.quote,null);assert.deepEqual(row.trades,[]);assert.equal(row.referenceQuote,referenceQuote);
 }
 assert.deepEqual(initialRecoveredPriceEvent(notice,{epoch:null,sequence:7},at,at+2).trades,[]);
});

test('warm recovered initial frame supplies its fresh price without replaying snapshot volume',{timeout:6000},async()=>{
 const {createStreamingChartSource}=require('./liveStreamingCharts'),{practiceMarketReadiness}=require('./practiceMarketReadiness');
 const controller=new AbortController(),at=Date.parse('2026-12-09T16:00:05Z'),minute=Math.floor(at/60000)*60000,id='CON.F.US.MGC.G27',epoch='warm-epoch',contract={id,name:'MGCG7',tickSize:.1,tickValue:1,activeContract:true};
 const bar=(ms,price,volume)=>({time:ms/1000,open:price,high:price,low:price,close:price,volume});
 let now=at,historyReads=0,latest,send;
 const prefix=bar(minute-120000,98,30),prior=bar(minute-60000,99,20),partial=bar(minute,100,10),current={...partial,close:102,high:102,volume:12};
 const source=createStreamingChartSource({signal:controller.signal,now:()=>now,onChange:d=>{latest=Object.values(d.series)[0];},onStatus:()=>{},request:async(action)=>{
  if(action==='market-catalogue')return {contracts:[contract]};historyReads++;return {contractId:id,receivedAt:at,requestedEndAt:at,bars:[prefix,prior,partial],observedEpoch:epoch,observedFromMs:minute-60000};
 },readEvents:async(_ids,signal,accept)=>{
  send=accept;now=at+20;
  accept({status:'connected',continuity:1,snapshots:[{contractId:id,snapshot:{epoch,sequence:10,candidateFromMs:minute-3600000,capturedAtMs:now,invalid:false,bars:[prior,current]}}],events:[{contractId:id,quote:{ms:at+5,price:101,bid:100.9,ask:101.1},trades:[{ms:at-1,price:99,volume:1,epoch,sequence:9},{ms:at+10,price:102,volume:1,epoch,sequence:10}]}]});
  await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
 }});
 const wait=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,30));}throw Error('Fixture condition not reached');};
 try{
  await source.start();await wait(()=>latest?.continuity?.corrected===true);
  assert.equal(historyReads,1);assert.deepEqual(latest.candles,[prefix,prior,current]);assert.equal(latest.continuity.sequence,10);
  assert.deepEqual(latest.livePriceObservation,{contractId:id,price:102,observedAt:at+10,receivedAt:at+20});
  assert.deepEqual(latest.liveQuoteObservation,{contractId:id,bid:100.9,ask:101.1,observedAt:at+5,receivedAt:at+20});
  assert.equal(practiceMarketReadiness(true,latest,'MGC',id,now).ready,true);
  now+=1000;const next={...current,close:103,high:103,volume:13};
  send({status:'connected',events:[{contractId:id,quote:null,trades:[{ms:now,price:103,volume:1,epoch,sequence:11}]}],updates:[{contractId:id,update:{epoch,sequence:11,invalid:false,bars:[next]}}]});
  await wait(()=>latest?.candles.at(-1)?.close===103);
  assert.equal(latest.candles.at(-1).volume,13);assert.equal(latest.continuity.sequence,11);assert.equal(historyReads,1);
 }finally{controller.abort();}
});

test('a reader joining a running stream trades on the server newest quote only with the same epoch and while fresh',{timeout:12000},async()=>{
 const {createStreamingChartSource,initialLatestPriceEvent}=require('./liveStreamingCharts'),{practiceMarketReadiness}=require('./practiceMarketReadiness');
 const at=Date.parse('2026-12-29T11:47:30Z'),minute=Math.floor(at/60000)*60000,id='CON.F.US.MGC.G27',epoch='warm-epoch',contract={id,name:'MGCG7',tickSize:.1,tickValue:1,activeContract:true};
 const bar=(ms,price,volume)=>({time:ms/1000,open:price,high:price,low:price,close:price,volume});
 const run=async(latestEntry)=>{
  const controller=new AbortController();let now=at,latest;
  const prefix=bar(minute-120000,3605,30),prior=bar(minute-60000,3606,20),partial=bar(minute,3606.5,8),current={...partial,close:3606.9,high:3606.9,volume:10};
  const source=createStreamingChartSource({signal:controller.signal,now:()=>now,onChange:d=>{latest=Object.values(d.series)[0];},onStatus:()=>{},request:async action=>{
   if(action==='market-catalogue')return {contracts:[contract]};return {contractId:id,receivedAt:at,requestedEndAt:at,bars:[prefix,prior,partial],observedEpoch:epoch,observedFromMs:minute-60000};
  },readEvents:async(_ids,signal,accept)=>{
   now=at+20;
   accept({status:'connected',continuity:1,snapshots:[{contractId:id,snapshot:{epoch,sequence:10,candidateFromMs:minute-3600000,capturedAtMs:now,invalid:false,bars:[prior,current]}}],events:[],...(latestEntry?{latest:[latestEntry]}:{})});
   await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
  }});
  const wait=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,30));}throw Error('Fixture condition not reached');};
  try{await source.start();await wait(()=>latest?.continuity?.corrected===true);return {series:latest,now};}finally{controller.abort();}
 };
 const quote={ms:at-4000,price:3606.9,bid:3606.8,ask:3607};
 const warm=await run({contractId:id,epoch,quote});
 assert.deepEqual(warm.series.livePriceObservation,{contractId:id,price:3606.9,observedAt:at-4000,receivedAt:at+20});
 assert.equal(practiceMarketReadiness(true,warm.series,'MGC',id,warm.now).ready,true);
 const traced=require('./tradingDiagnostics').report().events.filter(e=>e.event==='market-price');
 assert.deepEqual(traced.at(-1),{...traced.at(-1),source:'server-latest',fresh:true,ageMs:4020,sinceConnectMs:20});
 for(const entry of [null,{contractId:id,epoch:'other-epoch',quote},{contractId:id,epoch,quote:{...quote,ms:at-16000}}]){
  const cold=await run(entry);
  assert.equal(cold.series.livePriceObservation,null);
  assert.equal(practiceMarketReadiness(true,cold.series,'MGC',id,cold.now).ready,false);
 }
 assert.equal(initialLatestPriceEvent({contractId:id,epoch,quote},{epoch:null},at),null);
 assert.equal(initialLatestPriceEvent({contractId:id,epoch,quote:{...quote,price:Number.NaN}},{epoch},at),null);
});

test('a chart opened while the market is closed shows the saved daily change without opening a stream',{timeout:6000},async()=>{
 const {createStreamingChartSource}=require('./liveStreamingCharts'),{marketDailyChange}=require('./marketDailyChange');
 const controller=new AbortController(),at=Date.parse('2026-12-31T23:13:00Z'),end=Date.parse('2026-12-31T22:00:00Z'),id='CON.F.US.MGC.G27',contract={id,name:'MGCG7',tickSize:.1,tickValue:1,activeContract:true};
 let latest,streams=0,asked=0;
 const source=createStreamingChartSource({signal:controller.signal,now:()=>at,onChange:d=>{latest=Object.values(d.series)[0];},onStatus:()=>{},readEvents:async()=>{streams++;},request:async action=>{
  if(action==='market-catalogue')return {contracts:[contract]};
  if(action==='market-day-changes'){asked++;return {changes:[{contractId:id,previousClose:3533.5,referenceMs:end-1000,price:3589,priceMs:end-1000}]};}
  return {contractId:id,receivedAt:at,requestedEndAt:at,bars:[{time:end/1000-60,open:3589.5,high:3590.1,low:3589,close:3589,volume:3}]};
 }});
 try{
  await source.start();
  for(let i=0;i<100&&!latest?.savedDayChange;i++)await new Promise(r=>setTimeout(r,20));
  const change=marketDailyChange({market:latest.market,series:latest,live:true,at:at/1000});
  assert.equal(change.percent.toFixed(2),'1.57');assert.equal(streams,0);assert.equal(asked,1);assert.equal(latest.livePriceObservation,null);
 }finally{controller.abort();}
});
