const {test}=require('node:test');const assert=require('node:assert/strict');
const {createDrawingSnapshotQueue,selectReviewDrawingSnapshot}=require('./reviewDrawingSnapshots');
const marketKey='MGC::MGCZ26',fill=(kind,time)=>({kind,time}),entry=fill('entry',10),exit=fill('exit',30);
test('capture only new fills by exact market, deep-copy drawings, keep retry batch until acknowledged',()=>{
 const q=createDrawingSnapshotQueue(),drawings=[{id:'line',type:'horizontalLine',anchors:[{price:100,time:10000}]}],open={id:'a',marketKey,fills:[entry]},closed={...open,fills:[entry,exit]};
 q.collect([], [open],key=>{assert.equal(key,marketKey);return drawings;});
 drawings[0].anchors[0].price=200;
 q.collect([open],[closed],()=>[]);
 const batch=q.batch();assert.equal(batch.length,2);assert.equal(batch[0].drawings[0].anchors[0].price,100);assert.deepEqual(batch[1].drawings,[]);
 q.collect([closed],[closed],()=>{throw Error('not a new fill');});assert.deepEqual(q.batch(),batch);
 q.acknowledge(batch);assert.deepEqual(q.batch(),[]);
 q.collect([], [{...open,id:'b'}],()=>null);assert.equal(q.batch().length,0);
 q.collect([], [{...open,id:'c'}],()=>[{text:'x'.repeat(40000)}]);assert.equal(q.omitted,1);
});
test('never show later or wrong-contract drawings; empty observations differ from missing evidence',()=>{
 const trade={id:'a',marketKey,fills:[entry,fill('entry',20),exit]},snapshots=trade.fills.map((f,i)=>({tradeId:'a',marketKey,fillIndex:i,time:f.time,drawings:i===2?[]:[{id:String(i)}]}));
 assert.equal(selectReviewDrawingSnapshot(snapshots,trade,{stage:'entry',fillIndex:1},15),null);
 assert.equal(selectReviewDrawingSnapshot(snapshots,trade,{stage:'entry',fillIndex:0},10),snapshots[0]);
 assert.equal(selectReviewDrawingSnapshot(snapshots,trade,{stage:'management'},20),snapshots[0]);
 assert.equal(selectReviewDrawingSnapshot(snapshots,trade,{stage:'management'},21),snapshots[1]);
 assert.equal(selectReviewDrawingSnapshot(snapshots,trade,{stage:'full'},30),snapshots[2]);
 assert.equal(selectReviewDrawingSnapshot([{...snapshots[0],marketKey:'MNQ::'}],trade,{stage:'entry',fillIndex:0},10),null);
});

test('ordinary replay frames do not inspect historical fills or capture drawings',()=>{
 const q=createDrawingSnapshotQueue(),open={id:'a',marketKey,fills:[entry]},history=[{id:'old',get fills(){throw Error('historical fills must not be scanned');}}];
 const before={books:[{position:open}],trades:history};
 q.collectTransition(before,{books:[{position:{...open}}],trades:history},()=>{throw Error('no new fill');});
 assert.equal(q.omitted,0);assert.equal(q.batch().length,0);
 q.collectTransition(before,{books:[{position:null}],trades:[...history,{...open,fills:[entry,exit]}]},()=>[]);
 assert.equal(q.batch().length,1);assert.equal(q.batch()[0].fillIndex,1);
});

test('delayed entry and scale-in expose fill observations only at their own execution stage',()=>{
 const {reviewDecisions}=require('./replayReviewChart');
 const trade={id:'a',marketKey,entryTime:10,exitTime:30,fills:[{...entry,strategyEvidence:{submittedAt:5}},{...fill('entry',20),strategyEvidence:{submittedAt:15}},exit]};
 const snapshots=trade.fills.map((f,i)=>({tradeId:trade.id,marketKey,time:f.time,fillIndex:i,drawings:[{id:String(i)}]}));
 const steps=reviewDecisions(trade);
 assert.deepEqual(steps.map(s=>s.label),['Entry','Entry fill','Scale-in 1','Scale-in 1 fill','Management','Exit','Full trade']);
 for(const i of [0,2])assert.equal(selectReviewDrawingSnapshot(snapshots,trade,steps[i],steps[i].time),null);
 for(const [step,index] of [[1,0],[3,1]])assert.equal(selectReviewDrawingSnapshot(snapshots,trade,steps[step],steps[step].time),snapshots[index]);
});

test('submission and fill share bounded retry queue but have independent identities',()=>{
 const q=createDrawingSnapshotQueue(),drawings=[{id:'original'}];
 q.collectSubmission('replay-1',marketKey,5,()=>drawings);
 drawings[0].id='changed';
 q.collectSubmission('replay-1',marketKey,5,()=>drawings);
 const trade={id:'replay-1',marketKey,entryTime:10,exitTime:30,fills:[entry,exit]};
 q.collect([], [trade],()=>[]);
 const batch=q.batch();assert.equal(batch.length,3);assert.equal(batch[0].drawings[0].id,'original');
 q.acknowledge(batch.slice(0,1));assert.equal(q.batch().length,2);
 const snapshot={kind:'submission',tradeId:trade.id,fillIndex:0,marketKey,time:5,drawings:[]};
 const fillSnapshot=batch[1],all=[snapshot,fillSnapshot];
 const {reviewDecisions}=require('./replayReviewChart');
 const steps=reviewDecisions(trade,all);
 assert.equal(steps[0].time,5);assert.equal(steps[1].label,'Entry fill');
 assert.equal(selectReviewDrawingSnapshot(all,trade,steps[0],5),snapshot);
 assert.equal(selectReviewDrawingSnapshot(all,trade,steps[1],10),fillSnapshot);
 assert.equal(selectReviewDrawingSnapshot([snapshot],trade,{stage:'management'},20),null);
 assert.equal(reviewDecisions(trade,[{...snapshot,marketKey:'other'}])[0].time,10);
});

test('chart evidence deep copies original indicator setup and preserves drawings on oversized setup',()=>{
 const q=createDrawingSnapshotQueue(),trade={id:'a',marketKey,fills:[entry]},setup={indicators:[{id:'ema',instanceId:'i',params:{period:20}}],timeframe:'5m'};
 q.collect([], [trade],()=>({drawings:[],chartSetup:setup}));
 setup.indicators[0].params.period=100;
 assert.equal(q.batch()[0].chartSetup.indicators[0].params.period,20);
 q.collect([], [{...trade,id:'b'}],()=>({drawings:[],chartSetup:{...setup,indicators:[{id:'x',params:{text:'a'.repeat(40000)}}]}}));
 assert.equal(q.batch()[1].chartSetup,undefined);assert.deepEqual(q.batch()[1].drawings,[]);
});
