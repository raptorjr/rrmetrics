// Dynamic OCO step 1 against an offline fake of TopstepX Position Brackets.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createBracketTrading,bracketView,hiddenDistance,bracketDraftKind,ticksFromField,validBracketEntryPreference,FAR_TICKS,farTicks}=require('./practiceBracketTrading');
const {otherMarketsToTidy,bracketBook,bracketGesture,bracketPending,pendingBracketBook,bracketPendingOver}=require('./practiceBracketDisplay');
const accountId=77,contractId='CON.F.US.MGC.G27',tick=.1;
const r=v=>Number((Math.round(v/tick)*tick).toPrecision(14));
function topstep({tick=.1,price=3642.4,contractId='CON.F.US.MGC.G27',risk=500,bracket=true,target=true,lag=0,answer={},fill=true,readFails=0,others=[]}={}){
 const r=v=>Number((Math.round(v/tick)*tick).toPrecision(14));
 let next=100,mark=price,position=null,orders=[...others],at=0,history=[];const sent=[];
 const sign=()=>position.type===1?1:-1;
 const sync=opened=>{
  if(!position){orders=orders.filter(o=>o.customTag||o.foreign);return;}
  if(opened&&bracket){
   const d=risk/position.size*tick,exit=position.type===1?1:0;
   orders.push({id:next++,accountId,contractId,type:4,side:exit,size:position.size,status:1,stopPrice:r(position.averagePrice-sign()*d)});
   if(target)orders.push({id:next++,accountId,contractId,type:1,side:exit,size:position.size,status:1,limitPrice:r(position.averagePrice+sign()*d)});
  }
  orders=orders.map(o=>o.customTag||o.foreign?o:{...o,size:position.size});
 };
 const snap=()=>structuredClone({orders,positions:position?[position]:[]});
 const trade=(side,size)=>{
  const n=(position?sign()*position.size:0)+(side===0?1:-1)*size,opened=!position;
  position=n?{id:5,accountId,contractId,type:n>0?1:2,size:Math.abs(n),averagePrice:position?.averagePrice??mark}:null;sync(opened);
 };
 const io={accountId,authorize:async()=>answer.locked!==true,
  readBook:async()=>{if(readFails-->0)throw Error('read');if(lag&&history.length){const old=history.filter(h=>h.until>at);if(old.length)return old[0].book;}return snap();},
  send:async(route,b)=>{
   sent.push([route,b]);const a=answer[route];
   if(a==='refuse')return {success:false,errorCode:2};
   if(a==='lost-before')throw Error('timeout');
   const before=snap();
   if(route==='Order/place'&&b.type!==2){const o={id:next++,accountId,contractId,type:b.type,side:b.side,size:b.size,status:1,customTag:b.customTag,...(b.type===4?{stopPrice:b.stopPrice}:{limitPrice:b.limitPrice})};assert.ok(b.type===4?(b.side===1?b.stopPrice<mark:b.stopPrice>mark):(b.side===1?b.limitPrice>mark:b.limitPrice<mark),'separate order on the wrong side');orders.push(o);check();}
   else if(route==='Order/cancel'){const o=orders.find(x=>x.id===b.orderId);if(!o)return {success:false,errorCode:5};orders=orders.filter(x=>x!==o);}
   else if(route==='Order/place'){if(fill)trade(b.side,b.size);}
   else if(route==='Order/modify'){const o=orders.find(x=>x.id===b.orderId);assert.ok(o);if(b.size!==undefined){assert.match(o.customTag??'',/^rrp-in-/);o.size=b.size;}check();
    if(b.stopPrice!=null){assert.ok(o.side===1?b.stopPrice<mark:b.stopPrice>mark,'stop on the wrong side');o.stopPrice=b.stopPrice;}
    if(b.limitPrice!=null){assert.ok(o.side===1?b.limitPrice>mark:b.limitPrice<mark,'target on the wrong side');o.limitPrice=b.limitPrice;}}
   else if(route==='Position/partialCloseContract')trade(position.type===1?1:0,b.size);
   else if(route==='Position/closeContract'){if(position)trade(position.type===1?1:0,position.size);}
   else throw Error('unexpected '+route);
   if(lag)history=[{until:at+lag,book:before}];
   if(a==='lost-after')throw Error('timeout');
   return {success:true,errorCode:0,orderId:route==='Order/place'?next++:undefined};
  }};
 // The rule that keeps a split safe: separate orders on one side never add up
 // to more than the position.
 const check=()=>{for(const type of [1,4])assert.ok(orders.filter(o=>o.type===type&&/^rrp-in-/.test(o.customTag??'')).reduce((n,o)=>n+o.size,0)<=(position?.size??0),'too many separate orders');};
 const fillOrder=o=>{orders=orders.filter(x=>x.id!==o.id);trade(o.side,o.size);};
 const engine=createBracketTrading({io,contractId,tickSize:tick,mark:()=>mark,delay:async ms=>{at+=ms;},clock:()=>at});
 return {engine,sent,io,answer,view:()=>bracketView(snap(),contractId),setMark:m=>{mark=m;},routes:()=>sent.map(s=>s[0]),seen:()=>{const p=bracketView(snap(),contractId).position;return p&&{side:p.side,size:p.size};},trade,fillOrder,size:()=>position?.size??0,orders:()=>orders,rough:list=>{orders=list(orders);}};
}
const ticks=(t,kind)=>{const v=t.view(),p=v[kind].stopPrice??v[kind].limitPrice;return Math.round((p-v.position.averagePrice)/tick);};

