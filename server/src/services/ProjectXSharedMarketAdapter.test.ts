import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SharedMarketHub,type MarketScope,type MarketNotice} from './shared-market-hub';
import {createProjectXMarketAdapter,createProjectXNoticeBuffer,type ProjectXMarketEnd} from './ProjectXSharedMarketAdapter';
const scope:MarketScope={owner:'owner',provider:'projectx',identity:'hashed-provider-user',sourceId:'connection'};
const timestamp='2026-12-04T20:01:00Z';
function fixture(failMethod?:string){
 let event:(target:string,args:unknown)=>void=()=>{},opened=0,closed=0,authorized=true;
 const calls:unknown[]=[],ends:ProjectXMarketEnd[]=[];
 const adapter=createProjectXMarketAdapter({scope,token:'fixture',authorized:()=>authorized,onEnd:e=>ends.push(e),open:async(_token,_signal,fn)=>{
  opened++;event=fn;return {invoke:async(method,args)=>{calls.push([method,args]);if(method===failMethod)throw Error('private error');},close:()=>{closed++;},isOpen:()=>closed===0};
 }});
 return {adapter,calls,ends,opened:()=>opened,closed:()=>closed,send:(target:string,args:unknown)=>event(target,args),revoke:()=>{authorized=false;}};
}
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
test('one Topstep connection shares chart and scanner, changes subscriptions in place',async()=>{
 const hub=new SharedMarketHub(),f=fixture(),a:MarketNotice[]=[],b:MarketNotice[]=[];
 const chart=hub.subscribe(scope,f.adapter,['A'],()=>true,n=>a.push(n))!;assert.ok(await chart.ready);
 const scan=hub.subscribe(scope,f.adapter,['A','B'],()=>true,n=>b.push(n))!;assert.ok(await scan.ready);
 assert.equal(f.opened(),1);
 assert.deepEqual(f.calls,[['SubscribeContractQuotes',['A']],['SubscribeContractTrades',['A']],['SubscribeContractQuotes',['B']],['SubscribeContractTrades',['B']]]);
 f.send('GatewayTrade',['B',{timestamp,price:100,volume:2}]);
 f.send('GatewayQuote',['A',{timestamp,lastPrice:99,volume:999}]);
 assert.equal(a.filter(n=>n.kind==='data').length,1);
 const tick=b.find(n=>n.kind==='data'&&n.market.contractId==='B');
 assert.ok(tick&&tick.kind==='data');assert.equal(tick.trades[0].volume,2);
 chart.release();await flush();assert.equal(f.closed(),0);
 scan.release();await flush();assert.equal(f.closed(),1);
});
test('removing a contract unsubscribes only that contract before closing the last lease',async()=>{
 const hub=new SharedMarketHub(),f=fixture();
 const a=hub.subscribe(scope,f.adapter,['A'],()=>true,()=>{})!;assert.ok(await a.ready);
 const b=hub.subscribe(scope,f.adapter,['B'],()=>true,()=>{})!;assert.ok(await b.ready);
 a.release();await flush();
 assert.deepEqual(f.calls.slice(-2),[['UnsubscribeContractQuotes',['A']],['UnsubscribeContractTrades',['A']]]);
 assert.equal(f.opened(),1);assert.equal(f.closed(),0);b.release();await flush();
});
test('replacement, logout and malformed trades terminate without exposing arbitrary provider data',async()=>{
 for(const [target,args,code] of [
  ['GatewayMarketDataReplaced',[],'market-replaced'],
  ['GatewayLogout',[],'session-revoked'],
  ['GatewayTrade',['A',{timestamp,price:'invalid',volume:1}],null]
 ] as const){
  const hub=new SharedMarketHub(),f=fixture(),events:MarketNotice[]=[];
  const lease=hub.subscribe(scope,f.adapter,['A'],()=>true,n=>events.push(n))!;assert.ok(await lease.ready);
  f.send(target,args);assert.equal(f.ends.length,1);assert.equal(f.ends[0].terminal?.code??null,code);
  assert.deepEqual(events,[{kind:'ended'}]);assert.equal(f.closed(),1);lease.release();await flush();
 }
});
test('failed subscription closes shared transport and sanitizes errors',async()=>{
 const hub=new SharedMarketHub(),f=fixture('SubscribeContractTrades');
 const a=hub.subscribe(scope,f.adapter,['A'],()=>true,()=>{})!;
 assert.equal(await a.ready,false);assert.equal(f.closed(),1);assert.ok(!JSON.stringify(f.ends).includes('private error'));
});
test('SSE consumer strips local continuity metadata and discards on gap or overflow',()=>{
 const market={provider:'projectx',sourceId:'private-id',contractId:'A'};
 const notice={kind:'data' as const,market,trades:[{market,epoch:'private-epoch',sequence:1,price:100,volume:2,ms:1}]};
 const b=createProjectXNoticeBuffer(1);b.notice(notice);
 assert.deepEqual(b.drain(),{events:[{contractId:'A',trades:[{ms:1,price:100,volume:2}],quote:null}],overflow:false,revoked:false,replaced:false});
 b.notice(notice);b.notice(notice);assert.equal(b.failed(),true);assert.deepEqual(b.drain().events,[]);
 const c=createProjectXNoticeBuffer();c.notice(notice);c.notice({kind:'gap',market});assert.equal(c.failed(),true);assert.deepEqual(c.drain().events,[]);
});

test('complete reference survives newer sparse quotes and is available to a later browser without replaying price or trades',async()=>{
 const hub=new SharedMarketHub(),f=fixture(),phone=createProjectXNoticeBuffer(),desktop=createProjectXNoticeBuffer();
 const a=hub.subscribe(scope,f.adapter,['A'],()=>true,phone.notice)!;assert.ok(await a.ready);
 const ms=Date.parse(timestamp),later=new Date(ms+1000).toISOString();
 f.send('GatewayQuote',['A',[{timestamp,lastPrice:100,change:2},{timestamp:later,lastPrice:101}]]);
 const first=phone.drain().events[0];
 assert.deepEqual(first.quote,{ms:ms+1000,price:101});
 assert.deepEqual(first.referenceQuote,{ms,price:100,previousClose:98});
 const b=hub.subscribe(scope,f.adapter,['A'],()=>true,desktop.notice)!;assert.ok(await b.ready);
 assert.deepEqual(desktop.drain().events,[],'No old prices/trades are replayed on joining');
 f.send('GatewayTrade',['A',{timestamp:new Date(ms+2000).toISOString(),price:102,volume:1}]);
 const next=desktop.drain().events[0];
 assert.equal(next.quote,null);assert.deepEqual(next.trades,[{ms:ms+2000,price:102,volume:1}]);
 assert.deepEqual(next.referenceQuote,first.referenceQuote);
 assert.deepEqual(phone.drain().events[0],next);
 b.release();a.release();await flush();
});
