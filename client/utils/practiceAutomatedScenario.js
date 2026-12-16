// Finite, locally initiated Practice scenario orchestration. No transport,
// credentials, timers that send orders, eval, arbitrary provider routes or retries.
const SCHEMA='rr-practice-automated-v1',MAX_MS=60000;
const ROUTES={marketEntry:'Order/place',marketClose:'Position/closeContract',limitEntry:'Order/place',limitMove:'Order/modify',limitCancel:'Order/cancel'};
const OUTCOMES={marketEntry:'filled',marketClose:'flat-confirmed',limitEntry:'working',limitMove:'modified',limitCancel:'cancelled'};
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
const keys=(o,k)=>plain(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const id=n=>Number.isSafeInteger(n)&&n>0;
const offset=n=>Number.isSafeInteger(n)&&n>=50&&n<=200;
const stop=(message)=>{throw Error(message);};
function parseAutomatedScenario(source){
 if(typeof source!=='string'||source.length>8000)stop('Scenario must be JSON under 8,000 characters.');
 let p;try{p=JSON.parse(source);}catch{stop('Invalid scenario JSON.');}
 if(!keys(p,['schema','name','steps'])||p.schema!==SCHEMA||typeof p.name!=='string'||!p.name.trim()||p.name.length>100||/[\x00-\x1f\x7f]/.test(p.name)||!Array.isArray(p.steps)||p.steps.length<2||p.steps.length>5)stop('Expected a version 1 automated scenario with 2–5 steps.');
 let state='flat',seen=new Set();
 for(const s of p.steps){
  if(!plain(s)||!Object.hasOwn(ROUTES,s.op)||seen.has(s.op))stop('Unknown or repeated operation.');
  seen.add(s.op);
  const entry=s.op==='marketEntry'||s.op==='limitEntry',limit=s.op==='limitEntry'||s.op==='limitMove';
  if(!keys(s,['op',...(entry?['side']:[]),...(limit?['offsetTicks']:[])])||entry&&!['buy','sell'].includes(s.side)||limit&&!offset(s.offsetTicks))stop('Invalid operation fields or limit distance (50–200 ticks).');
  const before={marketEntry:'flat',marketClose:'position',limitEntry:'flat',limitMove:'order',limitCancel:'order'}[s.op];
  if(state!==before)stop('Invalid scenario sequence.');
  state={marketEntry:'position',marketClose:'flat',limitEntry:'order',limitMove:'order',limitCancel:'flat'}[s.op];
 }
 if(state!=='flat')stop('Scenario must finish flat with no orders.');
 return Object.freeze({...p,steps:Object.freeze(p.steps.map(s=>Object.freeze({...s})))});
}
function scenarioBookKey(b){
 if(!b||b.activeContract!==true||!id(b.accountId)||typeof b.contractId!=='string'||!positive(b.tickSize)||!Array.isArray(b.positions)||!Array.isArray(b.orders)||b.positions.length>1||b.orders.length>1||b.positions.length&&b.orders.length)return null;
 if([...b.orders,...b.positions].some(o=>!o||o.accountId!==b.accountId||o.contractId!==b.contractId||!id(o.id)||o.size!==1))return null;
 if(b.positions.some(p=>![1,2].includes(p.type)||!positive(p.averagePrice))||b.orders.some(o=>o.type!==1||![0,1].includes(o.side)||![1,6].includes(o.status)||o.fillVolume!==0||o.parentOrderId!=null||o.linkedOrderId!=null||!positive(o.limitPrice)))return null;
 return JSON.stringify([b.accountId,b.contractId,b.tickSize,b.positions.map(p=>[p.id,p.type,p.size,p.averagePrice,p.creationTimestamp??null,p.updateTimestamp??null]),b.orders.map(o=>[o.id,o.type,o.side,o.status,o.size,o.fillVolume,o.limitPrice,o.parentOrderId??null,o.linkedOrderId??null,o.updateTimestamp??null,o.customTag??null])]);
}
const empty=b=>!!scenarioBookKey(b)&&b.positions.length===0&&b.orders.length===0;
const sameScope=(a,b)=>a.accountId===b.accountId&&a.contractId===b.contractId&&a.tickSize===b.tickSize;
function compileStep(step,book,mark){
 const key=scenarioBookKey(book);if(!key)stop('Unexpected account book.');
 let action,limit=null;
 if(step.op==='marketEntry'||step.op==='limitEntry'){
  if(!empty(book))stop('Expected a completely flat account.');
  action={kind:'place',type:step.op==='marketEntry'?'market':'limit',quantity:1,side:step.side};
 }else if(step.op==='marketClose'){
  if(book.positions.length!==1||book.orders.length)stop('Expected one unprotected position.');
  action={kind:'close',positionId:book.positions[0].id};
 }else{
  if(book.orders.length!==1||book.positions.length)stop('Expected one unfilled test limit.');
  const o=book.orders[0];action={kind:step.op==='limitMove'?'modify':'cancel',orderId:o.id,expectedSize:1,expectedPrice:o.limitPrice};
 }
 if(step.op==='limitEntry'||step.op==='limitMove'){
  const side=step.op==='limitEntry'?step.side:book.orders[0].side===0?'buy':'sell';
  const price=Number(((Math.round(mark/book.tickSize)+(side==='buy'?-step.offsetTicks:step.offsetTicks))*book.tickSize).toPrecision(14));
  if(!positive(mark)||!positive(price)||!(side==='buy'?price<mark:price>mark)||step.op==='limitMove'&&price===book.orders[0].limitPrice)stop('Fresh distinct non-marketable limit unavailable.');
  action.price=price;limit={side,price};
 }
 return {action:{...action,scenarioBookKey:key},limit};
}
function verifiedStep(step,before,after,ack,action){
 if(!scenarioBookKey(after)||!sameScope(before,after))return false;
 if(step.op==='marketClose'||step.op==='limitCancel')return empty(after);
 if(step.op==='marketEntry')return after.orders.length===0&&after.positions.length===1&&after.positions[0].type===(step.side==='buy'?1:2);
 const o=after.orders[0],prior=before.orders[0];
 return after.positions.length===0&&after.orders.length===1&&o.id===(step.op==='limitEntry'?ack.orderId:prior?.id)&&o.side===(step.op==='limitEntry'?(step.side==='buy'?0:1):prior?.side)&&o.limitPrice===action.price;
}
function createAutomatedScenario({source,adapter,active,mark,clock=()=>performance.now(),onProgress=()=>{},trace,setOperation=()=>{}}){
 const plan=parseAutomatedScenario(source);
 let started=null,used=false,stopped=false,limit=null,phase='idle',rows=[];
 const alive=()=>{try{return started!==null&&!stopped&&clock()-started<MAX_MS&&active()===true&&trace.isRecording();}catch{return false;}};
 const canSend=()=>{if(!alive()||phase!=='confirm')return false;try{const value=mark();return positive(value)&&(!limit||(limit.side==='buy'?limit.price<value:limit.price>value));}catch{return false;}};
 const publish=(status,message)=>{const out={schema:'rr-practice-automated-result-v1',name:plan.name,status,message,steps:rows.map(r=>({...r})),durationMs:started===null?0:Math.round(clock()-started)};try{onProgress(out);}catch{}return out;};
 const check=()=>{if(!alive()||adapter.locked()||adapter.rateLimited?.())stop('Run stopped, scope unavailable, interlock or provider cooldown.');};
 async function run(){
  if(used)stop('A reviewed run can only start once.');used=true;
  if(trace.isRecording()||active()!==true)stop('Stop other recording and check the selected Practice scope.');
  started=clock();trace.start();let final;
  try{
   publish('running','Checking complete account book.');check();
   let book=await adapter.readBook();check();if(!empty(book))stop('Start requires a completely flat, order-free Practice account.');
   const scope=book;
   for(let i=0;i<plan.steps.length;i++){
    check();const step=plan.steps[i],at=clock(),operation=trace.nextOperation();
    setOperation(operation);
    const {action,limit:nextLimit}=compileStep(step,book,mark());limit=nextLimit;
    const row={step:i+1,operation:step.op,status:'running'};rows.push(row);publish('running','Executing step '+(i+1)+'.');
    trace.record('action',{operation,action:action.kind,quantity:action.quantity,order:action.orderId,position:action.positionId,marketPrice:mark()});
    trace.record('preview-start',{operation,action:action.kind});
    const reviewed=await adapter.preview(action);check();
    if(reviewed?.route!==ROUTES[step.op])stop('Reviewed operation differs from plan.');
    trace.record('preview-end',{operation,route:reviewed.route,durationMs:clock()-at});
    phase='confirm';if(!canSend())stop('Run or market changed before confirmation.');
    trace.record('submit-start',{operation,route:reviewed.route});
    const ack=await adapter.submitReviewed(reviewed);phase='reconcile';limit=null;
    if(ack?.acknowledged!==true)stop('Acknowledgement missing. Do not resend.');
    trace.record('ack',{operation,acknowledged:true,...ack.timings,actionToAckMs:clock()-at});
    // If stopped while a request was in flight, still attempt the ordinary
    // read-only reconciliation; never send another mutation or auto-clean up.
    const verifyAt=clock();trace.record('verify-start',{operation,attempt:1});
    const v=await adapter.reconcile();
    const details=adapter.diagnostic?.()??{};
    trace.record('verify-end',{operation,...details,outcome:v?.outcome,locked:v?.locked,verificationMs:clock()-verifyAt});
    if(v?.locked!==false||v.outcome!==OUTCOMES[step.op]||!verifiedStep(step,book,v.state,ack,action))stop('Unexpected or unverified outcome. Inspect TopstepX.');
    row.status='passed';row.outcome=v.outcome;row.providerMs=ack.timings?.providerMs??null;row.verificationMs=Math.round(clock()-verifyAt);row.totalMs=Math.round(clock()-at);
    row.requests=trace.report().events.filter(e=>e.event==='request-start'&&e.operation===operation).length;
    book=v.state;phase='between';publish('running','Step '+(i+1)+' verified.');check();
   }
   setOperation(null);check();const end=await adapter.readBook();check();
   if(!empty(end)||!sameScope(scope,end))stop('Final independent empty-book check failed.');
   final=publish('passed','All steps verified; complete account flat and order-free.');
  }catch(e){
   const row=rows.at(-1);if(row?.status==='running')row.status='stopped';
   // Only known fixed messages; never export provider error strings or IDs.
   final=publish('stopped',stopped?'Stopped by owner. Check TopstepX.':'Run stopped. Check TopstepX and the diagnostic report; no automatic retry or cleanup.');
  }finally{phase='done';limit=null;setOperation(null);trace.stop();}
  return final;
 }
 return Object.freeze({plan,run,canSend,stop:()=>{stopped=true;}});
}
const SAMPLE=JSON.stringify({schema:SCHEMA,name:'Market entry and close baseline',steps:[{op:'marketEntry',side:'buy'},{op:'marketClose'}]},null,2);
module.exports={parseAutomatedScenario,scenarioBookKey,compileStep,createAutomatedScenario,SAMPLE,MAX_MS};
