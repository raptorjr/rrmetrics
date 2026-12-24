const {test}=require('node:test');
const assert=require('node:assert/strict');
const {getTradeAccountKey,getTradeAccountEntries}=require('./accountIdentity');
const {filterAccountDomain}=require('./accountScope');
test('generic CSV uses stable UUID account keys even when names collide',()=>{
 const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002';
 const make=(id,name)=>({_id:'gcsv:'+id+':'+('a'.repeat(64)),tradovateSource:'generic-csv',account:name});
 const one=make(a,'Same'),two=make(b,'Same');
 const manual={_id:'manual',account:'Same'};
 const topstep={_id:'topstep',account:'Same',projectxSource:'topstep-csv'};
 const tradezella={_id:'tradezella',account:'Same',tradovateSource:'tradezella'};
 assert.equal(getTradeAccountKey(one),'generic-csv::'+a);
 assert.equal(getTradeAccountKey(make(a,'Renamed')),'generic-csv::'+a);
 assert.equal(getTradeAccountKey(two),'generic-csv::'+b);
 assert.equal(getTradeAccountKey(manual),'manual::Same');
 assert.equal(getTradeAccountKey(topstep),'topstep-csv::Same');
 assert.equal(getTradeAccountKey(tradezella),'tradezella::Same');
 const trades=[one,two,manual,topstep,tradezella];
 assert.equal(getTradeAccountEntries(trades).length,5);
 assert.equal(getTradeAccountEntries(trades).find(t=>t.key==='generic-csv::'+a).provider,'generic-csv');
 assert.deepEqual(filterAccountDomain(trades,'trading',['generic-csv::'+b]),[two]);
 assert.deepEqual(filterAccountDomain(trades,'trading',[]),trades);
 assert.equal(getTradeAccountKey({...one,_id:'invalid'}),'manual::Same');
});

test('moved TradeZella history belongs to the provider account it joined',()=>{
 const moved={_id:'old',account:'My XFA',tradovateSource:'tradezella',movedAccountKey:'projectx::conn::7',provider:'projectx'};
 const own={_id:'px',account:'My XFA',projectxSource:'projectx',projectxTradeId:'px:conn:px:7:x:1',provider:'projectx'};
 assert.equal(getTradeAccountKey(moved),getTradeAccountKey(own));
 assert.deepEqual(getTradeAccountEntries([moved,own]),[{key:'projectx::conn::7',name:'My XFA',provider:'projectx'}]);
});
