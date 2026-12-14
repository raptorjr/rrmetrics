const test=require('node:test'),assert=require('node:assert/strict');
const {snapshot,mergeSharedDrawings,acceptSharedDrawingResponse}=require('./sharedLiveDrawings');
test('ordinary drawing sync never replaces scanner-owned lines or mutates source snapshots',()=>{
 const ordinary={id:'tc_drawing_1',type:'horizontalLine',anchors:[{time:1700000000000,price:100}]},linked={...ordinary,id:'rr-level-12345678-1234-1234-1234-123456789abc'};
 const saved=snapshot([ordinary,linked]);assert.deepEqual(saved,[ordinary]);saved[0].anchors[0].price=101;assert.equal(ordinary.anchors[0].price,100);
 assert.deepEqual(mergeSharedDrawings([ordinary,linked],saved),[saved[0],linked]);
 assert.equal(acceptSharedDrawingResponse({revision:1,drawings:[linked]}),false);
 assert.equal(acceptSharedDrawingResponse({revision:1,drawings:saved}),true);
});

test('unchanged shared drawings do not replace or reorder an interleaved native drawing list',()=>{const a={id:'ordinary',anchors:[{price:10}]},b={id:'rr-level-12345678-1234-1234-1234-123456789abc',anchors:[{price:20}]},list=[b,a];assert.equal(mergeSharedDrawings(list,[a]),list);});
