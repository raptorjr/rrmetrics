const test=require('node:test');
const assert=require('node:assert/strict');
const {latestStreamPrice}=require('./liveStreamingCharts');
test('market price follows the most recent quote or trade without stale quote overriding new ticks',()=>{
 assert.equal(latestStreamPrice({ms:10,price:100},{ms:11,price:101},99),101);
 assert.equal(latestStreamPrice({ms:12,price:102},{ms:11,price:101},99),102);
 assert.equal(latestStreamPrice(null,null,99),99);
});
