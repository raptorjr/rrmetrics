const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mergeMirrorSnapshot,mirrorView}=require('./liveMirrorView');
const accounts=[{id:7,name:'A',monitored:true},{id:8,name:'B',monitored:true}];
const current={accounts,snapshots:[{accountId:7,positions:[{id:1}],orders:[{id:2}]},{accountId:8,positions:[{id:1}],orders:[{id:2}]}]};
const history=(accountId,price,voided=false)=>({accountId,receivedAt:123,trades:[{id:9,accountId,price,voided,creationTimestamp:'2026-12-04T20:00:00Z'}],error:null});
test('all-account mirror preserves identity and selecting an account does not discard other account data',()=>{
 let s=mergeMirrorSnapshot(null,{...current,history:history(7,100)});
 s=mergeMirrorSnapshot(s,{...current,history:history(8,101)});
 let v=mirrorView(s);
 assert.deepEqual(v.positions.map(p=>p.key),['7:1','8:1']);assert.equal(v.orders.length,2);assert.equal(v.trades.length,2);assert.ok(v.complete);
 assert.equal(mirrorView(s,'7').trades.length,1);
 s=mergeMirrorSnapshot(s,{...current,history:history(7,102,true)});
 assert.equal(mirrorView(s).trades.length,2);
 assert.equal(mirrorView(s,'7').trades[0].voided,true);
 assert.equal(mirrorView(s,'7').trades[0].price,102);
});
test('failed snapshot/history is not a flat or empty account; monitor changes discard excluded records',()=>{
 let s=mergeMirrorSnapshot(null,{...current,history:history(7,100)});
 s=mergeMirrorSnapshot(s,{...current,snapshots:[{accountId:7,positions:null,orders:null,error:'Unavailable'},current.snapshots[1]],history:{accountId:7,trades:null,error:'Unavailable'}});
 assert.equal(mirrorView(s).complete,false);assert.equal(mirrorView(s).positions.length,1);assert.equal(mirrorView(s,'7').trades.length,0);
 assert.equal(mirrorView(s,'7').rows[0].history.error,'Unavailable');
 s=mergeMirrorSnapshot(s,{...current,accounts:[{...accounts[0],monitored:false},accounts[1]],history:history(8,100)});
 assert.equal(s.histories.length,1);assert.deepEqual(mirrorView(s).positions.map(p=>p.key),['8:1']);
});

test('market-scoped read-only panels never mix exact contracts or accounts',()=>{
 const {mirrorMarkets,mirrorMarketRows}=require('./liveMirrorView');
 const a='CON.F.US.MNQ.Z26',b='CON.F.US.MNQ.H27',c='CON.F.US.MGC.Z26';
 const view={positions:[{key:'7:1',contractId:a,side:'Long',size:3,averagePrice:20000},{key:'7:2',contractId:b,side:'Short',size:1,averagePrice:20100}],orders:[{key:'7:3',contractId:a,side:'Sell',size:1,type:1,limitPrice:20005,fillVolume:0},{key:'7:4',contractId:a,side:'Sell',size:2,type:4,stopPrice:19990,fillVolume:1},{key:'7:5',contractId:c,side:'Buy',size:1,type:2}],trades:[]};
 assert.equal(mirrorMarkets(view).length,3);
 const rows=mirrorMarketRows(view,a);assert.equal(rows.positions.length,1);assert.equal(rows.positions[0].quantity,3);assert.equal(rows.positions[0].unrealizedPnl,null);assert.equal(rows.positions[0].closeDisabled,true);
 assert.equal(rows.orders.length,2);assert.equal(rows.orders[1].typeLabel,'Stop');assert.equal(rows.orders[1].fillVolume,1);assert.ok(rows.orders.every(o=>o.cancelDisabled));
 assert.equal(mirrorMarketRows(view,c).orders[0].priceLabel,'—');
 assert.deepEqual(mirrorMarketRows(view,''),{positions:[],orders:[]});
});

