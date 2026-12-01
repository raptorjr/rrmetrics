const {test}=require('node:test');
const assert=require('node:assert/strict');
const {providerCategories}=require('./providerCategories');
test('provider filters do not invent unsupported market data capabilities',()=>{
 assert.deepEqual(providerCategories({key:'historical_futures'}),['Market Data']);
 assert.deepEqual(providerCategories({key:'projectx'}),['Prop Firms']);
 assert.deepEqual(providerCategories({key:'tradovate'}),['Brokers']);
 assert.deepEqual(providerCategories({key:'tradezella'}),[]);
 assert.deepEqual(providerCategories({key:'apex_trader_funding'}),['Prop Firms']);
});
