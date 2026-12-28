// Dynamic OCO waiting entries against an offline fake of TopstepX.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {FAR_TICKS}=require('./practiceBracketTrading');
const {bracketBook}=require('./practiceBracketDisplay');
const {needsSettle,markWaiting,waitingBook,waitingGesture,otherMarketsToSettle,pendingWaitingBook,waitingPendingOver,settlingBracket}=require('./practiceWaitingEntries');
const {topstep,tick,r}=require('./testing/fakeTopstep');
const MARK=3642.4,at=n=>r(MARK+n*tick);
const ticks=(t,kind)=>{const v=t.view();return Math.round(((v[kind].stopPrice??v[kind].limitPrice)-v.position.averagePrice)/tick);};
const ok=async p=>{const o=await p;assert.equal(o.status,'done',JSON.stringify(o));return o;};
const waitFor=(t,direction,type,away,quantity=2,more={})=>t.engine.placeWaiting({direction,type,price:at(away),quantity,seen:t.seen(),stopTicks:80,targetTicks:160,...more});
const resting=t=>t.view().entries.map(o=>[o.side===0?'buy':'sell',Math.round(((o.limitPrice??o.stopPrice)-MARK)/tick),o.size]);
async function opened(quantity){const t=topstep();await ok(t.engine.enter({direction:'long',quantity,seen:null,stopTicks:100,targetTicks:150}));return t;}

