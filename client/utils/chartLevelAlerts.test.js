const test=require('node:test'),assert=require('node:assert/strict');
const {isLinkedId,levelDrawing,linkedRows,reconcileLinkedDrawings}=require('./chartLevelAlerts');
const id='rr-level-12345678-1234-1234-1234-123456789abc';
const ordinary={id:'drawing-1',type:'horizontalLine',anchors:[{price:99,time:1700000000}]};
const row={drawing_id:id,drawing_type:'horizontalRay',drawing_time:1700000060,level:100,name:'High',source_id:'one',contract_id:'exact'};
test('only horizontal price-pane tools can create native scanner rules',()=>{
 assert.equal(levelDrawing(ordinary).level,99);
 for(const d of [{...ordinary,type:'trendLine'},{...ordinary,paneId:'volume'},{...ordinary,anchors:[{price:NaN,time:1}]}])assert.equal(levelDrawing(d),null);
 assert.equal(isLinkedId(ordinary.id),false);assert.equal(isLinkedId(id),true);
});
test('reconcile only linked drawings from the exact source and delivery, with idempotent restoration',()=>{
 const data={alerts:[row,{...row,source_id:'another'}]};
 const scoped=linkedRows(data,'one','exact');
 const first=reconcileLinkedDrawings([ordinary],scoped);
 assert.equal(first.length,2);assert.equal(first[0],ordinary);assert.equal(first[1].id,id);
 assert.equal(reconcileLinkedDrawings(first,scoped),first);
 const moved=reconcileLinkedDrawings(first,[{...row,level:101}]);
 assert.equal(moved[1].anchors[0].price,101);assert.equal(moved[0],ordinary);
 assert.deepEqual(reconcileLinkedDrawings(moved,[]),[ordinary]);
 assert.deepEqual(linkedRows(data,'one','different'),[]);
});
