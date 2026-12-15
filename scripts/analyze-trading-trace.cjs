// Offline analysis of one user-provided diagnostic report. No provider I/O,
// no raw report copied or written, no absolute timestamps, prices, or IDs.
const fs=require('node:fs');
const allowedActions=new Set(['place','modify','modifyTrail','cancel','close','partialClose','breakeven','protectedAdd','protectedReduce','protectedClose','nativeGroupClose','nativeGroupReduce','nativeTargetExit','nativeUnitEntry','nativeUnitMove']);
const allowedOutcomes=new Set(['working','modified','cancelled','filled','flat-confirmed','partially-filled-working','partially-filled-terminal','protected-reduced','protected-increased','protected-flat-confirmed','native-target-filled','native-unit-filled','native-unit-moved','native-batch-moved','native-position-closed','rejected','expired','reduced','cancelled-with-linked-orders']);
const mutations=new Set(['Order/place','Order/modify','Order/cancel','Position/closeContract','Position/partialCloseContract']);
const count=v=>Number.isSafeInteger(v)&&v>=0?v:0;
const duration=(end,start)=>Number.isFinite(end)&&Number.isFinite(start)&&end>=start?Math.round(end-start):null;
const latest=(events,field)=>events.some(e=>Number.isSafeInteger(e[field])&&e[field]>=0)?events.reduce((n,e)=>Math.max(n,count(e[field])),0):null;
function requestEvidence(events) {
 const starts=new Map(),ends=new Map();
 let unidentifiedStarts=0,unidentifiedEnds=0;
 for(const e of events){
  const map=e.event==='request-start'?starts:['request-end','request-error'].includes(e.event)?ends:null;
  if(!map)continue;
  if(!Number.isSafeInteger(e.request)||e.request<=0){if(map===starts)unidentifiedStarts++;else unidentifiedEnds++;continue;}
  map.set(e.request,map.has(e.request)?null:e);
 }
 const pairs=[];
 let unmatchedStarts=0,unmatchedEnds=0;
 for(const [id,a] of starts){
  const b=ends.get(id);
  if(!a||!b||b.seq<=a.seq||b.ms<a.ms||typeof a.route!=='string'||!a.route||a.route!==b.route||a.operation!==b.operation){unmatchedStarts++;continue;}
  pairs.push({a,b,elapsed:Math.round(b.ms-a.ms)});
 }
 const paired=new Set(pairs.map(p=>p.a.request));
 for(const id of ends.keys())if(!paired.has(id))unmatchedEnds++;
 const summarize=rows=>({matched:rows.length,totalMs:rows.length?rows.reduce((s,p)=>s+p.elapsed,0):null,maxMs:rows.length?Math.max(...rows.map(p=>p.elapsed)):null});
 return {pairs,unmatchedStarts,unmatchedEnds,unidentifiedStarts,unidentifiedEnds,summarize};
}
function phaseEvidence(events,a,verified,available,pairs,mutations){
 const scoped=events.filter(e=>e.operation===a.operation&&e.seq>=a.seq);
 const first=name=>scoped.find(e=>e.event===name);
 const previewStart=first('preview-start'),previewEnd=first('preview-end'),submit=first('submit-start');
 const ack=scoped.find(e=>e.event==='ack'&&e.acknowledged===true);
 const elapsed=(b,c)=>b&&c&&b.seq>=c.seq?Math.round(b.ms-c.ms):null;
 const matched=pairs.filter(p=>p.a.operation===a.operation&&p.a.seq>=a.seq);
 const sum=rows=>({matched:rows.length,totalMs:rows.length?rows.reduce((s,p)=>s+p.elapsed,0):null,maxMs:rows.length?Math.max(...rows.map(p=>p.elapsed)):null});
 return {previewMs:elapsed(previewEnd,previewStart),previewToSubmitMs:elapsed(submit,previewEnd),submitToAckMs:elapsed(ack,submit),ackToVerifiedMs:elapsed(verified,ack),verifiedToAvailableMs:elapsed(available,verified),
  requests:{reads:sum(matched.filter(p=>!mutations.has(p.a.route))),writes:sum(matched.filter(p=>mutations.has(p.a.route)))},
  verificationReadFailures:scoped.filter(e=>e.event==='verify-failure').length,
  receiptWakes:scoped.filter(e=>e.event==='receipt-wake').length,
  mirrorWakes:scoped.filter(e=>e.event==='mirror-wake').length,
  marketAgeAtActionMs:Number.isFinite(a.marketAgeMs)&&a.marketAgeMs>=0?Math.round(a.marketAgeMs):null};
}
function analyze(report){
 if(report?.schema!=='rr-trading-trace-v1'||!Array.isArray(report.events)||report.events.length>12000)throw Error('Unsupported or oversized diagnostic report');
 const events=report.events;
 let prevMs=-1,prevSeq=-1;
 for(const e of events){
  if(!e||!Number.isFinite(e.ms)||e.ms<0||e.ms<prevMs||!Number.isSafeInteger(e.seq)||e.seq<=prevSeq||typeof e.event!=='string')throw Error('Invalid diagnostic chronology');
  prevMs=e.ms;prevSeq=e.seq;
 }
 const starts=events.filter(e=>e.event==='action'&&Number.isSafeInteger(e.operation)&&e.operation>0);
 const requests=events.filter(e=>e.event==='request-start');
 const completions=events.filter(e=>e.event==='request-end'||e.event==='request-error');
 const batches=events.filter(e=>e.event==='user-batch');
 const requestStats=requestEvidence(events);
 const phases=[];
 const unique=new Set();
 const operations=starts.map((a,i)=>{
  if(unique.has(a.operation))throw Error('Duplicate operation');
  unique.add(a.operation);
  const scoped=events.filter(e=>e.operation===a.operation&&e.seq>=a.seq);
  const boundary=starts[i+1]?.seq??Infinity;
  const ack=scoped.find(e=>e.event==='ack'&&e.acknowledged===true);
  // Some legacy close traces have no explicit ack event; leave it unknown.
  const verifications=scoped.filter(e=>['verify-end','late-verify-end'].includes(e.event));
  const final=verifications.at(-1);
  // The ticket emits a metrics summary immediately after the authoritative
  // attempt result. It can omit locked. Accept only an adjacent same-time,
  // same-outcome summary of that explicit result, never infer an unlock.
  const prior=verifications.at(-2);
  const terminal=final?.locked===undefined&&prior?.locked===false&&final.event===prior.event&&final.seq===prior.seq+1&&final.ms===prior.ms&&final.outcome===prior.outcome?prior:final;
  const verified=terminal?.locked===false&&allowedOutcomes.has(terminal.outcome)?terminal:null;
  const batch=[...verifications].reverse().find(e=>Number.isSafeInteger(e.completedSteps)&&e.completedSteps>=0&&Number.isSafeInteger(e.totalSteps)&&e.totalSteps>0&&e.completedSteps<=e.totalSteps);
  // A late exact final-pair verification can prove flat even when the
  // original close batch timed out. Do not rewrite its completion count.
  const closeFlatVerified=a.action==='close'&&!!verified&&(verified.outcome==='native-position-closed'||verified.outcome==='native-target-filled'&&verified.event==='late-verify-end'&&verified.currentQuantity===0&&verified.verifiedGroups===0&&verified.singlePairExitObserved===true);
  const closeBatchIncomplete=a.action==='close'&&count(a.quantity)>1&&final?.outcome!=='native-position-closed';
  const available=verified&&events.find(e=>e.seq>=verified.seq&&e.seq<boundary&&e.event==='controls'&&e.available===true);
  phases.push({number:i+1,...phaseEvidence(events,a,verified,available,requestStats.pairs,mutations),...(a.action==='close'?{closeFlatVerified,closeBatchIncomplete}: {})});
  const writes=scoped.filter(e=>e.event==='request-start'&&mutations.has(e.route));
  return {number:i+1,action:allowedActions.has(a.action)?a.action:'unknown',quantity:count(a.quantity)||null,
   acknowledgmentMs:ack?duration(ack.ms,a.ms):null,
   verifiedMs:verified?duration(verified.ms,a.ms):null,
   availableMs:available?duration(available.ms,a.ms):null,
   postVerificationMs:available?duration(available.ms,verified.ms):null,
   writes:writes.length,reads:scoped.filter(e=>e.event==='request-start'&&!mutations.has(e.route)).length,
   outcome:allowedOutcomes.has(final?.outcome)?final.outcome:null,
   unresolved:final?.locked===true||!verified,
   closeIncomplete:closeBatchIncomplete,
   lateVerification:verified?.event==='late-verify-end',
   completedSteps:batch?.completedSteps??null,
   totalSteps:batch?.totalSteps??null};
 });
 return {schema:'rr-trading-trace-summary-v1',durationMs:duration(report.endedAt,report.startedAt),events:events.length,dropped:count(report.dropped),recording:report.recording===true,
  provider:{requests:requests.length,mutations:requests.filter(e=>mutations.has(e.route)).length,failed:completions.filter(e=>e.event==='request-error'||e.success===false||Number.isInteger(e.statusCode)&&e.statusCode>=400).length,rateLimited:completions.filter(e=>e.statusCode===429).length},
  stream:{rejectedOrders:latest(batches,'rejectedOrders'),rejectedPositions:latest(batches,'rejectedPositions'),rejectedTrades:batches.some(e=>Number.isSafeInteger(e.rejectedTrades))?latest(batches,'rejectedTrades'):null,unrecognized:batches.some(e=>Number.isSafeInteger(e.unrecognizedCount))?latest(batches,'unrecognizedCount'):null,unsafeObserved:batches.some(e=>typeof e.unsafe==='boolean')?batches.some(e=>e.unsafe===true):null},
  operations,
  diagnostics:{captureComplete:report.recording===false&&Number.isFinite(report.startedAt)&&Number.isFinite(report.endedAt)&&report.endedAt>=report.startedAt&&report.dropped===0,requestPairs:{...requestStats.summarize(requestStats.pairs),unmatchedStarts:requestStats.unmatchedStarts,unmatchedEnds:requestStats.unmatchedEnds,unidentifiedStarts:requestStats.unidentifiedStarts,unidentifiedEnds:requestStats.unidentifiedEnds},phases}};
}
if(require.main===module){
 try{const file=process.argv[2];if(!file||process.argv.length!==3)throw Error('Usage: npm run trace:trading -- <local report.json>');const st=fs.statSync(file);if(!st.isFile()||st.size>16*1024*1024)throw Error('Unsupported or oversized file');const summary=analyze(JSON.parse(fs.readFileSync(file,'utf8')));console.log(JSON.stringify(summary,null,2));}
 catch(e){console.error(e instanceof SyntaxError?'Invalid diagnostic JSON': ['Unsupported or oversized diagnostic report','Invalid diagnostic chronology','Duplicate operation','Usage: npm run trace:trading -- <local report.json>','Unsupported or oversized file'].includes(e?.message)?e.message:'Unable to read diagnostic report');process.exitCode=1;}
}
module.exports={analyze};