test('entry puts SL and TP where the ticket says, for any size and both sides',async()=>{
 for(const [direction,s] of [['long',1],['short',-1]])for(const quantity of [1,6,20]){
  const t=topstep(),acks=[];const o=await t.engine.enter({direction,quantity,seen:null,stopTicks:80,targetTicks:160,onSent:a=>acks.push(a)});
  assert.equal(o.status,'done',JSON.stringify(o));assert.equal(o.message,'');assert.equal(acks.length,1);
  assert.deepEqual([t.view().position.size,ticks(t,'stop'),ticks(t,'target')],[quantity,-80*s,160*s]);
  assert.deepEqual(t.routes(),['Order/place','Order/modify','Order/modify']);assert.equal(t.sent[0][1].size,quantity);
 }
});
test('empty fields mean none: both native orders move far away, are kept and are recognised as hidden',async()=>{
 const t=topstep(),o=await t.engine.enter({direction:'long',quantity:2,seen:null});
 assert.equal(o.status,'done');assert.deepEqual([ticks(t,'stop'),ticks(t,'target')],[-FAR_TICKS,FAR_TICKS]);
 const v=t.view();assert.ok(hiddenDistance(v.stop.stopPrice,v.position.averagePrice,tick));assert.ok(!t.routes().includes('Order/cancel'));
 // and one can be set later, still the same TopstepX order
 const stopId=v.stop.id;assert.equal((await t.engine.setLine({kind:'stop',ticks:50})).status,'done');
 assert.equal(t.view().stop.id,stopId);assert.equal(ticks(t,'stop'),-50);
 assert.equal((await t.engine.setLine({kind:'stop',ticks:null})).status,'done');assert.equal(ticks(t,'stop'),-FAR_TICKS);
});
test('add, reduce and close never touch the bracket: TopstepX follows',async()=>{
 const t=topstep();await t.engine.enter({direction:'long',quantity:2,seen:null,stopTicks:50,targetTicks:90});const n=t.sent.length;
 assert.equal((await t.engine.enter({direction:'long',quantity:8,seen:t.seen(),stopTicks:10,targetTicks:10})).status,'done');
 assert.deepEqual([t.view().stop.size,ticks(t,'stop'),ticks(t,'target')],[10,-50,90]);
 assert.equal((await t.engine.reduce({quantity:4,seen:t.seen()})).status,'done');assert.equal(t.view().target.size,6);
 assert.equal((await t.engine.reduce({quantity:6,seen:t.seen()})).status,'done');
 assert.deepEqual([t.view().position,t.view().others.length],[null,0]);
 assert.deepEqual(t.routes().slice(n),['Order/place','Position/partialCloseContract','Position/closeContract']);
});
test('dragging a line moves only that order; past the market closes everything at market',async()=>{
 for(const kind of ['stop','target']){
  const t=topstep();await t.engine.enter({direction:'long',quantity:3,seen:null,stopTicks:50,targetTicks:50});
  const row=t.view()[kind];assert.equal((await t.engine.setLine({kind,orderId:row.id,price:kind==='stop'?3640.03:3650.04})).status,'done');
  assert.equal(t.view()[kind].stopPrice??t.view()[kind].limitPrice,kind==='stop'?3640:3650);const n=t.sent.length;
  assert.equal((await t.engine.setLine({kind,orderId:row.id,price:kind==='stop'?3643:3642})).status,'done');
  assert.deepEqual(t.routes().slice(n),['Position/closeContract']);assert.equal(t.view().position,null);
 }
});
test('a press based on an outdated position sends nothing',async()=>{
 const t=topstep();t.trade(0,2);
 assert.equal((await t.engine.enter({direction:'long',quantity:1,seen:null})).status,'changed');
 assert.equal((await t.engine.enter({direction:'long',quantity:1,seen:{side:'long',size:1}})).status,'changed');
 assert.equal((await t.engine.enter({direction:'short',quantity:1,seen:{side:'long',size:2}})).status,'changed');
 assert.equal((await t.engine.reduce({quantity:1,seen:{side:'short',size:2}})).status,'changed');
 assert.equal((await t.engine.setLine({kind:'stop',orderId:1,price:3600})).status,'changed');
 assert.equal(t.sent.length,0);
});
test('closing everything still closes everything when the size just changed',async()=>{
 const t=topstep();t.trade(0,5);assert.equal((await t.engine.reduce({quantity:3,seen:{side:'long',size:3}})).status,'done');
 assert.equal(t.view().position,null);
});
test('a lost answer is resolved by reading and is never sent again',async()=>{
 const a=topstep({answer:{'Order/place':'lost-after'}});assert.equal((await a.engine.enter({direction:'long',quantity:2,seen:null,stopTicks:40,targetTicks:null})).status,'done');
 assert.equal(a.routes().filter(x=>x==='Order/place').length,1);assert.equal(a.view().position.size,2);
 const b=topstep({answer:{'Order/place':'lost-before'}}),o=await b.engine.enter({direction:'long',quantity:2,seen:null});
 assert.equal(o.status,'unclear');assert.match(o.message,/before trying again/);assert.equal(b.sent.length,1);
 const c=topstep({answer:{'Position/closeContract':'lost-before'}});c.trade(0,1);
 assert.equal((await c.engine.reduce({quantity:1,seen:c.seen()})).status,'unclear');assert.equal(c.sent.length,1);
});
test('slow and failing reads do not cause a second send',async()=>{
 const t=topstep({lag:3000});assert.equal((await t.engine.enter({direction:'short',quantity:4,seen:null,stopTicks:30,targetTicks:60})).status,'done');
 assert.deepEqual(t.routes(),['Order/place','Order/modify','Order/modify']);
 const f=topstep({readFails:1});assert.equal((await f.engine.enter({direction:'long',quantity:1,seen:null})).status,'blocked');assert.equal(f.sent.length,0);
});
test('refusals are reported plainly and leave the lines where they were',async()=>{
 const t=topstep({answer:{'Order/modify':'refuse'}}),o=await t.engine.enter({direction:'long',quantity:1,seen:null,stopTicks:40,targetTicks:40});
 assert.equal(o.status,'partial');assert.match(o.message,/refused to move the SL.*refused to move the TP/);assert.equal(ticks(t,'stop'),-500);
 const p=topstep({answer:{'Order/place':'refuse'}});assert.equal((await p.engine.enter({direction:'long',quantity:1,seen:null})).status,'refused');assert.equal(p.view().position,null);
 const l=topstep({answer:{locked:true}});assert.equal((await l.engine.enter({direction:'long',quantity:1,seen:null})).status,'blocked');assert.equal(l.sent.length,0);
});
test('no automatic bracket is said at once; a missing TP only matters when wanted',async()=>{
 const none=await topstep({bracket:false}).engine.enter({direction:'long',quantity:1,seen:null,stopTicks:40});
 assert.equal(none.status,'no-bracket');assert.match(none.message,/no stop/);
 const t=topstep({target:false});assert.equal((await t.engine.enter({direction:'long',quantity:1,seen:null,stopTicks:40})).status,'done');assert.equal(ticks(t,'stop'),-40);
 assert.match((await topstep({target:false}).engine.enter({direction:'long',quantity:1,seen:null,stopTicks:40,targetTicks:40})).message,/did not add a TP/);
});
test('a level the price already passed is not sent; the other line still is',async()=>{
 const t=topstep();const send=t.io.send;t.io.send=async(route,b)=>{const x=await send(route,b);if(route==='Order/place')t.setMark(3640);return x;};
 const o=await t.engine.enter({direction:'long',quantity:1,seen:null,stopTicks:10,targetTicks:50});
 assert.equal(o.status,'partial');assert.match(o.message,/already passed your SL/);assert.equal(ticks(t,'stop'),-500);assert.equal(ticks(t,'target'),50);
});
test('unknown orders are never touched: they block an entry and are reported after a close',async()=>{
 const other={id:9,accountId,contractId,type:1,side:0,size:1,status:1,limitPrice:3600,foreign:true},t=topstep({others:[other]});
 assert.equal((await t.engine.enter({direction:'long',quantity:1,seen:null})).status,'blocked');assert.equal(t.sent.length,0);
 t.trade(0,1);const o=await t.engine.reduce({quantity:1,seen:t.seen()});assert.equal(o.status,'partial');assert.match(o.message,/1 order\(s\) are still working/);
 assert.ok(!t.routes().includes('Order/cancel'));
});
test('ticket rules: fields, saved values and what a press means',()=>{
 assert.deepEqual(['',' ','100','0','1.5','abc','3001'].map(ticksFromField),[null,null,100,undefined,undefined,undefined,undefined]);
 assert.ok(validBracketEntryPreference({enabled:true,stopTicks:null,targetTicks:50}));assert.ok(!validBracketEntryPreference({enabled:true,stopTicks:0,targetTicks:50}));
 const state=position=>({position,maxQuantity:20,entryReady:true}),long={direction:'long',quantity:5},kind=(p,direction,quantity,type='market')=>bracketDraftKind(state(p),{direction,quantity,type});
 assert.deepEqual([kind(null,'long',20),kind(null,'long',21),kind(long,'long',15),kind(long,'long',16),kind(long,'short',4),kind(long,'short',5),kind(long,'short',6),kind(long,'long',1,'limit')],['open',null,'add',null,'reduce','close','close',null]);
});
test('selling more than is held closes the position and never opens the other side',async()=>{
 const t=topstep();t.trade(0,2);const o=await t.engine.reduce({quantity:5,seen:t.seen()});
 assert.equal(o.status,'done');assert.equal(t.seen(),null);assert.deepEqual(t.routes(),['Position/closeContract']);
});
const at=n=>r(3642.4+n*tick);
// The lines as the trader sees them: [ticks from entry, contracts], sorted.
const lines=(t,kind)=>{const v=t.view(),f=kind==='stop'?'stopPrice':'limitPrice',inner=v.inner.filter(o=>o.type===(kind==='stop'?4:1)),avg=v.position.averagePrice;
 const out=inner.map(o=>[Math.round((o[f]-avg)/tick),o.size]),rest=v.position.size-inner.reduce((n,o)=>n+o.size,0);
 assert.equal(v[kind].size,v.position.size);const n=Math.round((v[kind][f]-avg)/tick);if(rest>0&&Math.abs(n)<FAR_TICKS)out.push([n,rest]);
 return out.sort((a,b)=>a[0]-b[0]);};
