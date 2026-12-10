const {test}=require('node:test');
const assert=require('node:assert/strict');
const {friendlyContract,liveHistoryRows}=require('./liveTradeHistory');
test('friendly contract uses catalogue first, preserves exact fallback delivery',()=>{
 assert.equal(friendlyContract('CON.F.US.MGC.G27'),'MGCG27');
 assert.equal(friendlyContract('CON.F.US.MGC.G27',[{key:'CON.F.US.MGC.G27',displaySymbol:'MGCG7'}]),'MGCG7');
 assert.equal(friendlyContract('unknown'),'unknown');
});
test('raw fill identity is retained and incomplete groups are not displayed as trades',()=>{
 const t={id:1,accountId:7,contractId:'CON.F.US.MGC.G27',creationTimestamp:'2026-12-04T12:00:00Z',profitAndLoss:null,side:0,size:2,price:100};
 const p={positionKey:'p',accountId:7,contractId:t.contractId,direction:1,enterTime:t.creationTimestamp,exitTime:t.creationTimestamp,enterPrice:100,exitPrice:102,quantity:2,netPL:3,grossPL:4,fees:1,commissions:0,tradeIds:[1,2]};
 const r=liveHistoryRows({trades:[t],grouped:{positions:[p]}});
 assert.equal(r.trades.length,0);assert.equal(r.ungrouped.length,1);
 const r2=liveHistoryRows({trades:[t,{...t,id:2,side:1,profitAndLoss:4,price:102}],grouped:{positions:[p]}});
 assert.equal(r2.trades.length,1);assert.equal(r2.trades[0].fills[1].raw.id,2);assert.equal(r2.ungrouped.length,0);
});

test('provider review summaries attach only by exact position identity',()=>{
 const t={id:1,accountId:7,contractId:'CON.F.US.MGC.G27',creationTimestamp:'2026-12-04T12:00:00Z',profitAndLoss:null,side:0,size:2,price:100};
 const p={positionKey:'p',accountId:7,contractId:t.contractId,direction:1,enterTime:t.creationTimestamp,exitTime:t.creationTimestamp,enterPrice:100,exitPrice:102,quantity:2,netPL:3,grossPL:4,fees:1,commissions:0,tradeIds:[1,2]};
 const summary={positionKey:'p',fingerprint:'a'.repeat(64),revision:1,completed:true,previousReview:false};
 const result=liveHistoryRows({trades:[t,{...t,id:2,side:1,profitAndLoss:4,price:102}],grouped:{positions:[p]},reviewSummaries:[{...summary,positionKey:'other'},summary]});
 assert.deepEqual(result.trades[0].reviewSummary,summary);
});
