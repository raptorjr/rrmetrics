const {test}=require('node:test');
const assert=require('node:assert/strict');
const {periodSummary,instrumentSummary,journalFilterSummary}=require('./filterSummary');
test('period summary distinguishes open ranges, full month and virtual chronology',()=>{
 assert.equal(periodSummary('all'),'All time');
 assert.equal(periodSummary('month-2026-12'),'Dec 2026');
 assert.equal(periodSummary({type:'custom',startDate:'2026-12-01',endDate:''}),'From 2026-12-01');
 assert.equal(periodSummary({type:'custom',startDate:'',endDate:'2026-12-01'}),'Until 2026-12-01');
 assert.equal(periodSummary('month:13',[{sequence:13,label:'Year 2 · January'}]),'Year 2 · January');
 assert.equal(periodSummary('year:2',[]),'Year 2');
});
test('instrument summary never confuses an explicit empty selection with all',()=>{
 assert.equal(instrumentSummary(null),'All instruments');
 assert.equal(instrumentSummary([]),'No instruments');
 assert.equal(instrumentSummary(['MGC','MNQ']),'MGC, MNQ');
 assert.equal(instrumentSummary(['MGC','MNQ','MES']),'3 instruments');
});
test('collapsed summary only describes applicable restrictions',()=>{
 const summary=journalFilterSummary({period:'all',instrumentSelection:[],evalFilter:'exclude',showEval:false,extraSummary:['Long','2 tags']});
 assert.deepEqual(summary,[{label:'All time',active:false},{label:'No instruments',active:true},{label:'Long',active:true},{label:'2 tags',active:true}]);
 assert.equal(journalFilterSummary({period:'all',instrumentSelection:null,evalFilter:'exclude',showEval:true}).at(-1).active,true);
});
