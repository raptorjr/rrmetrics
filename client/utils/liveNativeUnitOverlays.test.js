const {test}=require('node:test');const assert=require('node:assert/strict');
const {projectLiveAccountOverlays}=require('./liveAccountOverlays');
const {aggregateNativeUnitOrders,enableNativeUnitDrag,nativeMoveIntent}=require('./liveNativeUnitOverlays');
const accountId=7,contractId='CON.F.US.MGC.G27',tickSize=.1;
const markets=[{key:contractId,displaySymbol:'MGCG7'}];
function fixture(short=false){
 const side=short?'Buy':'Sell';
 const positions=[{id:77,contractId,side:short?'Short':'Long',size:3,averagePrice:3780}];
 const orders=Array.from({length:3},(_,i)=>{const parentOrderId=10+i*10;return [{id:parentOrderId+1,contractId,parentOrderId,linkedOrderId:null,side,size:1,type:4,status:1,fillVolume:0,stopPrice:short?3800:3760},{id:parentOrderId+2,contractId,parentOrderId,linkedOrderId:parentOrderId+1,side,size:1,type:1,status:1,fillVolume:0,limitPrice:short?(i===2?3750:3760):(i===2?3810:3800)}];}).flat();
 const snapshot={accountId,orderCoverage:'complete',positions,orders,error:null};
 const project=s=>projectLiveAccountOverlays({active:true,paperActive:false,state:{selected:String(accountId),accounts:[{id:accountId}],snapshot:s,sync:'current',stream:'connected'},markets}).bySymbol.MGCG7;
 return {snapshot,project,book:project(snapshot)};
}
const aggregate=(book,snapshot)=>aggregateNativeUnitOrders({book,snapshot,accountId,tickSize});
test('native candidate book aggregates only exact same-price levels, retaining explicit member IDs and read-only state',()=>{
 for(const short of [false,true]){
  const {snapshot,book}=fixture(short);const result=aggregate({...book,practiceEditable:true},snapshot);
  assert.equal(result.nativeUnitAggregate,true);assert.equal(result.practiceEditable,false);assert.equal(result.positions,book.positions);
  assert.equal(result.orders.length,3);assert.equal(book.orders.length,6);assert.equal(snapshot.orders.length,6);
  const stops=result.orders.filter(o=>o.meta.nativeRole==='SL'),targets=result.orders.filter(o=>o.meta.nativeRole==='TP');
  assert.equal(stops.length,1);assert.equal(stops[0].quantity,3);assert.deepEqual(stops[0].meta.memberIds,[11,21,31]);assert.deepEqual(targets.map(o=>o.quantity).sort(),[1,2]);
  assert.ok(result.orders.every(o=>o.id.startsWith('rr-native-display:')&&!o.draggable&&!o.quantityEditable&&!o.quantitySplitDraggable));
  const shuffled={...snapshot,orders:snapshot.orders.slice().reverse()};
  assert.deepEqual(aggregate(fixture(short).project(shuffled),shuffled).orders,result.orders);
 }
});
test('stale, incomplete, inconsistent, unlinked, off-tick and foreign exposure fall back to original raw lines',()=>{
 const {snapshot,book,project}=fixture();
 assert.equal(aggregate({...book,fresh:false},snapshot),null);
 assert.equal(aggregate({...book,positions:[{...book.positions[0],quantity:2}]},snapshot),null);
 for(const change of [{orderCoverage:'open-only'},{accountId:8},{error:'failed'},{orders:snapshot.orders.slice(1)},{orders:snapshot.orders.map(o=>({...o,linkedOrderId:null}))},{orders:snapshot.orders.map((o,i)=>i===0?{...o,stopPrice:3760.05}:o)},{orders:snapshot.orders.map((o,i)=>i===1?{...o,linkedOrderId:21}:o)},{orders:snapshot.orders.map((o,i)=>i===0?{...o,status:8}:o)},{orders:snapshot.orders.map((o,i)=>i===0?{...o,fillVolume:1}:o)},{orders:[...snapshot.orders,{...snapshot.orders[0],id:99,contractId:'OTHER'}]},{positions:[...snapshot.positions,{...snapshot.positions[0],id:88,contractId:'OTHER'}]}]){
  const next={...snapshot,...change};assert.equal(aggregate(project(next)??book,next),null);
 }
});

