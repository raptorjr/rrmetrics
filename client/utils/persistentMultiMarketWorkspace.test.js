const {test}=require('node:test');
const assert=require('node:assert/strict');
const {usePersistentMultiMarket,executionMarkets,loadPersistentMarketReplay,workspaceSnapshot,createCheckpointWriter}=require('./persistentMultiMarketWorkspace');
const {submitLifecycleOrder,advanceLifecycleFrame}=require('./multiMarketLifecycle');
const {practiceBarTransform}=require('./replayPracticeMask');
const {replayMarketSymbol}=require('./replayChartMarkets');
const t=Date.parse('2026-01-05T15:00:00Z'),iso=ms=>new Date(ms).toISOString();
const session={id:'s',mode:'backtest',sequence:1,startTime:iso(t),endTime:iso(t+240000),startingBalance:10000,revision:0,checkpoint:null,riskProfile:null};
const instruments=['MNQ','MGC'];
const datasets=instruments.map(instrument=>({instrument,source_symbol:'',timeframe:'1m',data_kind:'ohlcv',start_time:session.startTime,end_time:session.endTime}));
function fixture(){
 const hashes={MNQ:'a'.repeat(64),MGC:'b'.repeat(64)},requests=[];
 const bars=Object.fromEntries(instruments.map((instrument,i)=>[instrument,Array.from({length:5},(_,j)=>({timestamp:t+j*60000,open:100+100*i+j,high:100+100*i+j,low:100+100*i+j,close:100+100*i+j,volume:1}))]));
 const request=async url=>{
  const q=new URLSearchParams(url.split('?')[1]),instrument=q.get('instrument');
  const data=bars[instrument];requests.push({instrument,index:q.has('replayIndex'),start:q.get('start')});
  if(q.has('replayIndex'))return {ok:true,json:async()=>({replaySource:hashes[instrument],totalBars:5,pages:[{firstIndex:0,count:2,startTime:iso(t),endTime:iso(t+60000)},{firstIndex:2,count:2,startTime:iso(t+120000),endTime:iso(t+180000)},{firstIndex:4,count:1,startTime:iso(t+240000),endTime:iso(t+240000)}]})};
  return {ok:true,json:async()=>({replaySource:hashes[instrument],bars:data.filter(b=>b.timestamp>=Date.parse(q.get('start'))&&b.timestamp<=Date.parse(q.get('end')))})};
 };
 return {request,hashes,requests};
}
const ticket={speed:83,quantity:1,quantityPresets:[1,2,3,5,10],orderType:'market',orderPrice:''};
const selection={strategy:null,policy:'fixed',answers:[]};
test('new eligible sessions choose the multi-market workspace without converting V1 or guessing required practice contracts',()=>{
 assert.equal(usePersistentMultiMarket(datasets,session),true);
 assert.equal(usePersistentMultiMarket(datasets.slice(0,1),session),true);
 assert.equal(usePersistentMultiMarket([{...datasets[0],source_symbol:'A'},{...datasets[0],source_symbol:'B'}],session),false);
 const single={...session,mode:'practice',requiredMarkets:['MNQ']};
 assert.equal(usePersistentMultiMarket(datasets,single),true);
 const dev={...single,developmentTest:true,requiredMarkets:null};
 assert.equal(usePersistentMultiMarket(datasets,dev),true);
 assert.deepEqual(executionMarkets(datasets,dev).map(m=>m.instrument),['MNQ']);
 assert.equal(usePersistentMultiMarket(datasets,{...dev,sequence:2,priorSetup:{marketKey:'MNQ::'}}),true);
 assert.equal(usePersistentMultiMarket(datasets,{...single,sequence:2,priorSetup:{marketKey:'MGC::'}}),false);
 assert.equal(usePersistentMultiMarket(datasets,{...session,checkpoint:{version:1}}),false);
 assert.equal(usePersistentMultiMarket([],{...session,checkpoint:{version:2}}),true);
 assert.equal(usePersistentMultiMarket([],{...session,checkpoint:{version:3}}),true);
 assert.equal(usePersistentMultiMarket(datasets,{...session,mode:'practice',sequence:2,requiredMarkets:instruments}),false);
 assert.equal(usePersistentMultiMarket(datasets,{...session,mode:'practice',sequence:2,priorSetup:{executionVersion:2}}),true);
 assert.throws(()=>executionMarkets([...datasets,{...datasets[0],source_symbol:'alternate'}],{...session,mode:'practice',requiredMarkets:instruments}),/unambiguous/);
});
test('persistent host shares bounded masked loaders with chart series and restores exact cursor without replaying trades',async()=>{
 const {request,hashes,requests}=fixture();
 const practice={...session,mode:'practice',requiredMarkets:instruments,mask:{version:1,hideDates:true,shiftPrices:true}};
 const loaded=await loadPersistentMarketReplay(datasets,practice,request);
 assert.equal(loaded.state.clock,t/1000+60);assert.equal(loaded.cursor.sources.length,2);
 for(const [i,m] of loaded.markets.entries()){
  assert.strictEqual(loaded.series[replayMarketSymbol(m)].loader,loaded.sources[i].loader);
  assert.equal(loaded.sources[i].loader.candles.length,0);
  assert.equal(loaded.series[replayMarketSymbol(m)].fingerprint,hashes[m.instrument]);
 }
 assert.ok(requests.filter(r=>!r.index).every(r=>Date.parse(r.start)<=t+60000));
 let state=(await submitLifecycleOrder(loaded.merged,loaded.state,loaded.cursor,'MNQ::',{type:'market',direction:'long',quantity:1},{profile:null,session:practice,events:[]})).state;
 state=(await submitLifecycleOrder(loaded.merged,state,loaded.cursor,'MGC::',{type:'limit',direction:'short',quantity:1,price:state.books[1].lastBar.close+1},{profile:null,session:practice,events:[]})).state;
 state=(await submitLifecycleOrder(loaded.merged,state,loaded.cursor,'MGC::',{type:'limit',direction:'short',quantity:1,price:state.books[1].lastBar.close+2},{profile:null,session:practice,events:[]})).state;
 const snapshot=workspaceSnapshot({state,cursor:loaded.cursor,session:practice,layout:{v:1,kind:'grid',cells:[{}]},ticket,riskEvents:[],selection,management:[]});
 assert.equal(snapshot.checkpoint.maskVersion,1);assert.equal(snapshot.checkpoint.speed,83);
 assert.equal(snapshot.checkpoint.books[0].position.instrument,'MNQ');
 assert.equal(snapshot.checkpoint.version,3);
 assert.equal(snapshot.checkpoint.books[1].pendingOrders[0].instrument,'MGC');
 assert.equal(snapshot.checkpoint.books[1].pendingOrders.length,2);
 const saved={...practice,checkpoint:snapshot.checkpoint,trades:snapshot.trades};
 const restored=await loadPersistentMarketReplay(datasets,saved,request);
 assert.deepEqual(restored.state,JSON.parse(JSON.stringify(state)));
 assert.deepEqual(restored.cursor,loaded.cursor);
 assert.equal(restored.freshLayout,false);
 hashes.MNQ='c'.repeat(64);
 await assert.rejects(loadPersistentMarketReplay(datasets,saved,request),/identity or fingerprint/);
 await assert.rejects(loadPersistentMarketReplay([datasets[0]],saved,request),/Original saved/);
});
test('revision writer deduplicates unchanged snapshots, serializes writes and stops permanently on conflict',async()=>{
 const calls=[];let release;
 const writer=createCheckpointWriter(4,async payload=>{calls.push(payload);if(calls.length===1)await new Promise(r=>{release=r;});return {ok:calls.length!==3,status:calls.length===3?409:200,json:async()=>calls.length===3?{error:'Changed on another device'}:{revision:payload.revision+1}};});
 const payload={checkpoint:{version:2},trades:[]};
 const first=writer.save(payload);
 await assert.rejects(writer.save(payload),/already in progress/);
 release();assert.deepEqual(await first,{revision:5});
 assert.deepEqual(await writer.save(payload),{revision:5});assert.equal(calls.length,1);
 writer.assigned(6);
 assert.deepEqual(await writer.save(payload,[{tradeId:'replay-1'}]),{revision:7});assert.equal(calls[1].revision,6);
 await assert.rejects(writer.save({...payload,trades:[{}]}),/Changed/);assert.equal(writer.conflict,true);
 await assert.rejects(writer.save(payload),/Reopen/);assert.equal(calls.length,3);assert.equal(writer.revision,7);
});

