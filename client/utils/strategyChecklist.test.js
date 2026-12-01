const {test}=require('node:test');
const assert=require('node:assert/strict');
const {evaluateChecklist,validAnswers,setAnswer,makeEvidence}=require('../../server/src/shared/strategy-checklist');
const {applyReplayFill,advanceReplayOrders,getInstrumentSpec}=require('./backtestingReplay');
const definition={name:'Test',minimumOptionalPercent:30,enforcement:'lock',conditions:[
 {id:'required',section:'context',kind:'required',label:'Context'},
 {id:'prohibited',section:'entry',kind:'prohibited',label:'Avoid condition'},
 {id:'a',section:'entry',kind:'optional',label:'A'},
 {id:'b',section:'entry',kind:'optional',label:'B'},
 {id:'c',section:'context',kind:'optional',label:'C'},
 {id:'later',section:'management',kind:'required',label:'Review later'},
 {id:'exit',section:'exit',kind:'optional',label:'Exit later'}
]};
const strategy={id:'strategy',version:2,definition};
const good=[{id:'required',answer:'yes'},{id:'prohibited',answer:'no'},{id:'a',answer:'yes'}];
test('pre-entry eligibility separates unanswered, required, prohibited and optional evidence',()=>{
 const empty=evaluateChecklist(definition,[]);
 assert.equal(empty.eligible,false);assert.equal(empty.unanswered,5);assert.equal(empty.checks[0].satisfied,null);
 const r=evaluateChecklist(definition,good);
 assert.equal(r.eligible,true);assert.equal(r.optionalCount,3);assert.equal(r.confirmed,1);
 assert.equal(r.optionalPercent,100/3);assert.equal(r.unanswered,2);
 assert.equal(r.checks.find(c=>c.id==='prohibited').satisfied,true);
 assert.equal(evaluateChecklist({...definition,minimumOptionalPercent:34},good).eligible,false);
 assert.equal(evaluateChecklist(definition,setAnswer(good,'prohibited','yes')).eligible,false);
 assert.equal(evaluateChecklist(definition,setAnswer(good,'required','unknown')).checks[0].satisfied,null);
 assert.equal(validAnswers(definition,good),true);
 assert.equal(validAnswers(definition,[...good,good[0]]),false);
 assert.equal(validAnswers(definition,[{id:'later',answer:'yes'}]),false);
 assert.equal(validAnswers(definition,[{id:'a',answer:'unknown'}]),false);
 assert.equal(validAnswers(definition,[{id:'a',answer:['yes']}]),false);
 assert.equal(validAnswers(definition,[{id:'a',answer:'yes',fake:true}]),false);
 assert.equal(evaluateChecklist({conditions:[],minimumOptionalPercent:0},[]).eligible,true);
});
test('pending fills preserve submission evidence and scale-ins get independent snapshots; exits do not',()=>{
 const spec=getInstrumentSpec('NQ'),time=1767625200;
 const e=makeEvidence(strategy,good,'replay-1',time,false);
 assert.notEqual(e.answers,good);assert.notEqual(e.answers[0],good[0]);
 const pending={id:'replay-1',direction:'long',quantity:1,type:'limit',triggerPrice:99,stopPrice:null,targetPrice:null,positionId:null,strategyEvidence:e};
 const moved={...pending,triggerPrice:98};
 const first=advanceReplayOrders(null,moved,{time:time+60,open:100,high:101,low:97,close:99},spec);
 assert.equal(first.position.fills[0].time,time+60);assert.deepEqual(first.position.fills[0].strategyEvidence,e);
 assert.equal(first.position.strategyEvidence,undefined);
 const e2=makeEvidence(strategy,[],'replay-2',time+60,true);
 const add=applyReplayFill(first.position,{id:'replay-2',direction:'long',quantity:1,strategyEvidence:e2},99,time+60,spec,'Scale in');
 assert.deepEqual(add.position.fills[0].strategyEvidence,e);
 assert.deepEqual(add.position.fills[1].strategyEvidence,e2);
 const reduce=applyReplayFill(add.position,{direction:'short',quantity:1,strategyEvidence:e2},100,time+120,spec,'Reduce');
 assert.equal(reduce.position.fills[2].strategyEvidence,undefined);
 const close=applyReplayFill(reduce.position,{direction:'short',quantity:1},100,time+180,spec,'Close');
 assert.deepEqual(close.trade.fills[0].strategyEvidence,e);
 assert.deepEqual(close.trade.fills[1].strategyEvidence,e2);
 assert.equal(close.trade.fills[3].strategyEvidence,undefined);
 assert.equal(makeEvidence(null,[],'replay-3',time,false),null);
});
