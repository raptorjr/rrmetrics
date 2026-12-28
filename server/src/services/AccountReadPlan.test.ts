import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AccountReadPlan,QUIET_SWEEP_MS,ACTIVE_AFTER_EVENT_MS,FOCUS_MS,type PlanRow} from './AccountReadPlan';

const clock=(start=10_000_000)=>{let t=start;return {now:()=>t,advance:(ms:number)=>{t+=ms;}};};
const row=(accountId:number,receivedAt:number,extra:Partial<PlanRow>={}):PlanRow=>({accountId,positions:[],orders:[],receivedAt,error:null,...extra});
const kept=(m:Map<number,PlanRow>)=>[...m.keys()].sort((a,b)=>a-b);

test('without a healthy stream every account is read',()=>{
 const c=clock(),p=new AccountReadPlan(c.now),rows=[row(1,c.now()-1000),row(2,c.now()-1000)];
 assert.deepEqual(kept(p.carry('c',[1,2],rows,rows,false,30_000)),[]);
});

test('quiet accounts keep their result and take turns, oldest first',()=>{
 const c=clock(),p=new AccountReadPlan(c.now);
 const rows=[row(1,c.now()-5000),row(2,c.now()-9000),row(3,c.now()-7000)];
 // Every 30 s, three quiet accounts: one is read each time (each about every 90 s).
 assert.deepEqual(kept(p.carry('c',[1,2,3],rows,rows,true,30_000)),[1,3]);
 // Twelve quiet accounts need two a read to be read within five minutes.
 const many=Array.from({length:12},(_,i)=>row(i+1,c.now()-1000*(i+1)));
 assert.equal(p.carry('c',many.map(r=>r.accountId),many,many,true,30_000).size,10);
});

test('an account with a position, an order, an error or no earlier result is always read',()=>{
 const c=clock(),p=new AccountReadPlan(c.now),t=c.now()-1000;
 const previous=[row(1,t,{positions:[{}]}),row(2,t,{orders:[{}]}),row(3,t,{error:'Account details unavailable.',positions:null,orders:null}),row(5,t),row(6,t),row(7,t)];
 assert.deepEqual(kept(p.carry('c',[1,2,3,4,5,6,7],previous,previous,true,30_000)),[6,7]);
 // A position only the stream has seen counts too.
 const projected=previous.map(r=>r.accountId===6?{...r,positions:[{}]}:r);
 assert.deepEqual(kept(p.carry('c',[5,6,7],previous,projected,true,30_000)),[7]);
});

test('a stream event keeps an account read for ten minutes',()=>{
 const c=clock(),p=new AccountReadPlan(c.now),rows=[row(1,c.now()),row(2,c.now()),row(3,c.now())];
 p.event('c',2);
 assert.equal(p.carry('c',[1,2,3],rows,rows,true,30_000).has(2),false);
 c.advance(ACTIVE_AFTER_EVENT_MS-1000);
 const later=rows.map(r=>({...r,receivedAt:c.now()-1000}));
 assert.equal(p.carry('c',[1,2,3],later,later,true,30_000).has(2),false);
 c.advance(2000);
 const after=rows.map(r=>({...r,receivedAt:c.now()-1000+(r.accountId===2?500:0)}));
 assert.equal(p.carry('c',[1,2,3],after,after,true,30_000).has(2),true,'quiet again');
 assert.equal(p.carry('other',[1,2,3],after,after,true,30_000).size,2,'per connection');
});

test('a selected account is read every time while a device asks for it',()=>{
 const c=clock(),p=new AccountReadPlan(c.now),rows=[row(1,c.now()),row(2,c.now()),row(3,c.now())];
 assert.equal(p.focus('c',3),true);assert.equal(p.focus('c',3),false,'already selected');
 assert.equal(p.carry('c',[1,2,3],rows,rows,true,30_000).has(3),false);
 c.advance(FOCUS_MS+1);
 assert.equal(p.focus('c',3),true,'selected again after a pause');
});

test('a result is never kept past the sweep or from the future',()=>{
 const c=clock(),p=new AccountReadPlan(c.now);
 const rows=[row(1,c.now()-QUIET_SWEEP_MS),row(2,c.now()+1000),row(3,c.now()-1000),row(4,c.now()-2000),row(5,c.now()-3000)];
 assert.deepEqual(kept(p.carry('c',[1,2,3,4,5],rows,rows,true,30_000)),[3,4]);
});