const lineId=(t,kind,ticksAway)=>{const v=t.view(),f=kind==='stop'?'stopPrice':'limitPrice';return [...v.inner.filter(o=>o.type===(kind==='stop'?4:1)),v[kind]].find(o=>o[f]===at(ticksAway))?.id;};
const move=(t,kind,from,to,quantity)=>t.engine.setLine({kind,orderId:from===null?t.view()[kind].id:lineId(t,kind,from),...(quantity?{quantity}:{}),...(to===null?{ticks:null}:{price:at(to)})});
async function opened(quantity=6,options={}){const t=topstep(options);const o=await t.engine.enter({direction:'long',quantity,seen:null,stopTicks:100,targetTicks:150});assert.equal(o.status,'done',o.message);return t;}
const ok=async p=>{const o=await p;assert.equal(o.status,'done',JSON.stringify(o));};

test('the design example: three TPs and two SLs on six contracts',async()=>{
 const t=await opened();
 await ok(move(t,'target',150,100,2));await ok(move(t,'target',150,50,2));await ok(move(t,'stop',-100,-50,3));
 assert.deepEqual(lines(t,'target'),[[50,2],[100,2],[150,2]]);assert.deepEqual(lines(t,'stop'),[[-100,3],[-50,3]]);
 assert.equal(t.view().others.length,0);assert.deepEqual([t.view().stop.size,t.view().target.size],[6,6]);
});
test('split outward: TopstepX\'s own order becomes the new outermost line',async()=>{
 const t=await opened();const native=t.view().target.id;
 await ok(move(t,'target',150,200,1));assert.deepEqual(lines(t,'target'),[[150,5],[200,1]]);assert.equal(t.view().target.id,native);assert.equal(ticks(t,'target'),200);
 await ok(move(t,'stop',-100,-140,4));assert.deepEqual(lines(t,'stop'),[[-140,4],[-100,2]]);
});
test('merge in every direction leaves one order less',async()=>{
 const t=await opened();await ok(move(t,'target',150,100,2));await ok(move(t,'target',150,50,2));
 await ok(move(t,'target',50,100));assert.deepEqual(lines(t,'target'),[[100,4],[150,2]]);assert.equal(t.view().inner.length,1);
 await ok(move(t,'target',150,100));assert.deepEqual(lines(t,'target'),[[100,6]]);assert.equal(t.view().inner.length,0);
 await ok(move(t,'target',100,60,1));await ok(move(t,'target',60,100));assert.deepEqual(lines(t,'target'),[[100,6]]);
});
test('an inner line moves with one request, also past the outermost line',async()=>{
 const t=await opened();await ok(move(t,'target',150,100,2));const n=t.sent.length;
 await ok(move(t,'target',100,80));assert.deepEqual(t.routes().slice(n),['Order/modify']);assert.deepEqual(lines(t,'target'),[[80,2],[150,4]]);
 await ok(move(t,'target',80,220));assert.deepEqual(lines(t,'target'),[[150,4],[220,2]]);
});
test('no TP: the contracts without a line can get one, and the X takes it away',async()=>{
 const t=await opened();await ok(move(t,'target',150,null));assert.deepEqual(lines(t,'target'),[]);
 await ok(move(t,'target',null,70));assert.deepEqual(lines(t,'target'),[[70,6]]);
 await ok(move(t,'target',70,40,2));
 // X on the inner line: its contracts join the outermost line.
 await ok(move(t,'target',40,null));assert.deepEqual(lines(t,'target'),[[70,6]]);
 await ok(move(t,'target',70,40,2));
 // X on the outermost line: only its own contracts lose their TP.
 await ok(move(t,'target',70,null));assert.deepEqual(lines(t,'target'),[[40,2]]);assert.equal(ticks(t,'target'),FAR_TICKS);
 await ok(move(t,'target',null,30));assert.deepEqual(lines(t,'target'),[[30,4],[40,2]]);
});
test('part of a line past the market closes exactly those contracts',async()=>{
 const t=await opened();await ok(move(t,'target',150,100,2));const n=t.sent.length;
 await ok(move(t,'target',100,-5,1));assert.equal(t.view().position.size,5);assert.deepEqual(lines(t,'target'),[[100,1],[150,4]]);assert.equal(t.routes()[n],'Position/partialCloseContract');
 await ok(move(t,'stop',-100,5,2));assert.equal(t.view().position.size,3);assert.deepEqual(lines(t,'target'),[[100,1],[150,2]]);assert.deepEqual(lines(t,'stop'),[[-100,3]]);
});
test('reducing takes from the farthest line; the last line becomes the native one',async()=>{
 const t=await opened();await ok(move(t,'target',150,100,2));await ok(move(t,'target',150,50,2));
 await ok(t.engine.reduce({quantity:1,seen:t.seen()}));assert.deepEqual(lines(t,'target'),[[50,2],[100,2],[150,1]]);
 await ok(t.engine.reduce({quantity:2,seen:t.seen()}));assert.deepEqual(lines(t,'target'),[[50,2],[100,1]]);assert.equal(t.view().inner.length,1);
 await ok(t.engine.reduce({quantity:1,seen:t.seen()}));assert.deepEqual(lines(t,'target'),[[50,2]]);assert.equal(t.view().inner.length,0);
});
test('adding joins the outermost line; closing removes every split order',async()=>{
 const t=await opened();await ok(move(t,'target',150,100,2));await ok(move(t,'stop',-100,-50,3));
 await ok(t.engine.enter({direction:'long',quantity:4,seen:t.seen()}));assert.deepEqual(lines(t,'target'),[[100,2],[150,8]]);assert.deepEqual(lines(t,'stop'),[[-100,7],[-50,3]]);
 const n=t.sent.length;await ok(t.engine.reduce({quantity:10,seen:t.seen()}));assert.equal(t.orders().length,0);assert.equal(t.routes()[n],'Position/closeContract');
});
test('breakeven gathers all SL lines at one price',async()=>{
 const t=await opened();await ok(move(t,'stop',-100,-50,3));t.setMark(3650);
 await ok(t.engine.setLine({kind:'stop',price:3642.4,all:true}));assert.deepEqual(lines(t,'stop'),[[0,6]]);assert.equal(t.view().inner.length,0);
 t.setMark(3640);assert.equal((await t.engine.setLine({kind:'stop',price:3642.4,all:true})).status,'blocked');assert.equal(t.view().position.size,6);
});
test('after a fill the other side is trimmed, and a second look changes nothing',async()=>{
 const t=await opened();await ok(move(t,'target',150,50,4));await ok(move(t,'stop',-100,-50,3));
 t.fillOrder(t.orders().find(o=>o.limitPrice===at(50)));assert.equal(t.view().position.size,2);
 await ok(t.engine.tidy());assert.deepEqual(lines(t,'stop'),[[-50,2]]);assert.deepEqual(lines(t,'target'),[[150,2]]);assert.equal(t.view().inner.length,0);
 const n=t.sent.length;await ok(t.engine.tidy());assert.equal(t.sent.length,n);
});
test('leftovers when flat or turned around are cancelled; other orders never',async()=>{
 const other={id:9,accountId,contractId,type:1,side:0,size:1,status:1,limitPrice:3600,foreign:true},left={id:8,accountId,contractId,type:4,side:1,size:2,status:1,stopPrice:3600,customTag:'rrp-in-x'},entry={id:7,accountId,contractId,type:1,side:0,size:1,status:1,limitPrice:3601,customTag:'rrp-entry'};
 const t=topstep({others:[other,left,entry]});await ok(t.engine.tidy());assert.deepEqual(t.orders().map(o=>o.id),[9,7]);assert.deepEqual(t.routes(),['Order/cancel']);
 const s=topstep({others:[left]});s.trade(1,2);await ok(s.engine.tidy());assert.ok(!s.orders().some(o=>o.id===8));
 const e=topstep({others:[left]});await ok(e.engine.enter({direction:'long',quantity:1,seen:null}));assert.deepEqual(e.routes().slice(0,2),['Order/cancel','Order/place']);
});
test('tidy decides nothing while TopstepX\'s answers still change',async()=>{
 const t=await opened();await ok(move(t,'target',150,50,4));const n=t.sent.length;let flip=0;const read=t.io.readBook;
 t.io.readBook=async()=>{const b=await read();b.orders[0].size=++flip;return b;};
 assert.equal((await t.engine.tidy()).status,'unclear');assert.equal(t.sent.length,n);
});
test('a change that no longer fits what was on screen sends nothing',async()=>{
 const t=await opened(),row=t.view().target,n=t.sent.length;
 assert.equal((await t.engine.setLine({kind:'target',orderId:row.id,shown:5,quantity:2,price:at(90)})).status,'changed');
 assert.equal((await t.engine.setLine({kind:'target',orderId:row.id,shown:6,quantity:7,price:at(90)})).status,'changed');
 assert.equal((await t.engine.setLine({kind:'target',orderId:999,price:at(90)})).status,'changed');assert.equal(t.sent.length,n);
});
test('a refused or lost split leaves every contract covered and is not repeated',async()=>{
 for(const [answer,status] of [['refuse',/refused to place the split TP/],['lost-before',/could not confirm this change/]]){
  const t=await opened();t.answer['Order/place']=answer;const n=t.sent.length,o=await move(t,'target',150,100,2);
  assert.equal(o.status,'partial');assert.match(o.message,status);assert.deepEqual(lines(t,'target'),[[150,6]]);assert.equal(t.routes().slice(n).filter(x=>x==='Order/place').length,1);
 }
 const l=await opened();l.answer['Order/place']='lost-after';await ok(move(l,'target',150,100,2));assert.deepEqual(lines(l,'target'),[[100,2],[150,4]]);
});
test('a partly filled split order is replaced, not resized',async()=>{
 const t=await opened();await ok(move(t,'target',150,100,3));const o=t.orders().find(x=>x.limitPrice===at(100));
 t.rough(list=>list.map(x=>x.id===o.id?{...x,fillVolume:1}:x));
 await ok(move(t,'target',100,80,1));const own=t.view().inner;assert.ok(!own.some(x=>x.id===o.id));assert.deepEqual(own.map(x=>[x.limitPrice,x.size]).sort(),[[at(80),1],[at(100),1]]);
});
test('slow answers: a split still sends every request once',async()=>{
 const t=await opened(6,{lag:1500}),n=t.sent.length;await ok(move(t,'target',150,220,2));assert.deepEqual(t.routes().slice(n),['Order/modify','Order/place']);assert.deepEqual(lines(t,'target'),[[150,4],[220,2]]);
});
test('random gestures: the lines always match the plan and never cover too much',async()=>{
 let seed=7;const rnd=n=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed%n;};
 for(let round=0;round<60;round++){
  const direction=round%2?'short':'long',s=round%2?-1:1,t=topstep();await ok(t.engine.enter({direction,quantity:2+rnd(9),seen:null,stopTicks:100,targetTicks:100}));
  for(let i=0;i<14&&t.view().position;i++){
   const v=t.view(),kind=rnd(2)?'stop':'target',f=kind==='stop'?'stopPrice':'limitPrice',rows=[...v.inner.filter(o=>o.type===(kind==='stop'?4:1)),v[kind]],row=rows[rnd(rows.length)],held=v.inner.filter(o=>o.type===row.type).reduce((n,o)=>n+o.size,0),size=row===v[kind]?v.position.size-held:row.size,away=Math.abs(row[f]-v.position.averagePrice)/tick,action=rnd(10);
   let o;
   if(action<7)o=await t.engine.setLine({kind,orderId:row.id,quantity:1+rnd(size),shown:size,price:r(3642.4+s*(kind==='stop'?-1:1)*(rnd(12)===0?-1:1)*(1+rnd(8))*20*tick)});
   else if(action===7)o=await t.engine.setLine({kind,orderId:row.id,ticks:null});
   else if(action===8)o=await t.engine.reduce({quantity:1+rnd(3),seen:t.seen()});
   else o=await t.engine.enter({direction,quantity:1,seen:t.seen()});
   assert.ok(o.status==='done'||o.status==='blocked'&&(away>FAR_TICKS/2||action===9),JSON.stringify(o));
   const now=t.view();if(now.position){for(const k of ['stop','target']){const l=lines(t,k);assert.equal(new Set(l.map(x=>x[0])).size,l.length);assert.ok(l.reduce((n,x)=>n+x[1],0)<=now.position.size);assert.ok(now.inner.filter(o=>o.type===(k==='stop'?4:1)).reduce((n,x)=>n+x.size,0)<now.position.size);}}
   else assert.equal(t.orders().length,0);
  }
 }
});
test('chart: orders become lines, gestures become one intent, and the result shows at once',()=>{
 const o=(id,type,price,quantity,more={})=>({id,side:'sell',type,price,quantity,meta:{providerStatus:1,parentOrderId:null,...more}});
 const raw={contractId:'C',positions:[{id:'p',side:'buy',entryPrice:3600,quantity:6}],orders:[o('S','stop',1600,6),o('T','limit',3615,6),o('t1','limit',3605,2),o('entry','limit',3590,1,{parentOrderId:4})]};
 const book=bracketBook(raw,tick),shown=b=>b.orders.filter(x=>x.meta.bracketLine).map(x=>[x.id,x.price,x.quantity]);
 assert.deepEqual(shown(book),[['t1',3605,2],['T',3615,4]]);assert.ok(book.orders.some(x=>x.id==='entry'));
 assert.deepEqual([book.bracketMissing,book.bracketNote],[['stop'],'No SL · Split']);
 assert.deepEqual(bracketGesture(book,'position',{positionId:'p',stopLoss:3590}),{kind:'stop',orderId:'S',shown:6,price:3590});
 for(const x of [{positionId:'p',takeProfit:3620},{positionId:'x',stopLoss:3590},{positionId:'p',stopLoss:null}])assert.equal(bracketGesture(book,'position',x),null);
 const split=bracketGesture(book,'split',{orderId:'T',quantity:4,moveQuantity:1,newPrice:3610});assert.deepEqual(split,{kind:'target',orderId:'T',shown:4,quantity:1,price:3610});
 assert.equal(bracketGesture(book,'split',{orderId:'T',quantity:4,moveQuantity:5,newPrice:3610}),null);assert.equal(bracketGesture(book,'modify',{orderId:'T',newPrice:3615.01}),null);assert.equal(bracketGesture(book,'cancel',{orderId:'entry'}),null);
 const wait=bracketPending(book,split,3602),now=pendingBracketBook(book,wait);
 assert.deepEqual(shown(now).map(x=>x.slice(1)).sort(),[[3605,2],[3610,1],[3615,3]]);assert.ok(shown(now).every(([id])=>id.startsWith('rr-bracket-pending:')));
 const done=bracketBook({...raw,orders:[...raw.orders,o('t2','limit',3610,1)]},tick);assert.ok(bracketPendingOver(done,wait));assert.equal(pendingBracketBook(done,wait),done);
 assert.ok(bracketPendingOver(bracketBook({...raw,positions:[{...raw.positions[0],quantity:5}]},tick),wait));
 // merge, exit past the market, and an SL dragged out
 assert.deepEqual(shown(pendingBracketBook(book,bracketPending(book,{kind:'target',orderId:'T',shown:4,price:3605},3602))).map(x=>x.slice(1)),[[3605,6]]);
 assert.deepEqual(shown(pendingBracketBook(book,bracketPending(book,{kind:'target',orderId:'t1',shown:2,quantity:1,price:3601},3602))).map(x=>x.slice(1)).sort(),[[3605,1],[3615,4]]);
 assert.equal(pendingBracketBook(book,bracketPending(book,{kind:'stop',orderId:'S',shown:6,price:3590},3602)).bracketNote,'Split');
 assert.equal(bracketBook({...raw,orders:[raw.orders[0],o('s1','stop',3595,2)]},tick).bracketNote,'SL 2 of 6 · Split');
 const flat={positions:[],orders:raw.orders};assert.equal(bracketBook(flat,tick),flat);
});
test('adding a line on the wrong side of the market is refused, not a close',async()=>{
 const t=topstep();t.trade(0,1);await t.engine.setLine({kind:'stop',ticks:null});const sent=t.sent.length;
 const wrong=await t.engine.setLine({kind:'stop',price:3700});assert.equal(wrong.status,'blocked');assert.equal(wrong.code,'wrong-side');assert.match(wrong.message,/You are long, so SL goes below/);
 for(const [side,kind,price,word] of [[1,'stop',3600,'above'],[1,'target',3700,'below'],[0,'target',3600,'above']]){const s=topstep();s.trade(side,1);await s.engine.setLine({kind,ticks:null});const o=await s.engine.setLine({kind,price});assert.equal(o.code,'wrong-side');assert.ok(o.message.includes((kind==='stop'?'SL':'TP')+' goes '+word),o.message);assert.ok(s.seen());}
 assert.equal(t.sent.length,sent);assert.ok(t.seen());
 assert.equal((await t.engine.setLine({kind:'stop',price:3595})).status,'done');
 assert.equal((await t.engine.setLine({kind:'stop',price:3700})).status,'done');assert.equal(t.seen(),null);
});
test('a recording says what a drag asked for and why it was refused',()=>{
 const {createTradingRecorder}=require('./tradingDiagnostics');const r=createTradingRecorder();
 r.record('bracket-gesture',{bracketLine:'stop',bracketCode:'add',side:'Short',size:6,quantity:6,averagePrice:3664.2,marketPrice:3664.5,stopPrice:3660,accountId:7});r.record('bracket-result',{bracketStatus:'blocked',bracketCode:'wrong-side',message:'x'});
 const [a,b]=r.report().events.map(({seq,ms,...e})=>e);
 assert.deepEqual(a,{event:'bracket-gesture',bracketLine:'stop',bracketCode:'add',side:'Short',size:6,quantity:6,averagePrice:3664.2,marketPrice:3664.5,stopPrice:3660});assert.deepEqual(b,{event:'bracket-result',bracketStatus:'blocked',bracketCode:'wrong-side'});
});
test('a close by drag shows its whole result until TopstepX has all of it',()=>{
 // From the owner's recording: short 5, SL 2 + 1 + 2, TP 3 + 2; the SL of 2 nearest is dragged past the market.
 const o=(id,type,price,quantity)=>({id,side:'buy',type,price,quantity,meta:{providerStatus:1,parentOrderId:null}});
 const at=(quantity,orders)=>bracketBook({contractId:'C',positions:[{id:'p',side:'sell',entryPrice:3662.3,quantity}],orders},tick);
 const shown=b=>b.orders.map(x=>[x.type,x.price,x.quantity]).sort((a,b)=>String(a).localeCompare(String(b)));
 const s1=o('s1','stop',3674.5,1),s2=o('s2','stop',3669.5,2),t3=o('t3','limit',3652.5,3);
 const book=at(5,[o('S','stop',3678.6,5),o('T','limit',3645.5,5),s1,s2,t3]);
 const wait=bracketPending(book,bracketGesture(book,'modify',{orderId:'s2',newPrice:3660}),3661.4),want=[['limit',3652.5,3],['stop',3674.5,1],['stop',3678.6,2]];
 const steps=[book,at(3,[o('S','stop',3678.6,3),o('T','limit',3645.5,3),s1,s2,t3]),at(3,[o('S','stop',3678.6,3),o('T','limit',3645.5,3),s1])];
 for(const step of steps){assert.equal(bracketPendingOver(step,wait),false);assert.deepEqual(shown(pendingBracketBook(step,wait)),want);}
 const done=at(3,[o('S','stop',3678.6,3),o('T','limit',3652.5,3),s1]);assert.ok(bracketPendingOver(done,wait));assert.deepEqual(shown(done),want);
 // The outer SL of 2 across the SL of 1 and the market: the 1 stays.
 const outer=bracketPending(done,bracketGesture(done,'modify',{orderId:'S',newPrice:3660}),3661);assert.equal(outer.target,1);
 assert.deepEqual(shown(pendingBracketBook(done,outer)),[['limit',3652.5,1],['stop',3674.5,1]]);
 const all=bracketPending(done,{kind:'target',orderId:'T',shown:3,price:3663},3661);assert.equal(all.target,0);assert.deepEqual(shown(pendingBracketBook(done,all)),[]);
 assert.ok(bracketPendingOver(at(4,[]),wait));
});
test('the outer SL of 2 past an SL of 1 and the market closes 2 and keeps the 1',async()=>{
 const t=topstep();await ok(t.engine.enter({direction:'long',quantity:3,seen:null,stopTicks:100,targetTicks:150}));await ok(move(t,'stop',-100,-60,1));
 await ok(move(t,'stop',-100,5));assert.equal(t.view().position.size,1);assert.deepEqual(lines(t,'stop'),[[-60,1]]);assert.equal(t.view().inner.length,0);
});
// Symbol, tick size and a realistic price, from a large tick count to a small one.
const MARKETS=[['EP',.25,6900],['ENQ',.25,25500],['MYM',1,48000],['M2K',.1,2500],['CLE',.01,58.4],['NGE',.001,3.9],['EU6',.00005,1.1765],['JY6',.0000005,.0064],['TYA',.015625,112.5],['ZCE',.25,446.25],['ZLE',.01,49.2],['HE',.025,84.5],['MBT',5,88000],['GMET',.5,2950],['SIL',.005,68.1]];
test('every kind of market: entry, no SL or TP, set, split, merge, reduce and close',async()=>{
 for(const [root,tick,price] of MARKETS)for(const direction of ['long','short']){
  const contractId='CON.F.US.'+root+'.H27',t=topstep({tick,price,contractId,risk:40}),name=root+' '+direction;
  const view=()=>bracketView({orders:t.orders(),positions:[{id:5,contractId,type:direction==='long'?1:2,size:t.size(),averagePrice:price}]},contractId);
  await ok(t.engine.enter({direction,quantity:4,seen:null}));
  const far=farTicks(price,tick);assert.ok(far<=FAR_TICKS,name);
  for(const v of [view().stop.stopPrice,view().target.limitPrice]){assert.ok(v>0,name);assert.ok(hiddenDistance(v,price,tick),name);}
  const s=direction==='long'?1:-1,at=n=>Number((Math.round((price+n*s*tick)/tick)*tick).toPrecision(14));
  await ok(t.engine.setLine({kind:'stop',price:at(-30)}));assert.equal(view().stop.stopPrice,at(-30),name);assert.ok(!hiddenDistance(at(-30),price,tick));
  await ok(t.engine.setLine({kind:'target',price:at(50)}));
  await ok(t.engine.setLine({kind:'stop',orderId:view().stop.id,quantity:1,shown:4,price:at(-15)}));
  const inner=view().inner;assert.deepEqual(inner.map(o=>[o.stopPrice,o.size]),[[at(-15),1]],name);
  await ok(t.engine.setLine({kind:'stop',orderId:inner[0].id,price:at(-30)}));assert.equal(view().inner.length,0,name);
  await ok(t.engine.reduce({quantity:1,seen:{side:direction,size:4}}));assert.equal(t.size(),3,name);
  await ok(t.engine.setLine({kind:'stop',price:at(5)}));assert.equal(t.orders().length,0,name);
 }
});
test('an SL or TP so far away that it would count as none is refused, not hidden',async()=>{
 const t=topstep({tick:.25,price:446.25,contractId:'CON.F.US.ZCE.H27'});
 const o=await t.engine.enter({direction:'long',quantity:1,seen:null,stopTicks:600});
 assert.equal(o.status,'blocked');assert.match(o.message,/too far for this market: at most \d+ ticks/);assert.equal(t.sent.length,0);
 await ok(t.engine.enter({direction:'long',quantity:1,seen:null,stopTicks:100}));const n=t.sent.length;
 assert.match((await t.engine.setLine({kind:'stop',price:200})).message,/too far from the entry/);assert.equal(t.sent.length,n);
});
test('markets not on screen are looked at when split lines may be left or cover too much',()=>{
 const markets=[['A',.25],['B',.01],['C',.1]].map(([key,tickSize])=>({key,contract:{tickSize}}));
 const o=(id,type,price,quantity,meta={})=>({id,side:'sell',type,price,quantity,meta:{providerStatus:1,parentOrderId:null,...meta}});
 const flat=(contractId,orders=[])=>({contractId,positions:[],orders}),open=(contractId,quantity,orders)=>({contractId,positions:[{id:'p',side:'buy',entryPrice:100,quantity}],orders});
 const look=books=>otherMarketsToTidy(books,markets,'A').map(m=>[m.contractId,m.tickSize]);
 assert.deepEqual(look({a:flat('A',[o('x','limit',101,1)]),b:flat('B',[o('y','stop',99,1)]),c:flat('C'),d:flat('unknown',[o('z','stop',99,1)])}),[['B',.01]]);
 const natives=n=>[o('S','stop',98,n),o('T','limit',103,n)];
 assert.deepEqual(look({b:open('B',3,[...natives(3),o('s','stop',99,1)])}),[]);
 assert.deepEqual(look({b:open('B',2,[...natives(2),o('s','stop',99,1),o('t','stop',99.5,1)])}),[['B',.01]]);
});
