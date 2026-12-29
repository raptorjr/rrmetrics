import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkProjectXAccounts,MAX_ORDER_READS} from './ProjectXAccountCheck';
import {MirrorError} from './ProjectXAccountMirror';
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status});
const account=(id:number,name:string,extra={})=>({id,name,balance:0,canTrade:true,isVisible:true,simulated:true,...extra});
const run=(accounts:unknown[],orders:(id:number)=>Response=()=>reply({success:true,errorCode:0,orders:[],totalCount:0}),types={})=>{
 const calls:{route:string;body:any}[]=[];
 const fetcher=(async(url:string,init:RequestInit)=>{
  const route=String(url).split('/api/')[1],body=JSON.parse(String(init.body));calls.push({route,body});
  return route==='Account/search'?reply({success:true,errorCode:0,accounts}):orders(body.filter.accountId);
 }) as unknown as typeof fetch;
 return {calls,result:checkProjectXAccounts('t',types,new AbortController().signal,fetcher)};
};
test('reports what TopstepX says, with XFA first, using only the two read routes',async()=>{
 const {calls,result}=run([account(1,'PRAC-V2-1'),account(2,'EXPRESS-V2-2'),account(3,'50KTC-V2-3',{canTrade:false})],id=>reply({success:true,errorCode:0,orders:id===2?[{id:9,accountId:2}]:[],totalCount:id===2?1:0}));
 const rows=await result;
 assert.deepEqual(rows.map(r=>[r.id,r.type,r.simulated,r.canTrade,r.visible,r.orderRead,r.orders]),[[2,'xfa',true,true,true,'complete',1],[3,'evaluation',true,false,true,'complete',0],[1,'other',true,true,true,'complete',0]]);
 assert.deepEqual([...new Set(calls.map(c=>c.route))],['Account/search','Order/v2/query']);
});
test('a missing or odd flag stays unknown and the saved type wins over the name',async()=>{
 const {result}=run([account(2,'EXPRESS-V2-2',{simulated:undefined,canTrade:'yes'})],undefined,{'2':{type:'live_funded'}});
 const [row]=await result;
 assert.deepEqual([row.simulated,row.canTrade,row.visible,row.type,row.typeSaved],[null,null,true,'live_funded',true]);
});
test('an order read is only complete with proof; one refusal does not hide the other accounts',async()=>{
 const {result}=run([1,2,3,4,5].map(id=>account(id,'EXPRESS-'+id)),id=>id===1?reply({success:false,errorCode:2}):id===2?reply({success:true,errorCode:0,orders:[],totalCount:3}):id===3?reply({},403):id===4?reply({success:true,errorCode:0,orders:[{accountId:99}],totalCount:1}):reply({success:true,errorCode:0,orders:[],totalCount:0}));
 assert.deepEqual((await result).map(r=>[r.orderRead,r.errorCode,r.orders]),[['refused',2,null],['unclear',null,null],['refused',null,null],['unclear',null,null],['complete',null,0]]);
});
test('the number of order reads is bounded',async()=>{
 const {calls,result}=run(Array.from({length:MAX_ORDER_READS+3},(_,i)=>account(i+1,'EXPRESS-'+i)));
 assert.equal((await result).filter(r=>r.orderRead==='skipped').length,3);
 assert.equal(calls.filter(c=>c.route==='Order/v2/query').length,MAX_ORDER_READS);
});
test('a rejected session or a rate limit stops the whole check',async()=>{
 for(const status of [401,429]){
  const {calls,result}=run([account(1,'EXPRESS-1'),account(2,'EXPRESS-2')],()=>reply({},status));
  await assert.rejects(result,e=>e instanceof MirrorError&&e.status===status);
  assert.equal(calls.length,2);
 }
});
test('an unreadable account list is an error, not an empty answer',async()=>{
 await assert.rejects(run([{id:1}]).result,MirrorError);
 await assert.rejects(run([account(1,'A'),account(1,'B')]).result,MirrorError);
});
