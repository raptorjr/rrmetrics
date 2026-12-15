// Offline analysis of one user-provided diagnostic report. No provider I/O,
// no raw report copied or written, no absolute timestamps, prices, or IDs.
const fs=require('node:fs');
const allowedActions=new Set(['place','modify','modifyTrail','cancel','close','partialClose','breakeven','protectedAdd','protectedReduce','protectedClose','nativeGroupClose','nativeGroupReduce','nativeTargetExit','nativeUnitEntry','nativeUnitMove']);
const allowedOutcomes=new Set(['working','modified','cancelled','filled','flat-confirmed','partially-filled-working','partially-filled-terminal','protected-reduced','protected-increased','protected-flat-confirmed','native-target-filled','native-unit-filled','native-unit-moved','native-batch-moved','native-position-closed','rejected','expired','reduced','cancelled-with-linked-orders']);
const mutations=new Set(['Order/place','Order/modify','Order/cancel','Position/closeContract','Position/partialCloseContract']);
const count=v=>Number.isSafeInteger(v)&&v>=0?v:0;
const duration=(end,start)=>Number.isFinite(end)&&Number.isFinite(start)&&end>=start?Math.round(end-start):null;
const latest=(events,field)=>events.reduce((n,e)=>Math.max(n,count(e[field])),0);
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
 const unique=new Set();
 const operations=starts.map((a,i)=>{
  if(unique.has(a.operation))throw Error('Duplicate operation');
  unique.add(a.operation);
  const scoped=events.filter(e=>e.operation===a.operation&&e.seq>=a.seq);
  const boundary=starts[i+1]?.seq??Infinity;
  const ack=scoped.find(e=>e.event==='ack'&&e.acknowledged===true);
  // Some legacy close traces have no explicit ack event; leave it unknown.
  const verified=scoped.find(e=>['verify-end','late-verify-end'].includes(e.event)&&e.locked===false&&allowedOutcomes.has(e.outcome));
  const available=verified&&events.find(e=>e.seq>=verified.seq&&e.seq<boundary&&e.event==='controls'&&e.available===true);
  const final=[...scoped].reverse().find(e=>['verify-end','late-verify-end'].includes(e.event));
  const writes=scoped.filter(e=>e.event==='request-start'&&mutations.has(e.route));
  return {number:i+1,action:allowedActions.has(a.action)?a.action:'unknown',quantity:count(a.quantity)||null,
   acknowledgmentMs:ack?duration(ack.ms,a.ms):null,
   verifiedMs:verified?duration(verified.ms,a.ms):null,
   availableMs:available?duration(available.ms,a.ms):null,
   postVerificationMs:available?duration(available.ms,verified.ms):null,
   writes:writes.length,reads:scoped.filter(e=>e.event==='request-start'&&!mutations.has(e.route)).length,
   outcome:allowedOutcomes.has(final?.outcome)?final.outcome:null,
   unresolved:final?.locked===true||!verified,
   closeIncomplete:a.action==='close'&&count(a.quantity)>1&&final?.outcome!=='native-position-closed',
   lateVerification:verified?.event==='late-verify-end',
   completedSteps:Number.isSafeInteger(final?.completedSteps)?final.completedSteps:null,
   totalSteps:Number.isSafeInteger(final?.totalSteps)?final.totalSteps:null};
 });
 return {schema:'rr-trading-trace-summary-v1',durationMs:duration(report.endedAt,report.startedAt),events:events.length,dropped:count(report.dropped),recording:report.recording===true,
  provider:{requests:requests.length,mutations:requests.filter(e=>mutations.has(e.route)).length,failed:completions.filter(e=>e.event==='request-error'||e.success===false||Number.isInteger(e.statusCode)&&e.statusCode>=400).length,rateLimited:completions.filter(e=>e.statusCode===429).length},
  stream:{rejectedOrders:latest(batches,'rejectedOrders'),rejectedPositions:latest(batches,'rejectedPositions'),rejectedTrades:batches.some(e=>Number.isSafeInteger(e.rejectedTrades))?latest(batches,'rejectedTrades'):null,unrecognized:batches.some(e=>Number.isSafeInteger(e.unrecognizedCount))?latest(batches,'unrecognizedCount'):null,unsafeObserved:batches.some(e=>e.unsafe===true)},
  operations};
}
if(require.main===module){
 try{const file=process.argv[2];if(!file||process.argv.length!==3)throw Error('Usage: npm run trace:trading -- <local report.json>');const st=fs.statSync(file);if(!st.isFile()||st.size>16*1024*1024)throw Error('Unsupported or oversized file');const summary=analyze(JSON.parse(fs.readFileSync(file,'utf8')));console.log(JSON.stringify(summary,null,2));}
 catch(e){console.error(e instanceof SyntaxError?'Invalid diagnostic JSON': ['Unsupported or oversized diagnostic report','Invalid diagnostic chronology','Duplicate operation','Usage: npm run trace:trading -- <local report.json>','Unsupported or oversized file'].includes(e?.message)?e.message:'Unable to read diagnostic report');process.exitCode=1;}
}
module.exports={analyze};
