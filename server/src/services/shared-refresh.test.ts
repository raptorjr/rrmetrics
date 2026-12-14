import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SharedRefresh} from './shared-refresh';
test('two devices await one refresh without restarting it or crossing token/monitor scopes',async()=>{
 const refresh=new SharedRefresh<number>(),calls:number[]=[];
 let finish:(n:number)=>void=()=>{};
 const first=refresh.run('one','owner/token/accounts',async()=>{calls.push(1);return new Promise(resolve=>{finish=resolve;});})!;
 const second=refresh.run('one','owner/token/accounts',async()=>{calls.push(2);return 2;})!;
 assert.equal(first.joined,false);assert.equal(second.joined,true);assert.equal(first.promise,second.promise);
 assert.equal(refresh.run('one','owner/new-token/accounts',async()=>3),null);
 await Promise.resolve();assert.deepEqual(calls,[1]);finish(123);
 assert.deepEqual(await Promise.all([first.promise,second.promise]),[123,123]);
 assert.equal(await refresh.run('one','owner/new-token/accounts',async()=>456)!.promise,456);
});
test('shared refresh releases a failed flight and preserves the failure for every waiter',async()=>{
 const refresh=new SharedRefresh<number>();
 const a=refresh.run('one','scope',async()=>{throw Error('provider cooldown');})!;
 const b=refresh.run('one','scope',async()=>1)!;
 await Promise.all([assert.rejects(a.promise,/cooldown/),assert.rejects(b.promise,/cooldown/)]);
 assert.equal(await refresh.run('one','scope',async()=>2)!.promise,2);
});