test('persistent workspace upgrades V2 books without rewriting old fills or the working order',async()=>{
 const {createMultiMarketReplay,advanceMarketFrame,submitMarketReplayOrder}=require('./multiMarketReplay');
 const {createMarketExecutionCheckpoint,validateMarketExecution}=require('./multiMarketCheckpoint');
 const {request}=fixture();
 const loaded=await loadPersistentMarketReplay(datasets,session,request);
 const first=await loaded.merged.nextFrame(loaded.merged.initial());
 let state=advanceMarketFrame(createMultiMarketReplay(loaded.sources),first.clock,first.events).state;
 state=submitMarketReplayOrder(state,'MNQ::',{type:'market',direction:'long',quantity:1}).state;
 state=submitMarketReplayOrder(state,'MGC::',{type:'limit',direction:'short',quantity:1,price:201}).state;
 const v2=createMarketExecutionCheckpoint(state,first.checkpoint);
 assert.equal(v2.version,2);
 const resumed=await loadPersistentMarketReplay(datasets,{...session,checkpoint:v2,trades:state.trades},request);
 const v3=createMarketExecutionCheckpoint(resumed.state,resumed.cursor);
 assert.equal(v3.version,3);
 const oldNq=v2.books.find(b=>b.key==='MNQ::'),newNq=v3.books.find(b=>b.key==='MNQ::');
 const oldGold=v2.books.find(b=>b.key==='MGC::'),newGold=v3.books.find(b=>b.key==='MGC::');
 assert.deepEqual(newNq.position.fills,oldNq.position.fills);
 assert.equal(newGold.pendingOrders[0].id,oldGold.pendingOrder.id);
 assert.equal(newGold.pendingOrders[0].triggerPrice,oldGold.pendingOrder.triggerPrice);
 assert.equal(newGold.pendingOrders[0].intent,'entry');
 assert.deepEqual(v3.cursor,v2.cursor);
 validateMarketExecution(v3,state.trades);
});