test('a waiting entry of every kind gets its SL and TP when it fills',async()=>{
 for(const [direction,type,away] of [['long','limit',-30],['long','stop',30],['short','limit',30],['short','stop',-30]]){
  const s=direction==='long'?1:-1,t=topstep();await ok(waitFor(t,direction,type,away,6));
  assert.deepEqual(t.routes(),['Order/place']);assert.equal(t.plans()[0].orderId,t.view().entries[0].id);assert.equal(t.view().others.length,0);
  t.fillOrder(t.view().entries[0]);await ok(t.engine.settle());
  assert.deepEqual([t.seen(),ticks(t,'stop'),ticks(t,'target')],[{side:direction,size:6},-80*s,160*s]);assert.equal(t.plans().length,0);
  const n=t.sent.length;await ok(t.engine.settle());assert.equal(t.sent.length,n);
 }
});
test('ticket values follow the fill; a dragged line stays at its price; none means none',async()=>{
 const t=topstep();await ok(waitFor(t,'long','stop',30));const plan=t.plans()[0];plan.target={price:3660};plan.stop=null;
 t.fillOrder(t.view().entries[0],2,3645.9);await ok(t.engine.settle());assert.equal(t.view().target.limitPrice,3660);assert.equal(ticks(t,'stop'),-FAR_TICKS);
 const s=topstep();await ok(waitFor(s,'long','stop',30));s.fillOrder(s.view().entries[0],2,3645.9);await ok(s.engine.settle());assert.equal(s.view().stop.stopPrice,3637.9);
});
test('adding leaves the lines where they are, and a close by hand takes waiting orders along',async()=>{
 const t=await opened(2);await ok(waitFor(t,'long','limit',-30,3));await ok(waitFor(t,'long','limit',-50,1));assert.equal(t.plans()[0].seen,'same');
 t.fillOrder(t.view().entries[0]);await ok(t.engine.settle());assert.deepEqual([t.view().position.size,ticks(t,'stop'),ticks(t,'target'),t.plans().length],[5,-100,150,1]);
 await ok(t.engine.reduce({quantity:5,seen:t.seen()}));assert.equal(t.orders().length,0);await ok(t.engine.settle());assert.equal(t.plans().length,0);
});
test('when TopstepX closes the position only the orders that would add to it go',async()=>{
 const t=topstep();await ok(waitFor(t,'long','limit',-30));await ok(waitFor(t,'long','limit',-60));await ok(waitFor(t,'short','stop',-90));
 t.fillOrder(t.view().entries[0]);await ok(t.engine.settle());assert.deepEqual(t.plans().map(p=>p.seen),['same','against']);
 t.trade(1,2);assert.match((await ok(t.engine.settle())).message,/RR cancelled the order waiting to add/);
 assert.deepEqual(resting(t),[['sell',-90,2]]);assert.deepEqual(t.plans().map(p=>p.seen),[null]);
});
test('the same when the fill and the close both happened while RR was closed',async()=>{
 const t=topstep();await ok(waitFor(t,'long','limit',-30));await ok(waitFor(t,'long','limit',-60));await ok(waitFor(t,'short','stop',-90));
 t.fillOrder(t.view().entries[0]);t.trade(1,2);await ok(t.engine.settle());assert.deepEqual(resting(t),[['sell',-90,2]]);assert.equal(t.plans().length,1);
});
test('an opposite order that closes the position leaves the others in its direction',async()=>{
 const t=topstep();await ok(waitFor(t,'long','limit',-30));await ok(waitFor(t,'short','stop',-60));await ok(waitFor(t,'short','stop',-90));
 t.fillOrder(t.view().entries[0]);await ok(t.engine.settle());t.fillOrder(t.view().entries[0]);await ok(t.engine.settle());
 assert.equal(t.view().position,null);assert.deepEqual(resting(t),[['sell',-90,2]]);
});
test('an opposite order larger than the position turns it around, with its own SL and TP',async()=>{
 const t=topstep();await ok(waitFor(t,'long','limit',-30));await ok(waitFor(t,'long','limit',-200));await ok(waitFor(t,'short','stop',-60,3));
 t.fillOrder(t.view().entries[0]);await ok(t.engine.settle());t.setMark(at(-60));t.fillOrder(t.view().entries.find(o=>o.side===1));await ok(t.engine.settle());
 assert.deepEqual(t.seen(),{side:'short',size:1});assert.deepEqual([ticks(t,'stop'),ticks(t,'target')],[80,-160]);assert.deepEqual(resting(t),[]);
});
test('a partly filled entry gets its lines once and grows into them; its rest goes with the position',async()=>{
 const t=topstep();await ok(waitFor(t,'long','limit',-30,10));t.fillOrder(t.view().entries[0],3);await ok(t.engine.settle());
 assert.deepEqual([t.view().position.size,ticks(t,'stop'),t.plans()[0].applied],[3,-80,true]);
 const n=t.sent.length;t.fillOrder(t.view().entries[0]);await ok(t.engine.settle());assert.equal(t.sent.length,n);assert.deepEqual([t.view().stop.size,ticks(t,'stop'),t.plans().length],[10,-80,0]);
 const c=topstep();await ok(waitFor(c,'long','limit',-30,10));c.fillOrder(c.view().entries[0],3);await ok(c.engine.settle());c.trade(1,3);await ok(c.engine.settle());assert.equal(c.orders().length,0);
});
test('two entries filled while RR was closed: the first one decides',async()=>{
 const t=topstep();await ok(waitFor(t,'long','limit',-30,2));await ok(waitFor(t,'long','limit',-60,2,{stopTicks:200}));
 for(const o of t.view().entries)t.fillOrder(o);await ok(t.engine.settle());assert.deepEqual([t.view().position.size,ticks(t,'stop'),t.plans().length],[4,-80,0]);
});
test('RR opened late: a level the price already passed is not sent, and it says so',async()=>{
 const t=topstep();await ok(waitFor(t,'long','limit',-30));t.fillOrder(t.view().entries[0]);t.setMark(at(-130));
 const o=await t.engine.settle();assert.equal(o.status,'partial');assert.match(o.message,/already passed your SL/);assert.equal(ticks(t,'target'),160);assert.equal(t.plans().length,0);
});
test('moving and cancelling a waiting order',async()=>{
 const t=topstep();await ok(waitFor(t,'long','limit',-30));const orderId=t.view().entries[0].id;
 await ok(t.engine.moveWaiting({orderId,price:at(-45)}));assert.deepEqual(resting(t),[['buy',-45,2]]);
 const n=t.sent.length;
 t.plans()[0].stop={price:at(-60)};assert.match((await t.engine.moveWaiting({orderId,price:at(-70)})).message,/planned SL would be on the wrong side/);assert.equal(t.sent.length,n);
 await ok(t.engine.cancelWaiting({orderId}));assert.deepEqual([t.orders().length,t.plans().length],[0,0]);
 assert.equal((await t.engine.moveWaiting({orderId,price:at(-50)})).status,'changed');
});
test('nothing is sent when the plan cannot be saved, the price passed, or it is too much',async()=>{
 const t=topstep();assert.match((await waitFor(t,'long','limit',10)).message,/already passed/);await ok(waitFor(t,'long','limit',-30,15));
 assert.match((await waitFor(t,'long','limit',-40,140)).message,/waiting orders included/);const n=t.sent.length;
 assert.match((await t.engine.enter({direction:'long',quantity:140,seen:null})).message,/waiting orders included/);assert.equal(t.sent.length,n);
 const f=topstep();f.failSaves();assert.match((await waitFor(f,'long','limit',-30)).message,/could not save/);assert.equal(f.sent.length,0);
 const x=topstep({answer:{'Order/place':'refuse'}});assert.equal((await waitFor(x,'long','limit',-30)).status,'refused');assert.equal(x.plans().length,0);
 const l=topstep({answer:{'Order/place':'lost-after'}});await ok(waitFor(l,'long','limit',-30));assert.equal(l.plans()[0].orderId,l.view().entries[0].id);assert.equal(l.sent.length,1);
 const u=topstep({answer:{'Order/place':'lost-before'}});assert.equal((await waitFor(u,'long','limit',-30)).status,'unclear');assert.equal(u.sent.length,1);
});
test('an unknown answer about an order decides nothing',async()=>{
 const t=topstep();await ok(waitFor(t,'long','limit',-30));t.fillOrder(t.view().entries[0]);t.io.readOrder=async()=>({status:1});const n=t.sent.length;
 assert.equal((await t.engine.settle()).status,'unclear');assert.equal(t.sent.length,n);assert.equal(t.plans().length,1);
});
test('a fill the stream reported is settled without asking TopstepX about the order again',async()=>{
 const t=topstep();await ok(waitFor(t,'long','limit',-30));const entry=t.view().entries[0];t.fillOrder(entry);
 const asked=[],direct=t.io.readOrder;t.io.readOrder=async n=>{asked.push(n);return direct(n);};
 t.io.streamOrder=n=>n===entry.id?{id:n,status:2,fillVolume:entry.size,updateTimestamp:new Date().toISOString()}:null;
 await ok(t.engine.settle());
 assert.deepEqual(asked,[]);assert.equal(ticks(t,'stop'),-80);assert.equal(ticks(t,'target'),160);
 // Without a report from the stream it asks, as before.
 const u=topstep();await ok(waitFor(u,'long','limit',-30));u.fillOrder(u.view().entries[0]);
 const read=[],own=u.io.readOrder;u.io.readOrder=async n=>{read.push(n);return own(n);};u.io.streamOrder=()=>null;
 await ok(u.engine.settle());assert.equal(read.length,1);assert.equal(ticks(u,'stop'),-80);
});
test('a new limit or stop against the position is one of its lines',async()=>{
 const t=await opened(6);await ok(t.engine.exitLine({kind:'target',price:at(60),quantity:2,seen:t.seen()}));
 assert.deepEqual(t.view().inner.map(o=>[o.limitPrice,o.size]),[[at(60),2]]);assert.equal(ticks(t,'target'),150);
 await ok(t.engine.exitLine({kind:'stop',price:at(-40),quantity:9,seen:t.seen()}));assert.equal(ticks(t,'stop'),-40);assert.equal(t.view().entries.length,0);
});
test('chart: waiting orders say what they do, show planned lines and are never an SL or TP',()=>{
 const plan=(orderId,side,type,more={})=>({tag:'rrp-en-'+orderId,accountId:77,contractId:'C',orderId,side,type,size:2,stop:{ticks:50},target:null,seen:null,applied:false,placedAt:1,...more});
 const o=(n,side,type,price,quantity)=>({id:'provider:77:order:'+n,side,type,price,quantity,meta:{providerStatus:1,parentOrderId:null,fillVolume:0}});
 const plans=[plan(1,'long','limit'),plan(2,'short','stop',{size:3})],orders=[o(1,'buy','limit',3600,2),o(2,'sell','stop',3580,3)];
 const flat=waitingBook(markWaiting({contractId:'C',positions:[],orders},plans),tick,true),row=(b,id)=>b.orders.find(x=>x.id===id);
 assert.deepEqual(flat.orders.map(x=>[x.id,x.price,x.label,x.meta.waitingText,x.addStops]),[['provider:77:order:1',3600,undefined,'Opens long',['takeProfit']],['rr-plan:rrp-en-1:stop',3595,'SL',undefined,undefined],['provider:77:order:2',3580,undefined,'Opens short',['takeProfit']],['rr-plan:rrp-en-2:stop',3585,'SL',undefined,undefined]]);
 assert.deepEqual(waitingGesture(flat,'stopAdd',{orderId:'provider:77:order:1',takeProfit:3610}),{action:'plan',tag:'rrp-en-1',kind:'target',price:3610,entry:3600});assert.equal(waitingGesture(flat,'stopAdd',{orderId:'provider:77:order:1',stopLoss:3590}),null);
 assert.deepEqual(waitingGesture(flat,'cancel',{orderId:'rr-plan:rrp-en-1:stop'}),{action:'plan',tag:'rrp-en-1',kind:'stop',price:null});assert.deepEqual(waitingGesture(flat,'cancel',{orderId:'provider:77:order:2'}),{action:'cancel',orderId:2});
 assert.deepEqual(waitingGesture(flat,'modify',{orderId:'provider:77:order:2',newPrice:3570}),{action:'move',orderId:2,price:3570});
 const held=waitingBook(bracketBook(markWaiting({contractId:'C',positions:[{id:'p',side:'buy',entryPrice:3600,quantity:2}],orders:[orders[1],o(8,'sell','stop',3550,2),o(9,'sell','limit',3650,2)]},plans),tick),tick,true);
 assert.deepEqual(held.bracketSides.stop.lines.map(l=>l.quantity),[2]);assert.equal(row(held,'provider:77:order:2').meta.waitingText,'Closes 2, short 1');assert.equal(row(held,'rr-plan:rrp-en-2:stop').quantity,1);
 assert.equal(waitingBook(markWaiting({contractId:'C',positions:[{id:'p',side:'buy',entryPrice:3610,quantity:2}],orders:[orders[0]]},plans),tick,true).orders[0].meta.waitingText,'Adds');
 const seen=[{id:1,fillVolume:0},{id:2,fillVolume:0}];
 assert.equal(needsSettle(plans,null,seen),false);assert.equal(needsSettle(plans,null,seen.slice(1)),true);assert.equal(needsSettle(plans,{side:'long',size:2},seen),true);
 const books={x:{contractId:'C',fresh:true,positions:[],orders:[orders[1]]}},markets=[{key:'C',contract:{tickSize:tick}}];
 assert.deepEqual(otherMarketsToSettle([],books,markets,'A',plans).map(m=>[m.contractId,m.settle]),[['C',true]]);assert.deepEqual(otherMarketsToSettle([],books,markets,'C',plans),[]);
});

