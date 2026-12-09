const {test}=require('node:test');
const assert=require('node:assert/strict');
const {marketFavoriteKey,createMarketFavoriteHost}=require('./marketFavorites');
test('market identity follows rollover, distinguishes micro and standard futures and uses masked aliases safely',()=>{
 const markets=[{instrument:'MGC',displaySymbol:'MGCG7'},{instrument:'MGC',displaySymbol:'MGCJ7'},{instrument:'GC',displaySymbol:'GCG7'},{instrument:'MNQ',displaySymbol:'MNQ [MASKED]'}];
 assert.equal(marketFavoriteKey(markets,'MGCG7'),'MGC');
 assert.equal(marketFavoriteKey(markets,'MGCJ7'),'MGC');
 assert.equal(marketFavoriteKey(markets,'GCG7'),'GC');
 assert.equal(marketFavoriteKey(markets,'MNQ [MASKED]'),'MNQ');
 assert.equal(marketFavoriteKey(markets,'unknown'),null);
});
test('host reads authoritative preferences and sends only a membership edit',async()=>{
 const calls=[];let markets=[{instrument:'MGC',displaySymbol:'MGCG7'}];
 const host=createMarketFavoriteHost({getMarkets:()=>markets,request:async(url,opts)=>{calls.push({url,opts});return {ok:true,json:async()=>({favorites:['MGC']})};}});
 assert.deepEqual(await host.load(),['MGC']);
 assert.deepEqual(await host.set(host.key('MGCG7'),true),['MGC']);
 assert.equal(calls[0].url,'/api/backtesting/market-favorites');
 assert.equal(calls[1].url,'/api/backtesting/market-favorites/MGC');
 assert.deepEqual(JSON.parse(calls[1].opts.body),{favorite:true});
 markets=[{instrument:'MGC',displaySymbol:'MGCJ7'}];
 assert.equal(host.key('MGCJ7'),'MGC');assert.equal(host.key('MGCG7'),null);
 await assert.rejects(host.set('MGC','true'));
});
