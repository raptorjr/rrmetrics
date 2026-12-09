const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createPositionProjection}=require('./livePositionProjection');
const contractId='CON.F.US.MGC.G27';
const position=(size=1,averagePrice=3816,id=23)=>({id,contractId,side:'Short',size,averagePrice});
const event=(p=position(),accountId=7,createdAt=1000,id=p?.id??23)=>({id,accountId,contractId,createdAt,position:p});
const snapshot=(positions=[],other=[])=>({accounts:[{id:7},{id:8}],snapshots:[{accountId:7,positions,orders:[]},{accountId:8,positions:other,orders:[]}],knownMarkets:{}});
test('open, add, reduce and close immediately across projected charts; old in-flight REST cannot undo them',()=>{
 const p=createPositionProjection(),base=snapshot([],[position(4)]);
 const barrier=p.barrier();
 for(const size of [1,2,1]){p.apply(base,[event(position(size))]);assert.equal(p.project(base).snapshots[0].positions[0].size,size);}
 p.apply(base,[event(null)]);const late=snapshot([position(2)],[position(4)]);p.reconcile(late,barrier);
 assert.equal(p.project(late).snapshots[0].positions.length,0);assert.equal(p.project(late).snapshots[1].positions[0].size,4);
 p.apply(late,[event(position())]);assert.equal(p.project(late).snapshots[0].positions.length,0);
 p.reconcile(base,p.barrier());assert.equal(p.stats().pending,0);
});
test('new position cannot be closed by old identity, account and delivery isolation; reconcile and reset fall back to REST',()=>{
 const p=createPositionProjection(),base=snapshot([position()]);
 p.apply(base,[event(position(2)),event(position(4),9),event(null,7,1000,99)]);
 assert.equal(p.project(base).snapshots[0].positions[0].size,2);
 p.reconcile(base,p.barrier());assert.equal(p.project(base).snapshots[0].positions[0].size,2);
 p.reconcile(base,p.barrier());assert.equal(p.project(base),base);
 p.apply(base,[event(position(3))]);p.reset();assert.equal(p.project(base),base);
});