test('only enabled current aggregate IDs accept exact drag intents; stale book and changed quantities fail',()=>{
 const {book,snapshot,project}=fixture();
 const raw=aggregate(book,snapshot),active=enableNativeUnitDrag(raw,true),o=active.orders.find(o=>o.meta.nativeRole==='TP'&&o.quantity===2);
 const payload={orderId:o.id,previousPrice:o.price,newPrice:o.price+1,quantity:2,moveQuantity:1};
 assert.equal(nativeMoveIntent(raw,payload,true),null);
 assert.equal(nativeMoveIntent(active,payload,true).moveQuantity,1);
 assert.equal(nativeMoveIntent(active,payload,false).moveQuantity,2);
 assert.equal(nativeMoveIntent(active,{...payload,quantity:3},true),null);
 assert.equal(nativeMoveIntent(active,{...payload,previousPrice:o.price+.1},true),null);
 const changed={...snapshot,orders:snapshot.orders.map((o,i)=>i===0?{...o,stopPrice:o.stopPrice-.1}:o)};
 assert.equal(nativeMoveIntent(enableNativeUnitDrag(aggregate(project(changed),changed),true),payload,true),null);
 assert.ok(active.orders.every(o=>o.draggable&&o.quantitySplitDraggable&&!o.quantityEditable));
});

test('native merge preview uses the same direct planner and forwards the exact shown destination without an extra magnet',()=>{
 for(const short of [false,true]){
  const {book,snapshot,project}=fixture(short),active=enableNativeUnitDrag(aggregate(book,snapshot),true);
  const src=active.orders.find(o=>o.meta.nativeRole==='TP'&&o.quantity===1),dest=active.orders.find(o=>o.meta.nativeRole==='TP'&&o.quantity===2);
  assert.equal(active.nativeMergeAllowed(src,dest,1,3780),true);
  assert.equal(active.nativeMergeAllowed(dest,src,2,3780),true);
  assert.equal(active.nativeMergeAllowed(dest,src,1,3780),true);
  assert.equal(active.nativeMergeAllowed(src,dest,1,3900),false);
  assert.equal(active.nativeMergeAllowed(src,{...dest,price:dest.price+.1},1,3780),false);
  assert.equal(active.nativeMergeAllowed(src,active.orders.find(o=>o.meta.nativeRole==='SL'),1,3780),false);
  const payload={orderId:src.id,previousPrice:src.price,newPrice:dest.price+.1};
  assert.equal(nativeMoveIntent(active,payload,false).price,payload.newPrice);
  assert.equal(nativeMoveIntent(active,{...payload,newPrice:dest.price},false).price,dest.price);
  // Existing book changes invalidate the old source/destination identities.
  const changed={...snapshot,orders:snapshot.orders.map((o,i)=>i===0?{...o,stopPrice:o.stopPrice+(short?.1:-.1)}:o)};
  const next=enableNativeUnitDrag(aggregate(project(changed),changed),true);
  assert.equal(next.nativeMergeAllowed(src,dest,1,3780),false);
 }
});

 test('compact Practice projection hides only explicitly recorded distant legs, retains exact native intent and exposes nearby or unknown legs',()=>{
 const {compactNativeUnitOrders,compactPositionMoveIntent}=require('./liveNativeUnitOverlays');
 const {snapshot,project}=fixture(true);const one={...snapshot,positions:[{...snapshot.positions[0],size:1}],orders:snapshot.orders.slice(0,2).map(o=>o.type===4?{...o,stopPrice:4780}:{...o,limitPrice:2780})};
 const grouped=enableNativeUnitDrag(aggregate(project(one),one),true),record={accountId,contractId,positionId:77,parentId:10,stopId:11,stopPrice:4780,targetId:12,targetPrice:2780};
 assert.equal(compactNativeUnitOrders(grouped,[],3780),grouped);
 const compact=compactNativeUnitOrders(grouped,[record],3780);
 assert.equal(compact.nativeCompact,true);assert.equal(compact.orders.length,0);assert.equal(compact.nativeCompactAllOrders.length,2);assert.equal(compact.nativeCompactHidden.length,2);
 const intent=compactPositionMoveIntent(compact,{positionId:compact.positions[0].id,takeProfit:3770},3780);
 assert.equal(intent.previousPrice,2780);assert.equal(intent.price,3770);assert.equal(intent.moveQuantity,1);
 assert.equal(compactPositionMoveIntent(compact,{positionId:'old',takeProfit:3770},3780),null);
 assert.equal(compactPositionMoveIntent(compact,{positionId:compact.positions[0].id,stopLoss:null},3780),null);
 assert.equal(compactNativeUnitOrders(grouped,[record],4700),grouped);
 const moved={...one,orders:one.orders.map(o=>o.type===1?{...o,limitPrice:3770}:o)};const current=enableNativeUnitDrag(aggregate(project(moved),moved),true),mixed=compactNativeUnitOrders(current,[record],3780);
 assert.equal(mixed.positions[0].takeProfit,3770);assert.equal(mixed.positions[0].stopLoss,undefined);
 });

