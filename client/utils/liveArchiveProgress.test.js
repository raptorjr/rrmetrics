const {test}=require('node:test'),assert=require('node:assert/strict');const {archiveSearchPercent,archiveDiscoveryLabel,archiveCollectionLabel}=require('./liveArchiveProgress');
test('search progress and idle are independent of validation or completion of other stages',()=>{
 assert.equal(archiveSearchPercent({searchedMs:45,searchBudgetMs:90}),50);
 assert.equal(archiveSearchPercent({searchedMs:100,searchBudgetMs:90}),100);
 assert.equal(archiveDiscoveryLabel({stage:'daily',checked:9,total:13},true),'9/13 checked · Daily history');
 assert.equal(archiveDiscoveryLabel({stage:'complete',candidateSegments:0},true),'Finished · no candidate');
 assert.equal(archiveCollectionLabel({minute:{done:true},collection:{status:'idle'}},true),'Waiting for new candles');
 assert.equal(archiveCollectionLabel({minute:{done:true},collection:{status:'idle'}},false),'Ongoing collection paused');
});