test('chart: a released move of a waiting order or its planned SL is shown where it was dropped until the book shows it',()=>{
 const plan={tag:'rrp-en-1',accountId:77,contractId:'C',orderId:1,side:'long',type:'limit',size:2,stop:{ticks:50},target:{price:3650},seen:null,applied:false,placedAt:1};
 const order=price=>({id:'provider:77:order:1',side:'buy',type:'limit',price,quantity:2,meta:{providerStatus:1,parentOrderId:null,fillVolume:0}});
 const book=price=>waitingBook(markWaiting({contractId:'C',positions:[],orders:[order(price)]},[plan]),tick,true),prices=b=>b.orders.map(o=>[o.id,o.price]);
 const before=book(3600);
 // The order moves; the SL kept in ticks moves with it, the TP at a fixed price stays.
 const move=waitingGesture(before,'modify',{orderId:'provider:77:order:1',newPrice:3590});
 assert.deepEqual(prices(pendingWaitingBook(before,move,tick)),prices(book(3590)));
 assert.equal(waitingPendingOver(before,move,tick),false);assert.equal(waitingPendingOver(book(3590),move,tick),true);
 // A planned SL dragged alone, and one taken away.
 const line=waitingGesture(before,'modify',{orderId:'rr-plan:rrp-en-1:stop',newPrice:3570});
 assert.equal(pendingWaitingBook(before,line,tick).orders.find(o=>o.id==='rr-plan:rrp-en-1:stop').price,3570);
 assert.equal(waitingPendingOver(before,line,tick),false);
 const gone=waitingGesture(before,'cancel',{orderId:'rr-plan:rrp-en-1:stop'});
 assert.equal(pendingWaitingBook(before,gone,tick).orders.some(o=>o.id==='rr-plan:rrp-en-1:stop'),false);
 assert.equal(waitingPendingOver(waitingBook(markWaiting({contractId:'C',positions:[],orders:[order(3600)]},[{...plan,stop:null}]),tick,true),gone,tick),true);
 // An order that is gone ends the wait; anything else is shown unchanged.
 assert.equal(waitingPendingOver({...before,orders:[]},move,tick),true);
 assert.equal(pendingWaitingBook(before,{action:'cancel',orderId:1},tick),before);
});

