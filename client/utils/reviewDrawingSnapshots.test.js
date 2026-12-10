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
