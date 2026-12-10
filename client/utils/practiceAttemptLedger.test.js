const {test}=require('node:test');
const assert=require('node:assert/strict');
const L=require('./practiceAttemptLedger');
test('multiple durable attempts have independent identity and revision; clearing one never clears the other',()=>{
 let l=L.decode(null);
 l=L.append(l,'a',{acknowledged:false,command:'place'});
 l=L.append(l,'b',{acknowledged:false,command:'modify'});
 l=L.update(l,'a',0,{acknowledged:true,orderId:41});
 assert.equal(L.find(l,'a').revision,1);assert.equal(L.find(l,'b').revision,0);
 assert.throws(()=>L.remove(l,'a',0),/changed/);
 assert.throws(()=>L.update(l,'b',1,{}),/changed/);
 assert.throws(()=>L.append(l,'a',{}),/changed/);
 l=L.decode(L.encode(l));assert.equal(l.entries.length,2);
 l=L.remove(l,'a',1);assert.deepEqual(L.find(l,'b').record,{acknowledged:false,command:'modify'});
 assert.equal(L.encode(L.remove(l,'b',0)),null);
});
test('legacy v2 recovery migrates without changing its record; malformed and unknown markers fail closed',()=>{
 const record={command:{route:'Order/place'},acknowledged:false};
 const l=L.decode(JSON.stringify({version:2,nonce:'legacy',record}));
 assert.deepEqual(l.entries,[{nonce:'legacy',revision:0,record}]);
 assert.deepEqual(L.decode(L.encode(l)),l);
 for(const raw of ['opaque','1','{}','null','{"version":4,"entries":[]}','{"version":3,"entries":[]}','{"version":3,"entries":[{"nonce":"x","revision":-1,"record":{}}]}','{"version":2,"nonce":"x","record":null}'])assert.throws(()=>L.decode(raw),/ledger/);
 assert.throws(()=>L.decode(JSON.stringify({version:3,entries:[l.entries[0],l.entries[0]]})),/ledger/);
});
test('ledger refuses overflow and oversized data instead of evicting unresolved attempts',()=>{
 let l=L.decode(null);for(let i=0;i<L.MAX_ENTRIES;i++)l=L.append(l,String(i),{i});
 assert.throws(()=>L.append(l,'overflow',{}),/ledger/);
 assert.equal(l.entries.length,L.MAX_ENTRIES);
 assert.throws(()=>L.append(L.decode(null),'large',{text:'x'.repeat(L.MAX_BYTES)}),/ledger/);
});
