// ORDER-11 tests 9 to 14: do limit and stop entries of Dynamic OCO behave at
// TopstepX as they do offline? The same order engine as normal trading does
// all the work; these tests only place, wait for a normal fill and compare.
// Practice Micro Gold, 1 or 2 contracts. Run by practiceIndependentOrders.js,
// which starts every test flat and ends it with Close all.
const {createBracketTrading,bracketView}=require('./practiceBracketTrading');
const {seenFor}=require('./practiceWaitingEntries');
// Distances in ticks. near: where an entry waits. far: an order that is not
// to fill. chaseMs: how long the market may stay away before RR moves closer.
const PLAN=Object.freeze({stop:60,target:90,near:3,closer:2,far:45,chaseMs:12000,fillMs:240000,pollMs:3000,lateMs:12000,
 // TopstepX allows about 200 requests a minute for everything RR does, and
 // the account view needs its share. A new step waits until this many are left
 // in the last minute; closeCost is what Close all may use.
 calm:55,closeCost:12,refusals:4,joinAway:10});
const WAITING_TESTS=Object.freeze([
 Object.freeze({id:'wait-limit',group:'waiting',name:'9. Limit entries',question:'Buy and sell: do SL and TP go to the right place when it fills?'}),
 Object.freeze({id:'wait-stop',group:'waiting',name:'10. Stop entries',question:'The same for buy and sell stops.'}),
 Object.freeze({id:'wait-both',group:'waiting',name:'11. Both directions waiting',question:'Does the opposite order stay after the fill, and after the close?'}),
 Object.freeze({id:'wait-add',group:'waiting',name:'12. Adding to a position',question:'Do the lines stay, and do orders that would add go when the position closes?'}),
 Object.freeze({id:'wait-late',group:'waiting',name:'13. Filled while RR was closed',question:'Does TopstepX protect it, and does RR put it right later?'}),
 Object.freeze({id:'wait-turn',group:'waiting',name:'14. Turned around by a larger order',question:'Does the new position get its own SL and TP?'})
]);
// Test 16: TopstepX's own Join bid and Join ask as an entry.
const JOIN_TEST=Object.freeze({id:'wait-join',group:'join',name:'16. Join bid and ask',question:'Buy and sell: what price does the order get, can it be moved, and do SL and TP go to the right place when it fills?'});
async function runWaitingTest(test,out,{io,contractId,tickSize,mark,dir,active,delay,clock,closeAll,note,view,price,setEntry,stopWith,labels,asked}){
 // Plans live only in this run, so the ticket's own saved ones are untouched.
 // asked: when each request of this run was sent, shared by all its tests.
 const count=n=>{for(let i=0;i<n;i++)asked.push(clock());};
 const direct=io;io={...direct,readBook:()=>{count(2);return direct.readBook();},readOrder:id=>{count(1);return direct.readOrder(id);},send:(route,body)=>{count(1);return direct.send(route,body);}};
 const stored=new Map(),plans={load:async()=>[...stored.values()].map(p=>({...p})),save:async p=>{stored.set(p.tag,{...p});},remove:async tag=>{stored.delete(tag);}};
 const guarded={...io,authorize:async()=>active()&&await io.authorize()===true};
 const engine=createBracketTrading({io:guarded,contractId,tickSize,mark,plans,delay,clock});
 out.checks=[];
 const check=(what,ok,detail)=>{out.checks.push({what,ok:!!ok,...(detail===undefined?{}:{detail})});return !!ok;};
 const alive=()=>{if(!active())stopWith('Stopped before the next step.');};
 const book=async()=>{const raw=await io.readBook();return {shown:view(raw),b:bracketView(raw,contractId)};};
 const must=async(what,work)=>{alive();const o=await work;if(o.status!=='done')stopWith(what+': '+(o.message||'RR could not confirm it.'));return o;};
 const ticksAt=(m,away)=>Number((Math.round(m/tickSize+away)*tickSize).toPrecision(14));
 const planOf=side=>[...stored.values()].filter(p=>p.side===side);
 const waitingOf=(b,side)=>b.entries.filter(o=>o.side===(side==='long'?0:1));
 // Below the market for a buy limit and a sell stop, above for the others.
 const sign=(side,type)=>(type==='limit')===(side==='long')?-1:1;
 // Only before a new order, never while one still needs its SL and TP.
 const breathe=async()=>{const recent=()=>{const from=clock()-60000;while(asked.length&&asked[0]<=from)asked.shift();return asked.length;};while(recent()>PLAN.calm){alive();await delay(1000);}};
 const enter=async()=>{await breathe();await price();return engine.enter({direction:main,quantity:1,seen:null,stopTicks:PLAN.stop,targetTicks:PLAN.target});};
 async function place(side,type,away,quantity,b=null){
  await breathe();
  for(let i=0;;i++){
   const m=await price(),before=new Set(stored.keys()),o=await engine.placeWaiting({direction:side,type,price:ticksAt(m,sign(side,type)*away),quantity,seen:b?.position?{side:b.position.side,size:b.position.size}:null,stopTicks:PLAN.stop,targetTicks:PLAN.target});
   if(o.status==='done'){const plan=[...stored.values()].find(p=>!before.has(p.tag));if(!plan)stopWith('RR lost track of the order it placed.');labels.set(plan.orderId,'waiting '+(side==='long'?'buy':'sell'));return plan;}
   // A fast market can pass the level before it is sent; nothing was sent then.
   if(o.status!=='blocked'||i>=4)stopWith('Placing the order: '+o.message);
   alive();await delay(500);
  }
 }
 // Waits for an ordinary fill and moves the order closer while the market
 // stays away. Never crosses the market itself.
 async function filled(plan){
  const end=clock()+PLAN.fillMs;let moved=clock(),refused=0;out.moves??=0;
  for(;;){
   alive();const now=await book(),row=now.b.entries.find(o=>o.customTag===plan.tag);
   if(row&&(row.fillVolume??0)>0&&row.fillVolume<row.size)out.partialFillSeen=true;
   if(!row)return now;
   if(clock()>=end){note('timed out waiting',now.shown);stopWith('The market did not reach the order in time. Run this test again.');}
   const m=mark();
   if(clock()-moved>=PLAN.chaseMs&&m>0){
    moved=clock();
    const level=ticksAt(m,sign(plan.side,plan.type)*(PLAN.closer+refused*2)),at=row.limitPrice??row.stopPrice;
    if((level-at)*sign(plan.side,plan.type)<0){const o=await engine.moveWaiting({orderId:row.id,price:level});if(o.status==='done')out.moves++;
     // The last trade is not the bid or ask: with a wide spread TopstepX can
     // refuse a stop this close. The order is still where it was.
     else if(o.refusal&&refused<PLAN.refusals){refused++;(out.refusedMoves??=[]).push({ticksFromPrice:Math.round((level-m)/tickSize),...o.refusal});}
     else if(!['blocked','changed'].includes(o.status))stopWith('Moving the order: '+o.message);}
   }
   await delay(PLAN.pollMs);
  }
 }
 const opened=async()=>{for(let i=0;i<20;i++){const now=await book();if(now.b.position)return now;await delay(500);}stopWith('The order is gone but no position appeared.');};
 const away=(b,kind)=>{const row=b[kind];return row?Math.round(((row.stopPrice??row.limitPrice)-b.position.averagePrice)/tickSize):null;};
 // The position as it must be: size, and both native orders at the plan.
 function verify(what,b,side,size,{stop=PLAN.stop,target=PLAN.target}={}){
  const s=side==='long'?1:-1,p=b.position;
  if(!check(what+': '+side+' '+size,p?.side===side&&p.size===size,p?p.side+' '+p.size:'flat'))return;
  // The average can lie between two ticks.
  check(what+': SL at '+stop+' ticks',b.stop?.size===size&&Math.abs(away(b,'stop')+s*stop)<=1,b.stop?away(b,'stop')+' for '+b.stop.size:'none');
  check(what+': TP at '+target+' ticks',b.target?.size===size&&Math.abs(away(b,'target')-s*target)<=1,b.target?away(b,'target')+' for '+b.target.size:'none');
 }
 // After a fill: what TopstepX itself did, then what RR made of it.
 async function settleFill(what,side,size){
  let now=await opened();setEntry(now.b.position.averagePrice);
  for(let i=0;i<8&&!(now.b.stop&&now.b.target);i++){await delay(400);now=await book();if(!now.b.position)stopWith('The position closed right after the fill.');}
  note(what+' filled',now.shown);
  out.automaticBracket=!!now.b.stop;
  check(what+': TopstepX added an SL and a TP',now.b.stop&&now.b.target,(now.b.stop?'SL '+away(now.b,'stop'):'no SL')+', '+(now.b.target?'TP '+away(now.b,'target'):'no TP'));
  const at=clock(),o=await engine.settle();out.settleMs=Math.round(clock()-at);
  const after=await book();note(what+' set by RR',after.shown);
  check(what+': RR set the lines',o.status==='done',o.message||undefined);
  verify(what,after.b,side,size);
  return after;
 }
 const clean=async()=>{count(PLAN.closeCost);const c=await closeAll.run();if(c.status!=='flat')stopWith('RR could not verify that the account is flat between the steps.');stored.clear();};
 // Closed by TopstepX, as an SL or TP would: RR's close is not used.
 const closeOutside=async()=>{alive();if(await guarded.authorize()!==true)stopWith('RR trading is locked on this device.');let r;try{r=await io.send('Position/closeContract',{accountId:io.accountId,contractId});}catch{/* read below */}if(r&&r.success!==true)stopWith('Closing the position was refused by TopstepX.');for(let i=0;i<20;i++){if(!(await book()).b.position)return;await delay(500);}stopWith('The position did not close in time.');};
 const main=dir===1?'long':'short',other=dir===1?'short':'long';
 const word=side=>side==='long'?'Buy':'Sell';
 if(test.id==='wait-limit'||test.id==='wait-stop'){
  const type=test.id==='wait-limit'?'limit':'stop';
  for(const side of ['long','short']){
   if(side==='short')await clean();
   const plan=await place(side,type,PLAN.near,2);note(word(side)+' '+type+' waiting',(await book()).shown);
   await filled(plan);await settleFill(word(side)+' '+type,side,2);
  }
 }else if(test.id==='wait-join'){
  out.join=[];
  for(const side of ['long','short']){
   if(side==='short')await clean();
   await breathe();
   const name=side==='long'?'Join bid':'Join ask',m=await price();
   await must(name,engine.placeWaiting({direction:side,type:'limit',join:true,quantity:1,seen:null,stopTicks:PLAN.stop,targetTicks:PLAN.target}));
   const plan=planOf(side)[0];if(!plan)stopWith('RR lost track of the order it placed.');
   labels.set(plan.orderId,name);
   let now=await book();note(name+' placed',now.shown);
   const row=now.b.entries.find(o=>o.customTag===plan.tag),found={side,working:!!row};out.join.push(found);
   if(row){
    // Compared with the last trade, so a few ticks of spread and movement.
    const priced=Number.isFinite(row.limitPrice)&&row.limitPrice>0;
    found.ticksFromLast=priced?Math.round((row.limitPrice-m)/tickSize):null;
    check(name+': the order has a price',priced);
    if(!priced)stopWith('TopstepX does not report the price of this order.');
    const o=await engine.moveWaiting({orderId:row.id,price:ticksAt(m,(side==='long'?-1:1)*PLAN.joinAway)});
    now=await book();note(name+' moved',now.shown);
    found.moved=o.status;
    // Filled first: then moving was simply not tried.
    if(now.b.entries.some(x=>x.customTag===plan.tag))check(name+': can be moved',o.status==='done',o.message||undefined);
    await filled(plan);
   }
   await settleFill(name,side,1);
  }
 }else if(test.id==='wait-both'){
  const opposite=await place(other,'stop',PLAN.far,1),entry=await place(main,'limit',PLAN.near,1);
  note('both waiting',(await book()).shown);
  await filled(entry);let now=await settleFill(word(main)+' limit',main,1);
  check('Opposite order still waits after the fill',waitingOf(now.b,other).some(o=>o.customTag===opposite.tag));
  await closeOutside();const o=await engine.settle();now=await book();note('closed at TopstepX',now.shown);
  check('RR reported no problem after the close',o.status==='done',o.message||undefined);
  check('Opposite order still waits after the close',waitingOf(now.b,other).some(x=>x.customTag===opposite.tag));
  check('Nothing else is left',now.b.orders.length===1,now.b.orders.length+' order(s)');
 }else if(test.id==='wait-add'){
  await must('Market entry',enter());
  let now=await book();setEntry(now.b.position?.averagePrice);note('opened 1',now.shown);
  const levels=b=>[b.stop?.stopPrice,b.target?.limitPrice],before=levels(now.b);
  await filled(await place(main,'limit',PLAN.near,1,now.b));
  for(let i=0;i<20&&now.b.position?.size!==2;i++){await delay(500);now=await book();}
  const o=await engine.settle();now=await book();note('added 1',now.shown);
  check('RR reported no problem after adding',o.status==='done',o.message||undefined);
  check('Position is 2',now.b.position?.size===2,now.b.position?.size??'flat');
  check('SL and TP stayed at their prices',JSON.stringify(levels(now.b))===JSON.stringify(before));
  check('SL and TP grew to 2',now.b.stop?.size===2&&now.b.target?.size===2,(now.b.stop?.size??'none')+' and '+(now.b.target?.size??'none'));
  if(!now.b.position)stopWith('The position closed by itself.');
  await place(main,'limit',PLAN.far,1,now.b);note('another one waiting',(await book()).shown);
  await must('Closing the position',engine.reduce({quantity:now.b.position.size,seen:{side:main,size:now.b.position.size}}));
  await engine.settle();now=await book();note('closed with RR',now.shown);
  check('Closing with RR also removed the waiting order',!now.b.position&&!now.b.orders.length,now.b.orders.length+' order(s)');
  await clean();
  await must('Market entry',enter());
  now=await book();await place(main,'limit',PLAN.far,1,now.b);await closeOutside();
  await engine.settle();now=await book();note('closed at TopstepX',now.shown);
  check('After a close at TopstepX RR removed the waiting order',!now.b.position&&!now.b.orders.length,now.b.orders.length+' order(s)');
 }else if(test.id==='wait-late'){
  await filled(await place(main,'limit',PLAN.near,2));let now=await opened();setEntry(now.b.position.averagePrice);
  // RR does nothing for a while, as if it had been closed.
  const end=clock()+PLAN.lateMs;while(clock()<end){alive();await delay(PLAN.pollMs);}
  now=await book();if(!now.b.position)stopWith('The position closed by itself while RR waited.');note('RR waited '+PLAN.lateMs/1000+' seconds',now.shown);
  check('TopstepX protected it meanwhile',now.b.stop?.size===2,now.b.stop?'SL '+away(now.b,'stop'):'no SL');
  await settleFill('Later',main,2);
 }else if(test.id==='wait-turn'){
  const larger=await place(other,'stop',PLAN.far,2);
  await must('Market entry',enter());
  await must('Following the position',engine.settle());
  let now=await book();setEntry(now.b.position?.averagePrice);note('opened 1, larger order waiting',now.shown);
  check('RR knows it goes against the position',planOf(other)[0]?.seen===seenFor({side:other},now.b.position)&&planOf(other)[0]?.seen==='against');
  await filled(larger);
  for(let i=0;i<20;i++){now=await book();if(now.b.position?.side===other)break;await delay(500);}
  if(now.b.position?.side!==other){note('after the larger order',now.shown);check('Position turned to '+other+' 1',false,now.b.position?now.b.position.side+' '+now.b.position.size:'flat');}
  else await settleFill('Turned around',other,1);
 }
 if(out.partialFillSeen)out.checks.push({what:'A partial fill happened during this test',ok:true});
 const failed=out.checks.filter(c=>!c.ok);
 out.failed=failed.length>0;
 out.conclusion=failed.length?'Not as intended: '+failed.map(c=>c.what+(c.detail===undefined?'':' (was: '+c.detail+')')).join('; ')+'.':'Works as intended. '+out.checks.length+' checks passed.';
}
module.exports={WAITING_TESTS,JOIN_TEST,PLAN,runWaitingTest};