test('empty navigation preserves the global sequence, exact marks and all source identities',async()=>{
 const {emptyNavigationState,canNavigateBacktest}=require('./persistentMultiMarketWorkspace');
 const {validateMarketNavigation,validateMarketExecutionTransition}=require('./multiMarketCheckpointTransition');
 const {createMarketExecutionCheckpoint}=require('./multiMarketCheckpoint');
 const {submitMarketReplayOrder,cancelMarketReplayOrder}=require('./multiMarketReplay');
 const {request}=fixture(),loaded=await loadPersistentMarketReplay(datasets,session,request);
 let s=submitMarketReplayOrder(loaded.state,'MNQ::',{type:'limit',direction:'long',quantity:1,price:99}).state;
 assert.equal(canNavigateBacktest(session,s,[],[]),false);
 s=cancelMarketReplayOrder(s,'MNQ::','replay-1').state;
 assert.equal(canNavigateBacktest(session,s,[],[]),true);
 assert.equal(canNavigateBacktest({...session,mode:'practice'},s,[],[]),false);
 assert.equal(canNavigateBacktest(session,s,[{}],[]),false);
 const first=createMarketExecutionCheckpoint(s,loaded.cursor);
 const later=await emptyNavigationState(loaded,s,loaded.merged.firstClock+120,session,null,'seek');
 const laterCp=createMarketExecutionCheckpoint(later.state,later.cursor);
 assert.equal(later.state.sequence,1);
 assert.equal(validateMarketNavigation(first,[],laterCp,[],'seek'),true);
 assert.equal(validateMarketNavigation(laterCp,[],first,[],'seek'),true);
 assert.throws(()=>validateMarketExecutionTransition(laterCp,[],first,[]),/cannot rewind/);
 const traded=submitMarketReplayOrder(later.state,'MNQ::',{type:'market',direction:'long',quantity:1}).state;
 const open=createMarketExecutionCheckpoint(traded,later.cursor);
 await assert.rejects(emptyNavigationState(loaded,traded,loaded.merged.firstClock,session,null,'seek'),/Cannot seek/);
 const restarted=await emptyNavigationState(loaded,traded,loaded.merged.firstClock,session,null,'restart');
 const reset=createMarketExecutionCheckpoint(restarted.state,restarted.cursor);
 assert.equal(reset.orderSequence,2);
 assert.equal(validateMarketNavigation(open,[],reset,[],'restart'),true);
 assert.throws(()=>validateMarketNavigation(open,[],reset,[],'seek'),/Cannot seek|sequence/);
 await assert.rejects(emptyNavigationState(loaded,traded,loaded.merged.firstClock,{...session,mode:'practice'},null,'restart'),/forward-only/);
});