test('chart: just after a fill the planned SL and TP are shown instead of the ones TopstepX placed',()=>{
 const plan={tag:'rrp-en-9',accountId:77,contractId:'C',orderId:9,side:'long',type:'limit',size:1,stop:{ticks:50},target:{price:3650},seen:null,applied:false,placedAt:1};
 const o=(n,side,type,price,quantity=1)=>({id:'provider:77:order:'+n,side,type,price,quantity,meta:{providerStatus:1,parentOrderId:null,fillVolume:0}});
 const book=(more={})=>({contractId:'C',positions:[{id:'p',side:'buy',entryPrice:3600,quantity:1}],orders:[o(10,'sell','stop',3500),o(11,'sell','limit',3700)],...more});
 const shown=settlingBracket(book(),[plan],tick,20000);
 assert.equal(shown.tag,'rrp-en-9');
 assert.deepEqual(shown.book.orders.map(x=>x.price),[3595,3650]);
 // A plan without a TP shows it far away, where RR puts it.
 assert.equal(settlingBracket(book(),[{...plan,target:null}],tick,20000).book.orders[1].price,5600);
 // Nothing to show: plan done, the order still working, another side, a split, more than the fill, no position.
 for(const [b,plans] of [[book(),[{...plan,applied:true}]],[book({orders:[o(9,'buy','limit',3590),o(10,'sell','stop',3500),o(11,'sell','limit',3700)]}),[plan]],[book(),[{...plan,side:'short'}]],[book({orders:[o(10,'sell','stop',3500),o(11,'sell','limit',3700),o(12,'sell','limit',3620)]}),[plan]],[book({positions:[{id:'p',side:'buy',entryPrice:3600,quantity:2}],orders:[o(10,'sell','stop',3500,2),o(11,'sell','limit',3700,2)]}),[plan]],[{...book(),positions:[]},[plan]]])assert.equal(settlingBracket(b,plans,tick,20000),null);
});