test('flat account can choose familiar instruments; observations retain exact market when orders disappear',()=>{
 const {mirrorMarketOptions,selectMirrorMarket,mirrorMarketRows}=require('./liveMirrorView');
 const id='CON.F.US.MNQ.Z26',other='CON.F.US.MNQ.H27',flat={accounts,snapshots:[{accountId:7,positions:[],orders:[]},{accountId:8,positions:[],orders:[]}]};
 let s=mergeMirrorSnapshot(null,flat),v=mirrorView(s,'7');
 assert.equal(selectMirrorMarket(v,'').id,'root:MNQ');
 assert.equal(mirrorMarketOptions(v).length,6);
 s=mergeMirrorSnapshot(s,{...flat,snapshots:[{accountId:7,positions:[],orders:[{id:1,contractId:id,side:'Buy',size:1,type:1}]},flat.snapshots[1]]});
 v=mirrorView(s,'7');
 assert.equal(selectMirrorMarket(v,'root:MNQ').id,id);
 s=mergeMirrorSnapshot(s,flat);v=mirrorView(s,'7');
 assert.equal(selectMirrorMarket(v,id).id,id);
 assert.equal(mirrorMarketRows(v,id).orders.length,0);
 assert.equal(selectMirrorMarket(mirrorView(s,'8'),'').id,'root:MNQ');
 s=mergeMirrorSnapshot(s,{...flat,snapshots:[{accountId:7,positions:[{id:2,contractId:other,side:'Long',size:1,averagePrice:100}],orders:[]},flat.snapshots[1]]});
 v=mirrorView(s,'7');assert.equal(selectMirrorMarket(v,id).id,id);
 assert.equal(mirrorMarketRows(v,id).positions.length,0);
 assert.equal(mirrorMarketRows(v,other).positions.length,1);
});

test('full-size opposite-side position stop and favorable target use SL/TP presentation without claiming linkage',()=>{
 const {mirrorMarketRows}=require('./liveMirrorView'),id='CON.F.US.MGC.G27';
 const p={key:'7:1',contractId:id,side:'Short',size:5,averagePrice:3830.3};
 const stop={key:'7:2',contractId:id,side:'Buy',size:5,type:4,status:1,stopPrice:3841.7};
 const tp={...stop,key:'7:3',type:1,limitPrice:3822.7};
 const rows=mirrorMarketRows({positions:[p],orders:[tp,stop,{...stop,key:'7:4',side:'Sell'},{...tp,key:'7:5',size:1}],trades:[]},id);
 assert.deepEqual(rows.orders.map(o=>o.exitRole),['TP','SL',null,null]);
});

test('selected contract prices format to tick precision without rounding stored entry and order price',()=>{
 const {mirrorMarketRows}=require('./liveMirrorView'),contractId='CON.F.US.MGC.G27';
 const view={positions:[{id:1,key:'7:1',contractId,side:'Long',size:2,averagePrice:3780.15}],orders:[{id:2,key:'7:2',contractId,side:'Sell',type:4,status:1,size:2,stopPrice:3770.0}]};
 const rows=mirrorMarketRows(view,contractId,1);
 assert.equal(rows.positions[0].entryPrice,3780.15);assert.equal(rows.positions[0].decimals,1);assert.equal(rows.orders[0].rawPrice,3770);assert.equal(rows.orders[0].priceLabel,'S '+(3770).toLocaleString(undefined,{minimumFractionDigits:1,maximumFractionDigits:1}));
});

test('trailing distance is explicitly labeled and not exposed as a static price',()=>{
 const {mirrorMarketRows}=require('./liveMirrorView');
 const contractId='CON.F.US.MGC.G27';
 const rows=mirrorMarketRows({positions:[],orders:[{key:'7:42',id:42,contractId,type:5,status:1,size:2,side:'Buy',trailPrice:1.2,fillVolume:0}],trades:[]},contractId,1);
 assert.equal(rows.orders[0].rawPrice,null);assert.equal(rows.orders[0].trailDistance,1.2);assert.match(rows.orders[0].priceLabel,/Trail distance/);
});


test('fresh browser receives all cached scoped history windows at once',()=>{
 const data=mergeMirrorSnapshot(null,{...current,history:history(8,101),histories:[history(7,100),history(8,101),history(99,999)]});
 assert.deepEqual(data.histories.map(h=>h.accountId),[7,8]);assert.equal(mirrorView(data).trades.length,2);
});


test('fixed native OCO children show actual amended limit and stop prices, not stale bracket offsets',()=>{
 const {mirrorMarketRows}=require('./liveMirrorView'),contractId='CON.F.US.MGC.G27';
 const row={contractId,side:'Sell',size:1,status:1,parentOrderId:10,fillVolume:0};
 const orders=[{...row,id:11,key:'7:11',type:1,limitPrice:3695.8,trailPrice:10},{...row,id:12,key:'7:12',type:4,stopPrice:3672.9,trailPrice:-10}];
 const mapped=mirrorMarketRows({positions:[],orders,trades:[]},contractId,1).orders;
 assert.deepEqual(mapped.map(o=>o.typeLabel),['Bracket target','Bracket stop']);
 assert.deepEqual(mapped.map(o=>o.rawPrice),[3695.8,3672.9]);
 assert.ok(mapped.every(o=>!o.priceLabel.includes('Trail distance')&&o.trailDistance===undefined));
 assert.match(mapped[0].priceLabel,/^L /);assert.match(mapped[1].priceLabel,/^S /);
});
