import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SharedProjectXUserSessions} from './ProjectXUserSessions';
import type {connectUserMirror} from './ProjectXUserMirror';
test('one User Hub supplies independent authorized browser consumers',async()=>{
 let opens=0,closes=0,emit:(target:string,args:unknown)=>void=()=>{},open=true;
 const connect:typeof connectUserMirror=async(_token,_ids,_signal,event)=>{opens++;emit=event;return {invoke:async()=>{},close:()=>{closes++;open=false;},isOpen:()=>open};};
 const sessions=new SharedProjectXUserSessions(connect),a:unknown[]=[],b:unknown[]=[];
 const input={key:'provider',owner:'owner',sourceId:'one',version:'fixture',token:'fixture',accounts:[2,1],providerAuthorized:()=>true};
 let active=true;
 const x=sessions.acquire(input,()=>active,(_t,args)=>a.push(args))!;
 await x.ready;
 const y=sessions.acquire({...input,accounts:[1,2]},()=>true,(_t,args)=>b.push(args))!;
 await y.ready;assert.equal(opens,1);
 assert.equal(sessions.acquire({...input,owner:'other'},()=>true,()=>{}),null);
 assert.equal(sessions.acquire({...input,accounts:[3]},()=>true,()=>{}),null);
 emit('GatewayUserOrder',{id:1});assert.deepEqual(a,b);
 active=false;emit('GatewayUserOrder',{id:2});assert.equal(a.length,1);assert.equal(b.length,2);
 x.release();assert.equal(closes,0);
 y.release();assert.equal(closes,1);
 sessions.close();
});

test('internal observer sees each provider event once even with multiple clients',async()=>{
 let emit:(target:string,args:unknown)=>void=()=>{},observed=0,readers=0;
 const connect:typeof connectUserMirror=async(_token,_ids,_signal,event)=>{emit=event;return {invoke:async()=>{},close:()=>{},isOpen:()=>true};};
 const sessions=new SharedProjectXUserSessions(connect);
 const input={key:'provider',owner:'owner',sourceId:'one',version:'fixture',token:'fixture',accounts:[7],providerAuthorized:()=>true,observe:()=>{observed++;}};
 const a=sessions.acquire(input,()=>true,()=>{readers++;})!,b=sessions.acquire(input,()=>true,()=>{readers++;})!;
 await a.ready;await b.ready;
 emit('GatewayUserTrade',[]);assert.equal(observed,1);assert.equal(readers,2);
 a.release();emit('GatewayUserTrade',[]);assert.equal(observed,2);assert.equal(readers,3);
 b.release();sessions.close();
});

test('background import shares a broader interactive hub, and Live can reclaim a background-only incompatible scope',async()=>{
 let opens=0,closes=0;
 const connect:typeof connectUserMirror=async()=>{opens++;let open=true;return {invoke:async()=>{},close:()=>{if(open)closes++;open=false;},isOpen:()=>open};};
 const sessions=new SharedProjectXUserSessions(connect);
 const input={key:'provider',owner:'owner',sourceId:'one',version:'fixture',token:'fixture',accounts:[7,8],providerAuthorized:()=>true};
 const live=sessions.acquire(input,()=>true,()=>{})!;await live.ready;
 const background=sessions.acquire({...input,accounts:[7]},()=>true,()=>{},true)!;await background.ready;
 assert.equal(opens,1);live.release();assert.equal(background.current(),true);assert.equal(closes,0);
 assert.equal(sessions.acquire({...input,accounts:[9]},()=>true,()=>{}),null);
 assert.equal(background.current(),false);assert.equal(closes,1);
 await new Promise(resolve=>setImmediate(resolve));
 const replacement=sessions.acquire({...input,accounts:[9]},()=>true,()=>{})!;await replacement.ready;
 assert.equal(opens,2);assert.equal(sessions.acquire({...input,accounts:[7]},()=>true,()=>{},true),null);
 background.release();replacement.release();sessions.close();
});


test('hub timing isolates synchronous observer and fanout cost for each reader',async()=>{
 let emit:(target:string,args:unknown)=>void=()=>{},mono=0;const seen:unknown[]=[];
 const connect:typeof connectUserMirror=async(_token,_ids,_signal,event)=>{emit=event;return {invoke:async()=>{},close:()=>{},isOpen:()=>true};};
 const sessions=new SharedProjectXUserSessions(connect,()=>1000,()=>mono),input={key:'provider',owner:'owner',sourceId:'one',version:'fixture',token:'fixture',accounts:[7],providerAuthorized:()=>{mono+=2;return true;},observe:()=>{mono+=17;}};
 const a=sessions.acquire(input,()=>true,(_t,_a,timing)=>{seen.push(timing);mono+=4;})!,b=sessions.acquire(input,()=>true,(_t,_a,timing)=>seen.push(timing))!;await a.ready;await b.ready;
 emit('GatewayUserOrder',[]);assert.deepEqual(seen,[{hubReceivedAt:1000,observerMs:17,fanoutMs:19},{hubReceivedAt:1000,observerMs:17,fanoutMs:23}]);a.release();b.release();
});