test('compact single unit keeps selected levels visible, and activated legs do not become hidden again',()=>{
 const {compactNativeUnitOrders}=require('./liveNativeUnitOverlays');const {snapshot,project}=fixture(true);
 const one={...snapshot,positions:[{...snapshot.positions[0],size:1}],orders:snapshot.orders.slice(0,2).map(o=>o.type===4?{...o,stopPrice:4780}:{...o,limitPrice:2780})};
 const record={accountId,contractId,positionId:77,parentId:10,stopId:11,stopPrice:4780,targetId:12,targetPrice:2780};
 const moved={...one,orders:one.orders.map(o=>o.type===4?{...o,stopPrice:3790}:{...o,limitPrice:3770})};
 const compact=compactNativeUnitOrders(enableNativeUnitDrag(aggregate(project(moved),moved),true),[record],3780);
 assert.equal(compact.nativeCompact,true);assert.equal(compact.positions[0].stopLoss,3790);assert.equal(compact.positions[0].takeProfit,3770);assert.equal(compact.nativeCompactHidden.length,0);
 const original=enableNativeUnitDrag(aggregate(project(one),one),true),activated=compactNativeUnitOrders(original,[{...record,targetActivated:true}],3780);
 assert.equal(activated.positions[0].takeProfit,2780);assert.equal(activated.nativeCompactHidden.length,1);
});

test('normal grouped position X routes only the exact enabled one/two-unit MGC position, never synthetic child or stale scope',()=>{
 const {nativeAggregateCloseId}=require('./liveNativeUnitOverlays');
 for(const short of [false,true])for(const qty of [1,2,3]){
  const {snapshot,project}=fixture(short),s={...snapshot,positions:[{...snapshot.positions[0],size:qty}],orders:snapshot.orders.slice(0,2*qty)};
  const raw=aggregate(project(s),s),active=enableNativeUnitDrag(raw,true),payload={positionId:active.positions[0].id};
  assert.equal(active.nativeCoordinatedClose,qty<=2);
  assert.equal(nativeAggregateCloseId(active,payload),qty<=2?payload.positionId:null);
  for(const invalid of [raw,{...active,fresh:false},{...active,practiceEditable:false},{...active,nativeUnitMoveEditable:false}])assert.equal(nativeAggregateCloseId(invalid,payload),null);
  assert.equal(nativeAggregateCloseId(active,{positionId:'provider:8:position:77'}),null);
  assert.equal(nativeAggregateCloseId(active,{positionId:active.orders[0].id}),null);
  assert.equal(nativeAggregateCloseId(active,{orderId:active.orders[0].id}),null);
 }
});

test('pending drag display shows the intended result at once and never invents orders',()=>{
 const {applyPendingNativeDisplay}=require('./liveNativeUnitOverlays');
 const tp={id:'tp',price:110,quantity:2,draggable:true,meta:{nativeRole:'TP'}},sl={id:'sl',price:90,quantity:2,draggable:true,meta:{nativeRole:'SL'}};
 const book={nativeUnitAggregate:true,contractId:'C',orders:[tp,sl]};
 const p={contractId:'C',orderId:'tp',price:112,moveQuantity:2,exit:false};
 // Whole-line move: same line at the new price, frozen while pending.
 let b=applyPendingNativeDisplay(book,p);assert.equal(b.orders.find(o=>o.id==='tp').price,112);assert.ok(b.orders.every(o=>!o.draggable&&o.meta.nativePending));
 // Split: one stays, one shows at the new price.
 b=applyPendingNativeDisplay(book,{...p,moveQuantity:1});assert.deepEqual(b.orders.filter(o=>o.meta.nativeRole==='TP').map(o=>[o.price,o.quantity]),[[110,1],[112,1]]);
 // Partial market exit hides the dragged contract; full exit hides every exit line.
 b=applyPendingNativeDisplay(book,{...p,exit:true,moveQuantity:1});assert.deepEqual(b.orders.map(o=>[o.id,o.quantity]),[['tp',1],['sl',2]]);
 b=applyPendingNativeDisplay(book,{...p,exit:true,full:true,moveQuantity:2});assert.equal(b.orders.length,0);
 // Book changed (line gone), wrong market or invalid quantity: real book.
 for(const q of [{...p,orderId:'gone'},{...p,contractId:'D'},{...p,moveQuantity:3},{...p,moveQuantity:0}])assert.equal(applyPendingNativeDisplay(book,q),book);
 assert.equal(applyPendingNativeDisplay(book,null),book);
});
