const {test}=require('node:test');
const assert=require('node:assert/strict');
const {exitSummary}=require('./practiceExitSummary');
test('the folded SL/TP row: ticks, and dollars for the selected quantity',()=>{
 assert.deepEqual(exitSummary('50','120',1,1),{ticks:'SL 50 · TP 120 ticks',money:'$50 / $120 for 1 contract'});
 assert.deepEqual(exitSummary('50','120',0.5,3),{ticks:'SL 50 · TP 120 ticks',money:'$75 / $180 for 3 contracts'});
 assert.deepEqual(exitSummary('40','',1,2),{ticks:'SL 40 ticks · No TP',money:'$80 for 2 contracts'});
 assert.deepEqual(exitSummary('','90',1,1),{ticks:'No SL · TP 90 ticks',money:'$90 for 1 contract'});
 assert.deepEqual(exitSummary('','',1,1),{ticks:'No SL or TP',money:null});
 assert.deepEqual(exitSummary('abc','90',1,1),{ticks:'Check SL and TP',money:null});
 assert.equal(exitSummary('50','120',0,1).money,null,'no tick value, no dollars');
});
