const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createOrderTaps,droppedTapText,MAX_WAITING}=require('./orderTaps');
const {topstep}=require('./testing/fakeTopstep');
const tap=(direction,quantity=5)=>({draft:{direction,type:'market',quantity}});
test('a second tap on one button within half a second is the same tap; later or on the other button it is new',()=>{
 let at=1000;const t=createOrderTaps({now:()=>at});
 assert.equal(t.accept('long'),true);at+=499;assert.equal(t.accept('long'),false);assert.equal(t.accept('short'),true);
 at+=500;assert.equal(t.accept('short'),true);at+=501;assert.equal(t.accept('short'),true);
});
test('taps go out in order when RR is ready, and only within three seconds',()=>{
 let at=1000;const t=createOrderTaps({now:()=>at});
 t.add(tap('long'));at+=1000;t.add({...tap('short',2),waitedFor:'order'});
 assert.equal(t.step({ready:false}),null);assert.equal(t.step({ready:true}).send.draft.direction,'long');
 at+=3001;const late=t.step({ready:true});assert.equal(late.reason,'late');assert.equal(droppedTapText(late),'Sell 2 was not sent: RR was still busy with the order before.');
 assert.equal(t.size,0);assert.equal(t.step({ready:true}),null);
 // A device clock set back never makes an old tap young.
 t.add(tap('long'));at-=60000;assert.equal(t.step({ready:true}).reason,'late');
 for(let i=0;i<MAX_WAITING;i++)assert.equal(t.add(tap('long')),true);assert.equal(t.add(tap('long')),false);
});
test('a problem with the order before drops every waiting tap, ready or not',()=>{
 const t=createOrderTaps({now:()=>1});t.add(tap('short'));t.add(tap('long',1));
 const r=t.step({ready:true,failed:true});assert.equal(r.send,undefined);assert.equal(droppedTapText(r),'Sell 5 and Buy 1 were not sent because of this.');assert.equal(t.size,0);
});
const press=(t,direction,quantity,seen,over={})=>t.engine.press({draft:{direction,type:'market',quantity,...over},seen,maxQuantity:20,stopTicks:40,targetTicks:null});
test('a waiting tap acts on the position the order before left behind',async()=>{
 const t=topstep();await t.engine.enter({direction:'long',quantity:2,seen:null,stopTicks:40});
 // Tapped while flat was still on screen.
 assert.equal((await press(t,'long',2,null)).status,'done');assert.equal(t.view().position.size,4);
 assert.equal((await press(t,'short',1,null)).status,'done');assert.equal(t.view().position.size,3);
 assert.equal((await press(t,'short',5,{side:'long',size:4})).status,'done');assert.equal(t.view().position,null);
 assert.equal((await press(t,'short',2,null)).status,'done');assert.equal(t.view().position.side,'short');
});
test('a waiting tap meant to close never opens the other side',async()=>{
 const t=topstep();
 assert.equal((await press(t,'short',2,{side:'long',size:2})).status,'changed');
 t.trade(1,2);assert.equal((await press(t,'short',2,{side:'long',size:2})).status,'changed');
 assert.equal((await press(t,'long',2,{side:'long',size:2})).status,'changed');
 assert.equal(t.sent.length,0);
});
test('limits still apply to a waiting tap',async()=>{
 const t=topstep();t.trade(0,18);const o=await press(t,'long',5,null);assert.equal(o.status,'blocked');assert.match(o.message,/limit of 20 contracts/);
 const mark=t.view().position.averagePrice,p=await press(topstep(),'long',1,null,{type:'limit',price:mark+50});assert.equal(p.status,'blocked');assert.match(p.message,/no longer fits/);
 assert.equal(t.sent.length,0);
});
test('a late tap takes the ones behind it along, in one text that names the real reason',()=>{
 let at=1000;const t=createOrderTaps({now:()=>at});
 t.add({...tap('long',1),waitedFor:'account'});at+=1000;t.add({...tap('short',1),waitedFor:'account'});at+=2001;
 const r=t.step({ready:true});assert.equal(t.size,0);
 assert.equal(droppedTapText(r),'Buy 1 and Sell 1 were not sent: RR was still getting your account from the server.');
 assert.match(droppedTapText({reason:'late',dropped:[{...tap('long'),waitedFor:'device'}]}),/another device was not finished/);
 assert.match(droppedTapText({reason:'late',dropped:[tap('long')]}),/not ready in time/);
});
