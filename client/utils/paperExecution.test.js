const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createPaperSession,submitPaperOrder,advancePaperTrade,modifyPaperLevels,pausePaper,resumePaper,cancelPaperOrder,modifyPaperOrder}=require('./paperExecution');
const id='CON.TEST',spec={tickSize:.25,pointValue:2,decimals:2},t=Date.parse('2026-12-02T12:00:00Z');
const tick=(offset,price,contractId=id)=>({contractId,ms:t+offset,receivedAt:t+offset,price});
const submit=(s,draft,x,now=x.ms)=>{const r=submitPaperOrder(s,draft,x,now);assert.ok(r.state,r.error);return r.state;};
const advance=(s,x)=>advancePaperTrade(s,x,x.receivedAt);
test('market paper order waits for a new qualifying actual trade; scales and closes via shared fill engine',()=>{
 let s=createPaperSession(id,spec);
 s=submit(s,{direction:'long',type:'market',quantity:2},tick(0,100),t+1);
 assert.equal(advance(s,tick(0,100)),s);
 assert.equal(advance(s,tick(2,101,'other')),s);
 s=advance(s,tick(3,101));
 assert.equal(s.position.entryPrice,101);assert.equal(s.position.quantity,2);
 s=submit(s,{direction:'long',type:'market',quantity:1},tick(3,101),t+4);
 s=advance(s,tick(5,104));assert.equal(s.position.entryPrice,102);
 s=submit(s,{direction:'short',type:'market',quantity:1},tick(5,104),t+6);
 s=advance(s,tick(7,105));assert.equal(s.position.quantity,2);assert.equal(s.position.realizedPnl,6);
 s=submit(s,{direction:'short',type:'market',quantity:2},tick(7,105),t+8);
 s=advance(s,tick(9,103));assert.equal(s.position,null);assert.equal(s.trades[0].pnl,10);
 assert.equal(s.trades[0].fills.length,4);
});
test('limit and stop use actual qualifying trades; protective gap cancels pending and fills at traded price',()=>{
 let s=createPaperSession(id,spec);
 s=submit(s,{direction:'long',type:'limit',quantity:1,price:99},tick(0,100),t+1);
 assert.equal(advance(s,tick(2,100)),s);
 s=advance(s,tick(3,98));assert.equal(s.position.entryPrice,98);
 s=modifyPaperLevels(s,s.position.id,{stopPrice:97,targetPrice:102},tick(3,98),t+4).state;
 s=submit(s,{direction:'long',type:'stop_market',quantity:1,price:101},tick(5,98),t+6);
 s=advance(s,tick(7,95));assert.equal(s.position,null);assert.equal(s.pendingOrder,null);assert.equal(s.trades[0].exitPrice,95);assert.equal(s.trades[0].pnl,-6);
});
test('suspended simulation never infers gap fills; explicit resume and freshness required',()=>{
 let s=createPaperSession(id,spec);
 s=submit(s,{direction:'long',type:'market',quantity:1},tick(0,100),t+1);
 s=pausePaper(s,'Disconnect');
 assert.equal(advance(s,tick(20000,110)),s);
 assert.ok(resumePaper(s,tick(0,100),t+20000).error);
 assert.ok(resumePaper(s,tick(20000,110,'other'),t+20000).error);
 s=resumePaper(s,tick(20000,110),t+20001).state;
 assert.equal(advance(s,tick(20000,110)),s);
 s=advance(s,tick(20002,111));assert.equal(s.position.entryPrice,111);
 assert.ok(submitPaperOrder(s,{direction:'short',type:'market',quantity:2},tick(20002,111),t+20003).error);
});
test('cancel and replace do not use prior trades; stale prices do not submit',()=>{
 let s=createPaperSession(id,spec);
 assert.ok(submitPaperOrder(s,{direction:'long',type:'market',quantity:1},tick(0,100),t+20000).error);
 s=submit(s,{direction:'long',type:'limit',quantity:1,price:99},tick(0,100),t+1);
 const id1=s.pendingOrder.id;
 s=modifyPaperOrder(s,id1,98,tick(2,100),t+3).state;
 assert.equal(advance(s,tick(2,97)),s);
 s=cancelPaperOrder(s,id1);assert.equal(s.pendingOrder,null);assert.equal(advance(s,tick(4,97)),s);
});

test('small provider-clock skew does not prevent next observed trade filling a new order',()=>{
 let s=createPaperSession(id,spec);
 const observed={...tick(0,100),ms:t-8000};
 s=submit(s,{direction:'long',type:'market',quantity:1},observed,t+1);
 assert.equal(advance(s,observed),s);
 // A source timestamp behind the device is valid, but a pre-order observation is not.
 s=advance(s,{...tick(2,101),ms:t-7998});
 assert.equal(s.position.entryPrice,101);
 assert.equal(s.position.entryTime,(t-7998)/1000);
 let future=createPaperSession(id,spec);
 future=submit(future,{direction:'short',type:'market',quantity:1},{...tick(0,100),ms:t+5000},t+1);
 future=advance(future,{...tick(2,99),ms:t+5002});
 assert.equal(future.position.entryPrice,99);
});
test('isolated timestamp outliers are rejected without pausing a healthy pending order',()=>{
 const {checkPaperStream}=require('./paperExecution');
 let s=createPaperSession(id,spec),previous=tick(0,100);
 s=submit(s,{direction:'long',type:'market',quantity:1},previous,t+1);
 const ahead={...tick(2,110),ms:t+60000};
 const r=checkPaperStream(s,previous,ahead,t+2);
 assert.equal(r.accepted,false);assert.equal(r.reason,'ahead');assert.equal(r.state,s);
 assert.equal(advance(s,ahead),s);
 const valid=tick(3,101);
 assert.equal(checkPaperStream(s,previous,valid,t+3).accepted,true);
 assert.equal(advance(s,valid).position.entryPrice,101);
 const late={...tick(4,110),ms:t-30000};
 assert.equal(checkPaperStream(s,previous,late,t+4).reason,'late');
 assert.equal(checkPaperStream(s,previous,late,t+4).state,s);
});
test('sustained absence of eligible trades suspends; cancellation clears flat suspension',()=>{
 const {checkPaperStream}=require('./paperExecution');
 let s=createPaperSession(id,spec),previous=tick(0,100);
 s=submit(s,{direction:'long',type:'market',quantity:1},previous,t+1);
 const r=checkPaperStream(s,previous,tick(16000,110),t+16000);
 assert.equal(r.accepted,true);assert.ok(r.state.pausedReason);
 assert.equal(advance(r.state,tick(16000,110)),r.state);
 const cancelled=cancelPaperOrder(r.state,r.state.pendingOrder.id);
 assert.equal(cancelled.pausedReason,'');assert.equal(cancelled.pendingOrder,null);
});
test('same provider timestamp after submission is eligible only with new receipt; source ordering retained',()=>{
 let s=createPaperSession(id,spec),previous=tick(0,100);
 s=submit(s,{direction:'long',type:'market',quantity:1},previous,t+1);
 assert.equal(advance(s,{...tick(1,101),ms:t}),s);
 assert.equal(advance(s,{...tick(2,101),ms:t-1}),s);
 assert.equal(advance(s,{...tick(2,101),ms:t}).position.entryPrice,101);
});
