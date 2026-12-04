const {test}=require('node:test');
const assert=require('node:assert/strict');
const {accountKey,accountGroups,resolveLiveSelection}=require('./liveProviderConnections');
test('accounts are grouped by connection, including colliding provider IDs',()=>{
 const connections=[{id:'one',label:'Topstep A'},{id:'two',label:'Topstep B'}],states={one:{snapshot:{accounts:[{id:7},{id:8,monitored:false}]}},two:{snapshot:{accounts:[{id:7}]}}};
 const groups=accountGroups(connections,states);
 assert.deepEqual(groups.map(g=>g.label),['Topstep A','Topstep B']);
 assert.deepEqual(groups.flatMap(g=>g.accounts.map(a=>a.selectionKey)),[accountKey('one',7),accountKey('two',7)]);
 assert.equal(resolveLiveSelection(groups,{connectionId:'two',accountId:7}).connectionId,'two');
 const fallback=resolveLiveSelection(groups.slice(0,1),{connectionId:'two',accountId:7});
 assert.equal(fallback.connectionId,'one');
 assert.equal(resolveLiveSelection(groups,{connectionId:'two',accountId:7}).connectionId,'two');
 assert.equal(resolveLiveSelection([],null),null);
});
