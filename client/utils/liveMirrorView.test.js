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
