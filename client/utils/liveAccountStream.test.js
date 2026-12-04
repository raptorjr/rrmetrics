const {test}=require('node:test');
const assert=require('node:assert/strict');
const {watchAccount}=require('./liveAccountStream');
test('User stream subscribes to selected account, invalidates on user events, reconnects without login and stops',async()=>{
 const controller=new AbortController(),sockets=[],statuses=[];let changes=0;
 const stop=watchAccount({accountId:7,signal:controller.signal,retryMs:5,checkMs:5,changed:()=>changes++,status:s=>statuses.push(s),
  open:async(signal,event)=>{
   const socket={open:true,calls:[],event,invoke:async(method,args)=>socket.calls.push([method,args]),isOpen:()=>socket.open,close:()=>{socket.open=false;}};
   sockets.push(socket);return socket;
  }});
 const until=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}assert.fail('expected update not received');};
 try{
  await until(()=>statuses.at(-1)==='connected');
  assert.deepEqual(sockets[0].calls,[['SubscribeAccounts',undefined],['SubscribeOrders',[7]],['SubscribePositions',[7]],['SubscribeTrades',[7]]]);
  const before=changes;sockets[0].event('GatewayQuote',[]);assert.equal(changes,before);
  sockets[0].event('GatewayUserOrder',[]);assert.equal(changes,before+1);
  sockets[0].open=false;await until(()=>sockets.length===2&&statuses.at(-1)==='connected');
  assert.ok(statuses.includes('reconnecting'));const after=changes;
  sockets[0].event('GatewayUserPosition',[]);assert.equal(changes,after);
  controller.abort();assert.equal(sockets[1].open,false);
  sockets[1].event('GatewayUserTrade',[]);assert.equal(changes,after);
 }finally{stop();}
});