test('flat unrestricted forward jumps preserve the full execution state and match sequential lifecycle processing',async()=>{
 const {canSkipIdleFrames,advanceIdleToClock}=require('./persistentMultiMarketWorkspace');
 const {submitMarketReplayOrder,closeMarketReplayPosition,marketBook}=require('./multiMarketReplay');
 const {createMarketExecutionCheckpoint}=require('./multiMarketCheckpoint');
 const {validateMarketExecutionTransition}=require('./multiMarketCheckpointTransition');
 const {RULES}=require('./personalRisk');
 const {request}=fixture(),loaded=await loadPersistentMarketReplay(datasets,session,request);
 let s=submitMarketReplayOrder(loaded.state,'MNQ::',{type:'market',direction:'long',quantity:1}).state;
 assert.equal(canSkipIdleFrames(s,session,null),false);
 s=closeMarketReplayPosition(s,'MNQ::',marketBook(s,'MNQ::').position.id).state;
 const profile={id:'custom',version:1,rules:Object.fromEntries(RULES.map(([id])=>[id,{mode:id==='dailyLoss'?'lock':'off',unit:'usd',value:100}]))};
 assert.equal(canSkipIdleFrames(s,session,profile),false);
 assert.equal(canSkipIdleFrames(s,session,null,true),false);
 const order=submitMarketReplayOrder(s,'MGC::',{type:'limit',direction:'short',quantity:1,price:203}).state;
 assert.equal(canSkipIdleFrames(order,session,null),false);
 const prior=createMarketExecutionCheckpoint(s,loaded.cursor);
 const practice={...session,mode:'practice'};
 const result=await advanceIdleToClock(loaded,s,loaded.merged.endClock,practice,null,[]);
 let sequential={state:s,cursor:loaded.cursor,risk:{events:[]}};
 while(sequential.cursor.clock<loaded.merged.endClock)sequential=await advanceLifecycleFrame(loaded.merged,sequential.state,sequential.cursor,{session:practice,profile:null,events:sequential.risk.events});
 assert.deepEqual(result.state,sequential.state);assert.deepEqual(result.cursor,sequential.cursor);
 assert.deepEqual(result.risk,sequential.risk);assert.deepEqual(result.endedMarkets,sequential.endedMarkets);
 assert.equal(validateMarketExecutionTransition(prior,s.trades,createMarketExecutionCheckpoint(result.state,result.cursor),result.state.trades),true);
 await assert.rejects(advanceIdleToClock(loaded,result.state,loaded.merged.firstClock,practice,null,[]),/not allowed/);
 await assert.rejects(advanceIdleToClock(loaded,s,loaded.merged.endClock,practice,profile,[]),/not allowed/);
});


test('single-source shared workspace starts V3, persists multiple orders, restores and settles the exact source',async()=>{
 const {request}=fixture();
 const single=datasets.slice(0,1),loaded=await loadPersistentMarketReplay(single,session,request);
 assert.equal(loaded.markets.length,1);assert.equal(loaded.state.books.length,1);
 let state=loaded.state;
 const ctx={profile:null,session,events:[]};
 for(const price of [98,99]){
  const result=await submitLifecycleOrder(loaded.merged,state,loaded.cursor,'MNQ::',{type:'limit',direction:'long',quantity:1,price},ctx);
  assert.equal(result.error,undefined);state=result.state;
 }
 const payload=workspaceSnapshot({state,cursor:loaded.cursor,session,layout:{v:1,kind:'grid',cells:[{}]},ticket,riskEvents:[],selection,management:[]});
 assert.equal(payload.checkpoint.version,3);assert.equal(payload.checkpoint.books[0].pendingOrders.length,2);
 const resumed=await loadPersistentMarketReplay(single,{...session,checkpoint:payload.checkpoint,trades:payload.trades},request);
 assert.deepEqual(resumed.state,JSON.parse(JSON.stringify(state)));
 assert.deepEqual(resumed.cursor,loaded.cursor);
 let r={state:resumed.state,cursor:resumed.cursor,finished:false};
 while(!r.finished){r=await advanceLifecycleFrame(resumed.merged,r.state,r.cursor,ctx);assert.equal(r.error,undefined);}
 assert.equal(r.state.books[0].pendingOrders.length,0);
 assert.equal(r.state.books[0].position,null);
 assert.equal(r.cursor.clock,resumed.merged.endClock);
});


test('single-root Practice retains covered context charts without granting them execution books',async()=>{
 const {request}=fixture();
 const practice={...session,mode:'practice',requiredMarkets:['MNQ']};
 const loaded=await loadPersistentMarketReplay(datasets,practice,request);
 assert.deepEqual(loaded.markets.map(m=>m.instrument),['MNQ']);
 assert.deepEqual(loaded.chartMarkets.map(m=>m.instrument).sort(),['MGC','MNQ']);
 assert.equal(Object.keys(loaded.series).length,1);
 assert.equal(loaded.state.books.length,1);
 const dev=await loadPersistentMarketReplay(datasets,{...practice,developmentTest:true,requiredMarkets:null},request);
 assert.deepEqual(dev.chartMarkets.map(m=>m.instrument),['MNQ']);
});