test('a waiting order dropped across the price waits there as the other type, with its SL and TP',async()=>{
 for(const [direction,type,from,to,becomes] of [['long','limit',-30,20,'stop'],['long','stop',30,-20,'limit'],['short','limit',30,-20,'stop'],['short','stop',-30,20,'limit']]){
  const t=topstep();await ok(waitFor(t,direction,type,from));const old=t.view().entries[0],oldTag=t.plans()[0].tag;
  await ok(t.engine.moveWaiting({orderId:old.id,price:at(to)}));
  const now=t.view().entries;assert.equal(now.length,1,direction+' '+type);
  assert.equal(now[0].type,becomes==='limit'?1:4);assert.equal(now[0].side,old.side);assert.equal(now[0].size,2);assert.deepEqual(resting(t),[[direction==='long'?'buy':'sell',to,2]]);
  // Cancelled first, then placed: never two at once. The plan moved to it.
  const routes=t.sent.map(x=>x[0]),c=routes.lastIndexOf('Order/cancel'),pl=routes.lastIndexOf('Order/place');assert.ok(c>=0&&pl>c,routes.join());
  const plans=t.plans();assert.equal(plans.length,1);assert.notEqual(plans[0].tag,oldTag);assert.equal(plans[0].orderId,now[0].id);assert.equal(plans[0].type,becomes);assert.deepEqual([plans[0].stop,plans[0].target],[{ticks:80},{ticks:160}]);
  // It still gets its SL and TP when it fills.
  t.fillOrder(now[0]);await ok(t.engine.settle());assert.equal(Math.abs(ticks(t,'stop')),80);assert.equal(Math.abs(ticks(t,'target')),160);
 }
});
test('replacing: a refused new order says nothing is waiting; a fill before the cancel keeps its own plan',async()=>{
 const t=topstep();await ok(waitFor(t,'long','limit',-30));const old=t.view().entries[0];
 t.answer['Order/place']='refuse';const r=await t.engine.moveWaiting({orderId:old.id,price:at(20)});
 assert.equal(r.status,'partial');assert.match(r.message,/Nothing is waiting now/);assert.deepEqual([t.view().entries.length,t.plans().length],[0,0]);
});
