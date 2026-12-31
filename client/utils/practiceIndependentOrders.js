// ORDER-11 (owner decision 2026-12-23): how do separately placed TP and SL
// orders behave in TopstepX, and does the automatic Position Bracket work as a
// safety net beside them? Practice MGC only, a fixed finite plan, no arbitrary
// orders and no retry of a send. RR observes; it does not coordinate the
// orders. Every test starts verified flat and ends with Close all.
const {WAITING_TESTS,JOIN_TEST,PLAN:{closeCost:CLOSE_COST},runWaitingTest}=require('./practiceWaitingTests');
const {distanceTicks}=require('./practiceTrailingStop');
const RESULT_SCHEMA='rr-practice-independent-result-v1';
const MGC=/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/;
const DISTANCE=100,THROUGH=10,FILL_MS=20000;
// Test 5: sizes reached by adding, then where RR tries to move the native stop.
const SCALE=Object.freeze([2,5,10]),MOVED=150,MOVED_ALT=200;
// Test 6: opened at once, taken off by the separate TP, and the new outer levels.
const OUTER=Object.freeze({size:10,inner:4,innerTicks:100,stop:150,target:200});
// Test 7: the inner SL and the whole-position native stop one tick apart, just
// behind the market, so a normal move triggers both almost at once.
const OVERLAP=Object.freeze({size:6,inner:3,near:4,far:5,rounds:3,touchMs:120000,settleMs:45000,followMs:5000});
// Every read is two provider requests, shared with RR's own account updates.
// Waiting for the market must leave room for them, or RR shows old data.
const IDLE_POLL_MS=2000;
const SLOW_FILL_MS=60000;
// Test 8: "no SL" and "no TP" are planned as a native order moved far away.
const FAR=Object.freeze({steps:Object.freeze([1000,2500,5000,10000,20000]),settleMs:2000,backStop:150,backTarget:200});
const WATCH=Object.freeze([500,1000,1500,2000]);
// Test 15: can a trailing stop protect a Position Bracket position? The trail
// starts 100 ticks behind the market; RR watches up to a minute for the market
// to move 5 ticks its way, which is enough to see whether the stop follows.
const TRAIL=Object.freeze({ticks:100,followMs:60000,moved:5});
const TESTS=Object.freeze([
 Object.freeze({id:'tp-closes',name:'1. Separate TP closes the position',question:'Does the separate SL disappear?'}),
 Object.freeze({id:'reduce-close',name:'2. Reduce, then close the position',question:'Do the separate orders shrink or cancel?'}),
 Object.freeze({id:'native-net',name:'3. Automatic stop beside separate orders',question:'Does the native stop stay and keep the right size?'}),
 Object.freeze({id:'reverse',name:'4. Leftover order opens a reverse position',question:'Does the reverse position get a native stop?'}),
 Object.freeze({id:'scaling',name:'5. Native stop when scaling to 10',question:'Where does the native stop go, and can RR move it?'}),
 Object.freeze({id:'outer',name:'6. Native bracket as the outer SL and TP',question:'Open 10 at once: can RR move and remove the native TP, and does the bracket follow a separate TP?'}),
 Object.freeze({id:'overlap',name:'7. Inner SL and native stop hit together',question:'Can a fast move sell too much and open a reverse position?'}),
 Object.freeze({id:'far',name:'8. How far the native SL and TP can move',question:'What is the largest distance TopstepX accepts, and can both come back?'}),
 // Tests 9 to 14 check RR's own waiting entries; see practiceWaitingTests.js.
 ...WAITING_TESTS,
 Object.freeze({id:'trail',group:'trail',name:'15. Trailing stop with a Position Bracket',question:'Can the native stop become a trailing stop? If not, does a separate trailing stop follow the market and go away with the position?'}),
 JOIN_TEST
]);
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const id=n=>Number.isSafeInteger(n)&&n>0;
class Finding extends Error{}
const stopWith=message=>{throw new Finding(message);};
function createIndependentOrderTests({io,closeAll,contractId,tickSize,side='buy',tests=TESTS.map(t=>t.id),mark,active=()=>true,makeTag=()=>'rrp-ind-'+globalThis.crypto.randomUUID(),delay=wait,clock=()=>Date.now(),onProgress=()=>{}}){
 if(!MGC.test(contractId??'')||!positive(tickSize)||!['buy','sell'].includes(side)||!tests.length||new Set(tests).size!==tests.length||tests.some(t=>!TESTS.some(x=>x.id===t)))throw Error('Invalid independent-order test.');
 let used=false,stopped=false;const asked=[],results=[],started=clock();
 const dir=side==='buy'?1:-1,entrySide=side==='buy'?0:1,exitSide=1-entrySide;
 const at=ticks=>Number((Math.round(ticks)*tickSize).toPrecision(14));
 const publish=(status,message)=>{const out={schema:RESULT_SCHEMA,name:'Independent orders',side,status,message,tests:results.map(r=>({...r,steps:[...r.steps]})),durationMs:Math.round(clock()-started)};try{onProgress(out);}catch{}return out;};
 const ok=()=>{if(stopped||!active())stopWith('Stopped before the next step.');};
 async function one(test,out){
  const labels=new Map();let entry=null;
  // Report labels and distances only, never account or order identifiers.
  const view=book=>{
   const p=book.positions.find(x=>x.contractId===contractId)??null;
   if(book.positions.some(x=>x.contractId!==contractId)||book.orders.some(o=>o.contractId!==contractId))stopWith('Another market became active in this account.');
   const orders=book.orders.map(o=>{const price=o.type===1?o.limitPrice:o.type===5?null:o.stopPrice;return {label:labels.get(o.id)??(o.type===1?'native target':[4,5].includes(o.type)?'native stop':'other'),type:o.type,side:o.side,size:o.size,status:o.status,ticks:positive(price)&&positive(entry)?Math.round((price-entry)/tickSize):null};});
   return {position:p?{side:p.type===1?'long':'short',size:p.size}:null,orders,raw:book};
  };
  const note=(step,v,extra={})=>{out.steps.push({step,atMs:Math.round(clock()-started),position:v?.position??null,orders:v?.orders??[],...extra});publish('running',test.name+': '+step);};
  const find=(v,label)=>v.orders.filter(o=>o.label===label);
  const read=async()=>view(await io.readBook());
  // Read for the whole window: "still there" is only an answer after waiting.
  const watch=async step=>{let v=null;for(const ms of WATCH){await delay(ms);v=await read();}note(step,v);return v;};
  const until=async(check,message,ms=FILL_MS)=>{const end=clock()+ms;for(;;){const v=await read();if(check(v))return v;if(clock()>=end){note('timed out waiting',v);stopWith(message);}await delay(700);}};
  const price=async()=>{for(let i=0;i<20;i++){ok();const m=mark();if(positive(m))return m;await delay(500);}stopWith('No fresh market price.');};
  async function send(what,route,body,{refusable=false}={}){
   ok();if(await io.authorize()!==true)stopWith('RR trading is locked on this device.');ok();
   let r;try{r=await io.send(route,body);}catch{stopWith(what+': no clear answer from TopstepX.');}
   if(r?.success!==true||r.errorCode!==0){out.refusal={what,errorCode:Number.isInteger(r?.errorCode)?r.errorCode:null,messageTags:r?.providerResult?.messageTags??[]};if(refusable)return null;stopWith(what+' was refused by TopstepX.');}
   return r;
  }
  const place=async(what,label,values)=>{
   const body={accountId:io.accountId,contractId,type:2,side:entrySide,size:1,limitPrice:null,stopPrice:null,trailPrice:null,customTag:makeTag(),...values};
   const r=await send(what,'Order/place',body);
   if(!id(r.orderId))stopWith(what+': no order number returned.');
   labels.set(r.orderId,label);return r.orderId;
  };
  if(test===JOIN_TEST||WAITING_TESTS.some(t=>t.id===test.id))return runWaitingTest(test,out,{io,contractId,tickSize,mark,dir,active:()=>!stopped&&active(),delay,clock,closeAll,note,view,price,setEntry:n=>{entry=n;},stopWith,labels,asked});
  const sizeIs=n=>v=>(v.position?.size??0)===n;
  // Move a resting TP through the market so it fills now.
  // Returns when each part happened, to tell a slow fill from a slow price.
  const fillTarget=async orderId=>{const asked=clock(),m=await price(),sent=clock(),limitPrice=at(m/tickSize-dir*THROUGH);await send('Filling the TP','Order/modify',{accountId:io.accountId,orderId,limitPrice});return {priceWaitMs:Math.round(sent-asked),answerMs:Math.round(clock()-sent),marketTicks:Math.round((m-entry)/tickSize),limitTicks:Math.round((limitPrice-entry)/tickSize)};};
  const reverse=test.id==='reverse',scaling=test.id==='scaling',outer=test.id==='outer',far=test.id==='far',trail=test.id==='trail',needsNative=reverse||scaling||outer||far||trail||test.id==='native-net',quantity=outer?OUTER.size:reverse||scaling||far||trail?1:2;
  if(test.id==='overlap')return overlappingStops(out,{read,watch,note,until,price,place,send,find,sizeIs,setEntry:n=>{entry=n;},test});
  await price();
  await place('Market entry','entry',{size:quantity});
  let v=await until(sizeIs(quantity),'The entry did not fill in time.');
  entry=v.raw.positions[0].averagePrice;
  v=await watch('entry filled');
  out.automaticBracket=find(v,'native stop').length>0;
  if(needsNative&&!out.automaticBracket)stopWith('No native stop appeared after the entry. In TopstepX choose Position Brackets, set Risk and turn on the automatic bracket.');
  if(scaling)return scale(out,v,{watch,until,price,place,send,find,sizeIs,entry});
  if(trail)return trailing(out,v,{read,note,watch,until,price,place,send,find,sizeIs,entry});
  if(far)return farDistance(out,v,{read,note,watch,until,price,place,send,find,sizeIs,entry});
  if(outer)return outerBracket(out,v,{watch,until,price,place,send,find,sizeIs,fillTarget,entry});
  const base=entry/tickSize;
  await place('Separate SL','separate SL',{type:4,side:exitSide,size:quantity,stopPrice:at(base-dir*DISTANCE)});
  const targetId=await place('Separate TP','separate TP',{type:1,side:exitSide,size:quantity,limitPrice:at(base+dir*DISTANCE)});
  v=await watch('separate SL and TP placed');
  if(find(v,'separate SL').length!==1||find(v,'separate TP').length!==1)stopWith('TopstepX did not keep both separate orders.');
  const native=x=>{const s=find(x,'native stop');return s.length===1?s[0].size:s.length?'several':'none';};
  const left=(x,label)=>{const o=find(x,label);return o.length?o[0].size:'cancelled';};
  if(test.id==='tp-closes'){
   await fillTarget(targetId);
   await until(sizeIs(0),'The TP did not close the position in time.');
   v=await watch('TP closed the position');
   out.answer={separateSl:left(v,'separate SL'),nativeStop:native(v)};
   out.conclusion=out.answer.separateSl==='cancelled'?'TopstepX cancelled the separate SL.':'The separate SL kept working after the position closed.';
   return;
  }
  if(test.id==='reverse'){
   await send('Closing the position','Position/closeContract',{accountId:io.accountId,contractId});
   await until(sizeIs(0),'The position did not close in time.');
   v=await watch('position closed');
   if(!find(v,'separate TP').length){out.answer={leftover:'none'};out.conclusion='TopstepX cancelled the separate TP when the position closed, so it could not open a reverse position.';return;}
   await fillTarget(targetId);
   v=await until(x=>!!x.position,'The leftover order did not fill in time.');
   entry=v.raw.positions[0].averagePrice;
   v=await watch('leftover order opened a reverse position');
   // A stop only protects the reverse position on its closing side.
   const guards=find(v,'native stop').filter(o=>o.side===entrySide);
   out.answer={leftover:'opened reverse',reverseSize:v.position?.size??0,nativeStop:guards.length===1?guards[0].size:guards.length?'several':'none'};
   out.conclusion=v.position&&out.answer.nativeStop===v.position.size?'The reverse position got a native stop of the right size.':'The reverse position did not get a matching native stop.';
   return;
  }
  const answer={afterPlacing:native(v)};
  await send('Reducing by 1','Position/partialCloseContract',{accountId:io.accountId,contractId,size:1});
  await until(sizeIs(1),'The reduction did not complete in time.');
  v=await watch('reduced to 1');
  Object.assign(answer,{afterReduce:{nativeStop:native(v),separateSl:left(v,'separate SL'),separateTp:left(v,'separate TP')}});
  if(test.id==='native-net'){
   await price();
   await place('Adding 1','entry',{size:1});
   await until(sizeIs(2),'The added contract did not fill in time.');
   v=await watch('added back to 2');
   answer.afterAdd={nativeStop:native(v),separateSl:left(v,'separate SL'),separateTp:left(v,'separate TP')};
  }
  await send('Closing the position','Position/closeContract',{accountId:io.accountId,contractId});
  await until(sizeIs(0),'The position did not close in time.');
  v=await watch('position closed');
  answer.afterClose={nativeStop:native(v),separateSl:left(v,'separate SL'),separateTp:left(v,'separate TP')};
  out.answer=answer;
  if(test.id==='native-net')out.conclusion=answer.afterPlacing===2&&answer.afterReduce.nativeStop===1&&answer.afterAdd.nativeStop===2&&answer.afterClose.nativeStop==='none'?'The native stop stayed beside the separate orders and always matched the position.':'The native stop did not match the position at every step.';
  else{
   const r=answer.afterReduce,c=answer.afterClose;
   out.conclusion=(r.separateSl===1&&r.separateTp===1?'Separate orders shrank with the position.':r.separateSl===2&&r.separateTp===2?'Separate orders did not shrink with the position.':'Separate orders changed unevenly after the reduction.')+' '+(c.separateSl==='cancelled'&&c.separateTp==='cancelled'?'Both were cancelled at the close.':'At least one kept working after the close.');
  }
 }
 // Test 5 places no separate orders, so only the native stop protects it. All
 // distances are ticks from the first entry; fromAverage uses the current
 // average price, because adding contracts moves it.
 async function scale(out,first,{watch,until,price,place,send,find,sizeIs,entry}){
  const answer={sizes:[]};out.answer=answer;let lastId=null;
  const record=v=>{
   const stops=find(v,'native stop'),raw=v.raw.orders.filter(o=>o.type===4),average=v.raw.positions[0]?.averagePrice;
   if(!v.position)stopWith('The position closed by itself, probably through the native stop.');
   if(stops.length!==1||raw.length!==1)stopWith(stops.length?'TopstepX showed more than one native stop.':'The native stop disappeared while the position was open.');
   const row={size:v.position.size,nativeStop:stops[0].size,ticks:stops[0].ticks,fromAverage:positive(average)?Math.round((raw[0].stopPrice-average)/tickSize):null,sameOrder:lastId===null?null:lastId===raw[0].id};
   lastId=raw[0].id;return row;
  };
  const reached=(n,message)=>until(v=>{if(!v.position)stopWith('The position closed by itself, probably through the native stop.');return sizeIs(n)(v);},message);
  answer.sizes.push(record(first));
  let size=1;
  for(const target of SCALE){
   await price();await place('Adding '+(target-size),'entry',{size:target-size});
   await reached(target,'The added contracts did not fill in time.');size=target;
   answer.sizes.push(record(await watch('added up to '+target)));
  }
  const now=answer.sizes.at(-1),distance=Math.abs(Math.abs(now.ticks)-MOVED)<10?MOVED_ALT:MOVED,wanted=-dir*distance;
  // Never ask for a stop on the wrong side of the market.
  const m=await price(),stopPrice=at(entry/tickSize+wanted);
  if((m-stopPrice)*dir<20*tickSize)stopWith('The market moved too close to the new stop level.');
  const moved=await send('Moving the native stop','Order/modify',{accountId:io.accountId,orderId:lastId,stopPrice},{refusable:true});
  const after=record(await watch(moved?'native stop moved':'moving the native stop was refused'));
  answer.move={accepted:!!moved,wantedTicks:wanted,...after};
  const didMove=!!moved&&Math.abs(after.ticks-wanted)<=1;
  await send('Reducing by 5','Position/partialCloseContract',{accountId:io.accountId,contractId,size:5});
  await reached(5,'The reduction did not complete in time.');
  answer.afterReduce=record(await watch('reduced to 5'));
  await price();await place('Adding 1','entry',{size:1});
  await reached(6,'The added contract did not fill in time.');
  answer.afterAdd=record(await watch('added up to 6'));
  await send('Closing the position','Position/closeContract',{accountId:io.accountId,contractId});
  await until(sizeIs(0),'The position did not close in time.');
  const end=await watch('position closed');
  answer.afterClose={nativeStop:find(end,'native stop').length?'still working':'none'};
  const rows=[...answer.sizes,answer.move,answer.afterReduce,answer.afterAdd],matched=rows.every(r=>r.nativeStop===r.size);
  const kept=[answer.afterReduce,answer.afterAdd].every(r=>Math.abs(r.ticks-after.ticks)<=1);
  out.conclusion='Stop distance at '+answer.sizes.map(r=>r.size+': '+Math.abs(r.ticks)).join(', ')+' ticks. '+(didMove?'RR could move it'+(kept?' and it stayed there after reducing and adding.':', but TopstepX moved it again after reducing or adding.'):moved?'TopstepX accepted the move but the stop did not go there.':'TopstepX refused to let RR move it.')+' Its size '+(matched?'always matched':'did not always match')+' the position.';
 }
 // Test 6: the native bracket carries the outermost SL and TP; one separate TP
 // sits inside it. The native stop is present throughout unless removing the
 // native TP also removes it, which is recorded and ends the test.
 async function outerBracket(out,first,{watch,until,price,place,send,find,sizeIs,fillTarget,entry}){
  const answer={},base=entry/tickSize;out.answer=answer;
  const record=v=>{
   if(!v.position)stopWith('The position closed by itself, probably through the native bracket.');
   const one=label=>{const o=find(v,label);return o.length===1?{size:o[0].size,ticks:o[0].ticks}:o.length?'several':'none';};
   return {size:v.position.size,stop:one('native stop'),target:one('native target')};
  };
  const nativeId=(v,type)=>{const o=v.raw.orders.filter(x=>x.type===type);return o.length===1?o[0].id:null;};
  const reached=(n,message,ms)=>until(v=>{if(!v.position)stopWith('The position closed by itself, probably through the native bracket.');return sizeIs(n)(v);},message,ms);
  const near=(side,ticks)=>typeof side==='object'&&Math.abs(side.ticks-ticks)<=1;
  const fits=r=>typeof r.stop==='object'&&r.stop.size===r.size;
  const targetFits=r=>typeof r.target==='object'&&r.target.size===r.size;
  answer.opened=record(first);
  const stopId=nativeId(first,4),targetId=nativeId(first,1);
  if(!stopId)stopWith('TopstepX did not show exactly one native stop.');
  if(!targetId)stopWith('No native TP appeared. In TopstepX set Profit to $500 as well as Risk.');
  // Never ask for a level on the wrong side of the market.
  const m=await price(),stopPrice=at(base-dir*OUTER.stop),limitPrice=at(base+dir*OUTER.target);
  if((m-stopPrice)*dir<20*tickSize||(limitPrice-m)*dir<20*tickSize)stopWith('The market moved too close to the new levels.');
  const stopMoved=await send('Moving the native stop','Order/modify',{accountId:io.accountId,orderId:stopId,stopPrice},{refusable:true});
  const targetMoved=await send('Moving the native TP','Order/modify',{accountId:io.accountId,orderId:targetId,limitPrice},{refusable:true});
  let v=await watch('native stop and TP moved');
  answer.moved={stopAccepted:!!stopMoved,targetAccepted:!!targetMoved,...record(v)};
  answer.moved.stopInPlace=near(answer.moved.stop,-dir*OUTER.stop);answer.moved.targetInPlace=near(answer.moved.target,dir*OUTER.target);
  const innerId=await place('Separate TP','separate TP',{type:1,side:exitSide,size:OUTER.inner,limitPrice:at(base+dir*OUTER.innerTicks)});
  answer.innerTpFill=await fillTarget(innerId);const acknowledged=clock();
  await reached(OUTER.size-OUTER.inner,'The separate TP did not fill in time.',SLOW_FILL_MS);
  answer.innerTpFill.fillMs=Math.round(clock()-acknowledged);
  v=await watch('separate TP took off '+OUTER.inner);answer.afterInnerTp=record(v);
  const lastTarget=nativeId(v,1);
  if(!lastTarget)answer.removed={accepted:null};
  else{
   const removed=await send('Removing the native TP','Order/cancel',{accountId:io.accountId,orderId:lastTarget},{refusable:true});
   v=await watch(removed?'native TP removed':'removing the native TP was refused');
   answer.removed={accepted:!!removed,...record(v)};
  }
  const gone=answer.removed.accepted===true&&answer.removed.target==='none';
  // Without a native stop, do not trade on: report it and let Close all run.
  if(answer.removed.accepted===null||answer.removed.stop!=='none'){
   await price();await place('Adding 1','entry',{size:1});
   await reached(OUTER.size-OUTER.inner+1,'The added contract did not fill in time.');
   answer.afterAdd=record(await watch('added 1'));
   await send('Closing the position','Position/closeContract',{accountId:io.accountId,contractId});
   await until(sizeIs(0),'The position did not close in time.');
   v=await watch('position closed');answer.afterClose={ordersLeft:v.orders.length};
  }
  const distance=x=>typeof x==='object'?Math.abs(x.ticks)+' ticks':x;
  out.conclusion=[
   'Opening '+OUTER.size+' put the stop at '+distance(answer.opened.stop)+' and the TP at '+distance(answer.opened.target)+'.',
   answer.moved.targetInPlace?'RR could move the native TP.':targetMoved?'TopstepX accepted the TP move but it did not go there.':'TopstepX refused to move the native TP.',
   answer.moved.stopInPlace?'RR could move the native stop.':'The native stop did not go where RR asked.',
   fits(answer.afterInnerTp)&&targetFits(answer.afterInnerTp)?'The bracket shrank to match when the separate TP filled.':'The bracket did not match after the separate TP filled.',
   answer.removed.accepted===null?'There was no native TP left to remove.':gone?(answer.removed.stop==='none'?'Removing the native TP also removed the stop.':'RR could remove the native TP and keep the stop'+(answer.afterAdd.target==='none'?'.':', but adding a contract brought the TP back.')):'The native TP could not be removed.',
   answer.afterAdd&&!fits(answer.afterAdd)?'The stop did not match after adding 1.':''
  ].filter(Boolean).join(' ');
 }
 // Test 7: exits deliberately add up to more than the position. One reverse
 // position proves the risk; clean rounds only show that it did not happen.
 async function overlappingStops(out,{read,watch,note,until,price,place,send,find,sizeIs,setEntry,test}){
  const answer={rounds:[]};out.answer=answer;
  const long=dir===1?'long':'short',signed=v=>v.position?(v.position.side===long?1:-1)*v.position.size:0;
  for(let round=1;round<=OVERLAP.rounds;round++){
   const label='round '+round+': ';
   await price();await place('Market entry','entry',{size:OVERLAP.size});
   let v=await until(sizeIs(OVERLAP.size),'The entry did not fill in time.');
   setEntry(v.raw.positions[0].averagePrice);
   v=await watch(label+'entry filled');
   out.automaticBracket=find(v,'native stop').length>0;
   const stops=v.raw.orders.filter(o=>o.type===4);
   if(!out.automaticBracket||stops.length!==1)stopWith('No native stop appeared after the entry. In TopstepX choose Position Brackets, set Risk and turn on the automatic bracket.');
   if(signed(v)!==OVERLAP.size)stopWith('The position changed before the test stops were set.');
   let m=await price();const level=ticks=>at(m/tickSize-dir*ticks);
   const innerId=await place('Inner SL','separate SL',{type:4,side:exitSide,size:OVERLAP.inner,stopPrice:level(OVERLAP.near)});
   const moved=await send('Moving the native stop','Order/modify',{accountId:io.accountId,orderId:stops[0].id,stopPrice:level(OVERLAP.far)},{refusable:true});
   const row={round,result:'not reached',partialSeen:false,endSize:null,follows:0};answer.rounds.push(row);
   if(!moved)row.result='native stop not moved';
   else{
    let followed=clock();
    // Keep the stops just behind a market that moves away. Inner SL first, so
    // it always stays the nearer one. A refusal is fine: it may just have filled.
    const chase=async()=>{
     const now=mark();if(!positive(now)||clock()-followed<OVERLAP.followMs||(now-m)*dir<3*tickSize)return;
     m=now;followed=clock();row.follows++;
     const inner=await send('Following with the inner SL','Order/modify',{accountId:io.accountId,orderId:innerId,stopPrice:level(OVERLAP.near)},{refusable:true});
     if(inner)await send('Following with the native stop','Order/modify',{accountId:io.accountId,orderId:stops[0].id,stopPrice:level(OVERLAP.far)},{refusable:true});
    };
    publish('running',test.name+': '+label+'waiting for the market to hit both stops');
    const wait=async(check,ms,follow)=>{const end=clock()+ms;for(;;){ok();const x=await read();if(check(x))return x;if(clock()>=end)return null;await follow?.();await delay(IDLE_POLL_MS);}};
    const touched=await wait(x=>signed(x)!==OVERLAP.size,OVERLAP.touchMs,chase);
    if(touched){
     row.partialSeen=signed(touched)===OVERLAP.size-OVERLAP.inner;note(label+'first change seen',touched);
     if(signed(touched)>0)await wait(x=>signed(x)<=0,OVERLAP.settleMs);
     v=await watch(label+'after both stops');row.endSize=signed(v);
     row.result=row.endSize<0?'reversed':row.endSize===0?'closed cleanly':'second stop not reached';
     row.innerSlLeft=find(v,'separate SL').length>0;
    }else note(label+'market did not reach the stops',await read());
   }
   if(row.result==='reversed'||round===OVERLAP.rounds)break;
   const c=await closeAll.run();if(c.status!=='flat')stopWith('RR could not verify that the account is flat between rounds.');
  }
  const count=t=>answer.rounds.filter(r=>r.result===t).length,reversed=answer.rounds.find(r=>r.result==='reversed'),clean=count('closed cleanly');
  if(!reversed&&!clean)stopWith('The market did not trigger both stops. Run this test again.');
  out.conclusion=reversed?'Yes: both stops filled and opened a reverse position of '+Math.abs(reversed.endSize)+'.':'Not seen: '+clean+' of '+answer.rounds.length+' rounds closed cleanly without a reverse position. This does not prove that it cannot happen.';
 }
 // Test 8: move both native orders outward step by step. Each side stops at its
 // first refusal and keeps the last accepted level. The native stop always
 // exists, but far away it gives no real protection, so only 1–2 contracts.
 async function farDistance(out,first,{read,note,watch,until,price,place,send,find,sizeIs,entry}){
  const base=entry/tickSize,sides={
   stop:{label:'native stop',type:4,sign:-dir,field:'stopPrice',back:FAR.backStop,open:true},
   target:{label:'native target',type:1,sign:dir,field:'limitPrice',back:FAR.backTarget,open:true}
  };
  const answer={attempts:[],largest:{stop:null,target:null}};out.answer=answer;
  const present=v=>{if(!v.position)stopWith('The position closed by itself, probably through the native bracket.');if(find(v,'native stop').length!==1)stopWith('The native stop disappeared while the position was open.');return v;};
  const levels=v=>{const one=label=>{const o=find(v,label);return o.length===1?{size:o[0].size,ticks:o[0].ticks}:null;};return {size:v.position.size,stop:one('native stop'),target:one('native target')};};
  present(first);answer.opened=levels(first);
  if(!answer.opened.target)stopWith('No native TP appeared. In TopstepX set Profit to $500 as well as Risk.');
  const ids={stop:first.raw.orders.find(o=>o.type===4).id,target:first.raw.orders.find(o=>o.type===1).id};
  const move=async(name,distance)=>{
   const s=sides[name],level=at(base+s.sign*distance);
   if(!positive(level))return {accepted:false,reason:'price would be zero or less'};
   delete out.refusal;
   const r=await send('Moving the '+s.label,'Order/modify',{accountId:io.accountId,orderId:ids[name],[s.field]:level},{refusable:true});
   const refusal=out.refusal;delete out.refusal;
   return r?{accepted:true}:{accepted:false,errorCode:refusal?.errorCode??null,messageTags:refusal?.messageTags??[]};
  };
  let v=first;
  for(const distance of FAR.steps){
   const row={distance};let tried=false;
   for(const name of ['stop','target'])if(sides[name].open){tried=true;row[name]=await move(name,distance);}
   if(!tried)break;
   await delay(FAR.settleMs);v=present(await read());note('asked for '+distance+' ticks',v);
   const now=levels(v);
   for(const name of ['stop','target'])if(row[name]){
    row[name].inPlace=!!now[name]&&Math.abs(now[name].ticks-sides[name].sign*distance)<=1;
    if(row[name].accepted&&row[name].inPlace)answer.largest[name]=distance;else sides[name].open=false;
   }
   answer.attempts.push(row);
  }
  await price();await place('Adding 1','entry',{size:1});
  await until(sizeIs(2),'The added contract did not fill in time.');
  v=present(await watch('added 1 while both are far away'));answer.afterAdd=levels(v);
  const stayed=['stop','target'].every(name=>answer.afterAdd[name]&&answer.afterAdd[name].size===2&&(answer.largest[name]===null||Math.abs(answer.afterAdd[name].ticks-sides[name].sign*answer.largest[name])<=1));
  // Never ask for a level on the wrong side of the market.
  const m=await price();
  if(['stop','target'].some(name=>(at(base+sides[name].sign*sides[name].back)-m)*sides[name].sign<20*tickSize))stopWith('The market moved too close to the return levels.');
  answer.back={};
  for(const name of ['stop','target'])answer.back[name]=await move(name,sides[name].back);
  v=present(await watch('both moved back'));
  const home=levels(v);
  for(const name of ['stop','target'])answer.back[name].inPlace=!!home[name]&&Math.abs(home[name].ticks-sides[name].sign*sides[name].back)<=1;
  await send('Closing the position','Position/closeContract',{accountId:io.accountId,contractId});
  await until(sizeIs(0),'The position did not close in time.');
  v=await watch('position closed');answer.afterClose={ordersLeft:v.orders.length};
  const most=FAR.steps.at(-1),say=n=>n===null?'could not be moved to '+FAR.steps[0]+' ticks':n===most?'accepted '+most+' ticks, the largest tried':'accepted up to '+n+' ticks';
  out.conclusion='The SL '+say(answer.largest.stop)+'. The TP '+say(answer.largest.target)+'. '+(stayed?'Both stayed there and grew when adding 1. ':'They did not both stay and grow when adding 1. ')+(answer.back.stop.inPlace&&answer.back.target.inPlace?'Both could be moved back.':'They could not both be moved back.');
 }
 // Test 15. First ask TopstepX to turn the native stop into a trailing stop
 // (Order/modify with trailPrice). If it stays a plain stop, place a separate
 // trailing stop for the position and see whether TopstepX treats it as part
 // of the position: does it follow the market, and is it gone after the close?
 async function trailing(out,first,{read,note,watch,until,price,place,send,find,sizeIs,entry}){
  const answer={};out.answer=answer;
  const nativeId=first.raw.orders.find(o=>o.type===4)?.id;
  if(!id(nativeId))stopWith('No native stop to work with.');
  const behind=m=>at(m/tickSize-dir*TRAIL.ticks);
  const kind=o=>!o?'gone':o.type===5?'trailing':o.type===4?'stop':'other';
  const trailTicks=o=>o?.type===5?distanceTicks(o.trailPrice,tickSize):null;
  delete out.refusal;
  const r=await send('Making the native stop trail','Order/modify',{accountId:io.accountId,orderId:nativeId,trailPrice:behind(await price())},{refusable:true});
  const refusal=out.refusal;delete out.refusal;
  let v=await watch('asked TopstepX to make the native stop trail');
  if(!v.position)stopWith('The position closed by itself.');
  let raw=v.raw.orders.find(o=>o.id===nativeId);
  answer.nativeToTrailing={accepted:!!r,errorCode:refusal?.errorCode??null,messageTags:refusal?.messageTags??[],nowIs:kind(raw),trailTicks:trailTicks(raw)};
  let followId=nativeId,label='native stop';
  if(answer.nativeToTrailing.nowIs!=='trailing'){
   label='separate trailing stop';
   followId=await place('Separate trailing stop',label,{type:5,side:exitSide,size:1,trailPrice:behind(await price())});
   v=await watch('separate trailing stop placed');
   if(!v.position)stopWith('The position closed by itself.');
   raw=v.raw.orders.find(o=>o.id===followId);
   const natives=find(v,'native stop');
   answer.separate={nowIs:kind(raw),trailTicks:trailTicks(raw),size:raw?.size??null,nativeStop:natives.length===1?natives[0].size:natives.length?'several':'none'};
   if(!raw)stopWith('TopstepX did not keep the separate trailing stop.');
  }
  // Follow the trailing stop while the market moves our way.
  const start=await price(),startStop=raw.stopPrice,end=clock()+TRAIL.followMs;let best=0,moved=0,changes=0,last=startStop;
  for(;;){
   await delay(IDLE_POLL_MS);
   const m=mark();if(positive(m))best=Math.max(best,Math.round(dir*(m-start)/tickSize));
   v=await read();
   if(!v.position){note('the position closed while following',v);answer.follow={closedBy:'a stop, while following'};break;}
   const o=v.raw.orders.find(x=>x.id===followId);
   if(!o){note('the trailing stop disappeared',v);answer.follow={closedBy:null,disappeared:true};break;}
   if(positive(o.stopPrice)&&o.stopPrice!==last){changes++;last=o.stopPrice;}
   if(positive(startStop)&&positive(o.stopPrice))moved=Math.round(dir*(o.stopPrice-startStop)/tickSize);
   if(best>=TRAIL.moved||clock()>=end){note('followed the market',v);break;}
  }
  answer.follow={marketTicks:best,stopTicks:moved,stopChanges:changes,...answer.follow};
  const trails=moved>=1?'yes':best>=TRAIL.moved?'no':'unclear';
  answer.follow.trails=trails;
  if(v.position){
   await send('Closing the position','Position/closeContract',{accountId:io.accountId,contractId});
   await until(sizeIs(0),'The position did not close in time.');
   v=await watch('position closed');
  }
  const left=find(v,label).length;
  answer.afterClose={trailingStopLeft:left>0,ordersLeft:v.orders.length};
  const how=trails==='yes'?'It followed the market ('+moved+' ticks for a '+best+'-tick move).':trails==='no'?'It did not follow a '+best+'-tick move.':'The market moved only '+best+' ticks, too little to see it follow; run it again.';
  out.conclusion=label==='native stop'
   ?'TopstepX turned the native stop into a trailing stop. '+how+' '+(left?'It was still there after the close.':'It was gone after the close.')
   :'TopstepX kept the native stop as a plain stop'+(r?' (it accepted the request without changing the type)':'')+'. A separate trailing stop was placed. '+how+' '+(left?'It kept working after the position closed, so RR would have to cancel it.':'TopstepX cancelled it with the position.');
  if(trails==='unclear')out.failed=true;
 }
 async function run(){
  if(used)throw Error('A test run can only start once.');used=true;
  try{await io.verifyPractice();}catch{return publish('stopped','Nothing was sent: this is not a verified Practice account.');}
  let mayHaveSent=false;
  for(const test of TESTS.filter(t=>tests.includes(t.id))){
   if(stopped||!active())return publish('stopped','Stopped. '+(mayHaveSent?'The account was verified flat after the last test.':'Nothing was sent.'));
   const out={id:test.id,name:test.name,question:test.question,status:'running',steps:[]};results.push(out);
   let clean=true;
   try{
    const first=await io.readBook();
    if(first.positions.length||first.orders.length){clean=false;stopWith('The account was not flat. Nothing was sent.');}
    mayHaveSent=true;await one(test,out);out.status=out.failed?'failed':'answered';delete out.failed;
   }catch(e){out.status='stopped';out.reason=e instanceof Finding?e.message:'The account could not be read.';}
   // Never touch positions or orders that this test did not start with.
   if(!clean)return publish('stopped',out.reason);
   if(mayHaveSent){
    publish('running',test.name+': closing everything');
    const c=await closeAll.run();for(let i=0;i<CLOSE_COST;i++)asked.push(clock());out.closeAll={status:c.status,rounds:c.rounds,remainingPositions:c.remainingPositions,remainingOrders:c.remainingOrders};
    if(c.status!=='flat')return publish('stopped','RR could not verify that the account is flat. '+c.message);
   }
  }
  const failed=results.filter(r=>r.status==='failed').length,unanswered=results.filter(r=>!['answered','failed'].includes(r.status)).length;
  if(failed)return publish('failed',failed+' of '+results.length+' tests did not go as intended'+(unanswered?', and '+unanswered+' stopped early':'')+'. The account is verified flat.');
  return publish(unanswered?'finished':'passed',unanswered?unanswered+' of '+results.length+' tests stopped early. The account is verified flat.':'All tests answered. The account is verified flat.');
 }
 return Object.freeze({run,stop:()=>{stopped=true;}});
}
module.exports={RESULT_SCHEMA,TESTS,DISTANCE,createIndependentOrderTests};
