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

test('REST snapshot cannot make failed WebSocket streams look connected',()=>{
 const {providerStatus}=require('./liveProviderConnections');
 const state={snapshot:{},mode:'websocket',status:'Connected',userStream:'User WebSocket connected',marketStream:'WebSocket disconnected — handshake rejected'};
 assert.equal(providerStatus(state,true),'Degraded');
 assert.equal(providerStatus({...state,marketStream:'WebSocket market stream · REST history'},true),'Connected');
 assert.equal(providerStatus({...state,mode:'websocket-market',marketStream:'Connecting WebSocket market stream'},true),'Connecting streams');
 assert.equal(providerStatus({...state,mode:'rest'},true),'Connected');
});

test('stale snapshots are visibly degraded even when a refresh is in progress',()=>{const {providerStatus}=require('./liveProviderConnections');assert.equal(providerStatus({snapshot:{},mode:'rest',status:'Refreshing',stale:true},true),'Degraded');});

test('scheduled market closure is not a degraded provider connection',()=>{const {providerStatus}=require('./liveProviderConnections');assert.equal(providerStatus({snapshot:{},mode:'websocket-market',status:'Connected',marketStream:'Market closed · waiting for scheduled reopening'},true),'Market closed');});

test('replacement or connection cooldown is degraded rather than connected',()=>{
 const {providerStatus}=require('./liveProviderConnections');
 const state={snapshot:{},mode:'websocket',status:'Connected',userStream:'User WebSocket connected',marketStream:'Market data replaced by another API session · reconnect manually'};
 assert.equal(providerStatus(state,true),'Degraded');
 assert.equal(providerStatus({...state,marketStream:'Market Hub connection limit reached · retrying in 90s'},true),'Degraded');
});
