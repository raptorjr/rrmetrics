// Dynamic OCO step 1 against an offline fake of TopstepX Position Brackets.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createBracketTrading,bracketView,hiddenDistance,bracketDraftKind,ticksFromField,validBracketEntryPreference,hideFarBracketLines,pendingBracketLine,bracketButtonMove,FAR_TICKS}=require('./practiceBracketTrading');
const accountId=77,contractId='CON.F.US.MGC.G27',tick=.1;
const r=v=>Number((Math.round(v/tick)*tick).toPrecision(14));
function topstep({risk=500,bracket=true,target=true,lag=0,answer={},fill=true,readFails=0,others=[]}={}){
 let next=100,mark=3642.4,position=null,orders=[...others],at=0,history=[];const sent=[];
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
   if(route==='Order/place'){if(fill)trade(b.side,b.size);}
   else if(route==='Order/modify'){const o=orders.find(x=>x.id===b.orderId);assert.ok(o);assert.equal(b.size,undefined);
    if(b.stopPrice!=null){assert.ok(o.side===1?b.stopPrice<mark:b.stopPrice>mark,'stop on the wrong side');o.stopPrice=b.stopPrice;}
    if(b.limitPrice!=null){assert.ok(o.side===1?b.limitPrice>mark:b.limitPrice<mark,'target on the wrong side');o.limitPrice=b.limitPrice;}}
   else if(route==='Position/partialCloseContract')trade(position.type===1?1:0,b.size);
   else if(route==='Position/closeContract'){if(position)trade(position.type===1?1:0,position.size);}
   else throw Error('unexpected '+route);
   if(lag)history=[{until:at+lag,book:before}];
   if(a==='lost-after')throw Error('timeout');
   return {success:true,errorCode:0,orderId:route==='Order/place'?next++:undefined};
  }};
 const engine=createBracketTrading({io,contractId,tickSize:tick,mark:()=>mark,delay:async ms=>{at+=ms;},clock:()=>at});
 return {engine,sent,io,view:()=>bracketView(snap(),contractId),setMark:m=>{mark=m;},routes:()=>sent.map(s=>s[0]),seen:()=>{const p=bracketView(snap(),contractId).position;return p&&{side:p.side,size:p.size};},trade};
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
test('the chart hides only full-size native lines that are far away',()=>{
 const line=(id,price,more={})=>({id,side:'sell',type:'stop',price,quantity:2,meta:{parentOrderId:null},...more});
 const book={positions:[{side:'buy',entryPrice:3600,quantity:2}],orders:[line('far',1600),line('near',3590),line('part',1600,{quantity:1}),line('entry',1600,{side:'buy'}),line('child',1600,{meta:{parentOrderId:7}})]};
 assert.deepEqual(hideFarBracketLines(book,tick).orders.map(o=>o.id),['near','part','entry','child']);
 assert.equal(hideFarBracketLines(book,tick).noStop,true);
 assert.equal(hideFarBracketLines({...book,orders:[line('tp',5600,{type:'limit'}),line('near',3590)]},tick).noStop,false);
 const flat={positions:[],orders:book.orders};assert.equal(hideFarBracketLines(flat,tick),flat);assert.equal(hideFarBracketLines(book,null),book);
});
test('selling more than is held closes the position and never opens the other side',async()=>{
 const t=topstep();t.trade(0,2);const o=await t.engine.reduce({quantity:5,seen:t.seen()});
 assert.equal(o.status,'done');assert.equal(t.seen(),null);assert.deepEqual(t.routes(),['Position/closeContract']);
});
test('SL and TP dragged out of the position line bring back the hidden native order',async()=>{
 const line=(id,type,price)=>({id,side:'sell',type,price,quantity:1,meta:{parentOrderId:null}});
 const raw={contractId:'C',positions:[{id:'p',side:'buy',entryPrice:3600,quantity:1}],orders:[line('sl','stop',1600),line('tp','limit',3610)]},book=hideFarBracketLines(raw,tick);
 assert.deepEqual(bracketButtonMove(book,{positionId:'p',stopLoss:3590}),{kind:'stop',order:raw.orders[0],price:3590});
 for(const payload of [{positionId:'p',takeProfit:3620},{positionId:'x',stopLoss:3590},{positionId:'p',stopLoss:null},{positionId:'p',stopLoss:3590,takeProfit:3620}])assert.equal(bracketButtonMove(book,payload),null);
 assert.equal(bracketButtonMove(hideFarBracketLines({...raw,orders:[raw.orders[1]]},tick),{positionId:'p',stopLoss:3590}),null);
 const shown=pendingBracketLine(book,{contractId:'C',orderId:'sl',price:3590});
 assert.deepEqual(shown.orders.map(o=>[o.id,o.price]),[['tp',3610],['sl',3590]]);assert.equal(shown.noStop,false);assert.equal(shown.hiddenLines.length,0);
 assert.equal(pendingBracketLine(book,{contractId:'other',orderId:'sl',price:3590}),book);
 // Adding a line on the wrong side of the market is refused, not a close.
 const t=topstep();t.trade(0,1);await t.engine.setLine({kind:'stop',ticks:null});const sent=t.sent.length;
 const wrong=await t.engine.setLine({kind:'stop',price:3700});assert.equal(wrong.status,'blocked');assert.equal(t.sent.length,sent);assert.ok(t.seen());
 assert.equal((await t.engine.setLine({kind:'stop',price:3595})).status,'done');
 assert.equal((await t.engine.setLine({kind:'stop',price:3700})).status,'done');assert.equal(t.seen(),null);
});
