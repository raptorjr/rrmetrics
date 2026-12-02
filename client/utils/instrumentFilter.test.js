const {test}=require('node:test');
const assert=require('node:assert/strict');
const {instrumentKey,filterInstruments,instrumentOptions,toggleInstrument,UNKNOWN}=require('./instrumentFilter');
const trade=ticker=>({ticker});
test('recognized delivery months group by instrument without combining micro and standard',()=>{
 for(const t of ['MNQH26','MNQM26','/MNQU6','mnqz2026'])assert.equal(instrumentKey(trade(t)),'MNQ');
 assert.equal(instrumentKey(trade('MGCZ26')),'MGC');
 assert.equal(instrumentKey(trade('NQZ26')),'NQ');
 assert.equal(instrumentKey(trade('MESZ26')),'MES');
 assert.equal(instrumentKey(trade('ES')),'ES');
 assert.equal(instrumentKey(trade('ABCZ26')),'ABCZ26');
 assert.equal(instrumentKey({ticker:'ESZ26',assetClass:'equity'}),'ESZ26');
 assert.equal(instrumentKey(trade('')),UNKNOWN);
});
test('all, none, unavailable and exact multiple selections retain original records',()=>{
 const rows=['MNQH26','MNQM26','NQ','MES','MGC','ES',''].map(trade);
 assert.equal(filterInstruments(rows,null),rows);
 assert.deepEqual(filterInstruments(rows,[]),[]);
 assert.deepEqual(filterInstruments(rows,['MNQ','MGC']),[rows[0],rows[1],rows[4]]);
 assert.deepEqual(filterInstruments(rows,['ES']),[rows[5]]);
 assert.deepEqual(filterInstruments(rows,['GC']),[]);
 assert.deepEqual(filterInstruments(rows,[UNKNOWN]),[rows[6]]);
 assert.equal(rows[0].ticker,'MNQH26');
});
test('option universe retains unavailable selections and distinguishes all from none',()=>{
 const options=instrumentOptions(['MNQH26','MNQM26','MES'].map(trade),['MGC']);
 assert.deepEqual(options,[{key:'MES',count:1},{key:'MGC',count:0},{key:'MNQ',count:2}]);
 assert.deepEqual(toggleInstrument(null,options,'MNQ'),['MES','MGC']);
 assert.deepEqual(toggleInstrument(['MNQ'],options,'MNQ'),[]);
 assert.deepEqual(toggleInstrument([],options,'MNQ'),['MNQ']);
});
