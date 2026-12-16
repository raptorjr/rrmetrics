// Pasteable diagnostic scenarios: data only. Never execute an order or interpret code.
const ACTIONS={
 nativeUnitEntry:['Order/place','native-unit-filled'],
 place:['Order/place','filled','working'],
 cancel:['Order/cancel','cancelled'],
 modify:['Order/modify','modified'],
 nativeUnitMove:['Order/modify','native-unit-moved'],
 nativeTargetExit:['Order/modify','native-target-filled'],
 close:['Position/closeContract','flat-confirmed'],
 partialClose:['Position/partialCloseContract','reduced'],
 protectedClose:['Position/closeContract','protected-flat-confirmed'],
 protectedReduce:['Position/partialCloseContract','protected-reduced']
};
const MUTATIONS=new Set(Object.values(ACTIONS).map(a=>a[0]));
const isQty=n=>Number.isSafeInteger(n)&&n>=0&&n<=3;
const plain=o=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
const exactKeys=(o,keys)=>plain(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const label=s=>typeof s==='string'&&s.trim().length>0&&s.length<=160&&!/[\x00-\x1f\x7f]/.test(s);
function parseScenario(input){
 if(typeof input!=='string'||input.length>16000)throw Error('Scenario must be JSON under 16,000 characters.');
 let data;try{data=JSON.parse(input);}catch{throw Error('Invalid scenario JSON.');}
 if(!exactKeys(data,['schema','name','steps'])||data.schema!=='rr-practice-scenario-v1'||!label(data.name)||!Array.isArray(data.steps)||data.steps.length<1||data.steps.length>12)throw Error('Expected version 1 scenario, name and 1–12 steps.');
 for(let i=0;i<data.steps.length;i++){
  const s=data.steps[i],p=data.steps[i-1];
  if(!exactKeys(s,['instruction','action','outcome','before','after'])||!label(s.instruction)||!Object.hasOwn(ACTIONS,s.action)||!ACTIONS[s.action].slice(1).includes(s.outcome)||!isQty(s.before)||!isQty(s.after)||(!p?s.before!==0:p.after!==s.before))throw Error('Invalid step '+(i+1)+': use a supported action, outcome and continuous quantities (starting flat).');
 }
 return data;
}
function evaluateScenario(scenario,report,cursor){
 const results=[];
 const end=(status,reason)=>({status,reason,results,next:results.length<scenario.steps.length?results.length:null});
 if(!report||report.schema!=='rr-trading-trace-v1'||!Array.isArray(report.events)||report.dropped!==0)return end('stopped','Recording unavailable or incomplete.');
 const events=report.events.filter(e=>e.seq>cursor);
 if(!events.some(e=>e.event==='recording-start'))return end('stopped','Original recording no longer available.');
 if(events.some(e=>e.event==='request-error'||e.event==='preview-error'||e.event==='submit-error'||e.event==='verify-failure'||e.event==='late-verify-start'||e.event==='user-batch'&&(e.unsafe||e.orderOverflow||e.positionOverflow||e.rejectedOrders||e.rejectedPositions||e.rejectedTrades)))return end('stopped','Unexpected or uncertain diagnostic event. Inspect TopstepX.');
 const actions=events.filter(e=>e.event==='action');
 if(actions.length>scenario.steps.length||new Set(actions.map(a=>a.operation)).size!==actions.length||actions.some(a=>!Number.isSafeInteger(a.operation)))return end('stopped','Unexpected action count or identity.');
 const sends=events.filter(e=>e.event==='request-start'&&MUTATIONS.has(e.route));
 if(sends.some(e=>!actions.some(a=>a.operation===e.operation&&a.seq<e.seq)))return end('stopped','Unattributed mutation.');
 for(let i=0;i<actions.length;i++){
  const a=actions[i],step=scenario.steps[i],next=actions[i+1],rows=events.filter(e=>e.operation===a.operation&&e.seq>a.seq&&(!next||e.seq<next.seq));
  if(a.action!==step.action)return end('stopped','Action differs from step '+(i+1)+'.');
  const mutations=sends.filter(e=>e.operation===a.operation),ack=rows.filter(e=>e.event==='ack'),verifications=rows.filter(e=>e.event==='verify-end');
  if(mutations.length>1||mutations.some(e=>e.route!==ACTIONS[step.action][0])||ack.length>1||ack.some(e=>e.acknowledged!==true)||verifications.some(e=>e.locked===true||e.outcome&&e.outcome!==step.outcome))return end('stopped','Unexpected execution or verification in step '+(i+1)+'.');
  const terminal=verifications.find(e=>e.outcome===step.outcome&&e.previousQuantity===step.before&&e.currentQuantity===step.after&&e.acknowledged===true);
  const send=mutations[0],response=send&&rows.find(e=>e.event==='request-end'&&e.request===send.request&&e.route===send.route&&e.statusCode===200&&e.success===true&&e.seq>send.seq);
  const ready=terminal&&events.find(e=>e.event==='controls'&&e.available===true&&e.blocked===false&&e.seq>terminal.seq&&(!next||e.seq<next.seq));
  if(!send||!response||!ack[0]||!terminal||!ready||!(send.seq<response.seq&&response.seq<ack[0].seq&&ack[0].seq<terminal.seq)){
   if(next)return end('stopped','Next action started before the previous step was verified.');
   return end('pending','Waiting for complete diagnostic evidence for step '+(i+1)+'.');
  }
  results.push({step:i+1,action:step.action,outcome:terminal.outcome,before:terminal.previousQuantity,after:terminal.currentQuantity,gestureToSendMs:send.ms-a.ms,providerMs:response.durationMs,verificationMs:terminal.verificationMs??null,gestureToReadyMs:ready.ms-a.ms,requests:rows.filter(e=>e.event==='request-start').length});
 }
 if(results.length===scenario.steps.length)return end('matched','All recorded steps match. Independently check account and orders in TopstepX.');
 if(events.some(e=>e.event==='recording-stop'))return end('stopped','Recording stopped before all steps matched.');
 return end('pending','Perform the next step using the normal Practice controls.');
}
const SAMPLE=JSON.stringify({schema:'rr-practice-scenario-v1',name:'One native unit and cancel TP',steps:[{instruction:'In an empty MGC Practice account in Auto OCO mode, enter one native unit using normal controls.',action:'nativeUnitEntry',outcome:'native-unit-filled',before:0,after:1},{instruction:'Cancel only its take-profit. Check the remaining stop in TopstepX.',action:'cancel',outcome:'cancelled',before:1,after:1}]},null,2);
module.exports={parseScenario,evaluateScenario,SAMPLE};
