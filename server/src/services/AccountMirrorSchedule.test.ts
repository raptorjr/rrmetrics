import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AccountMirrorSchedule} from './AccountMirrorSchedule';

const clock=(start=1_000_000)=>{let t=start;return {now:()=>t,advance:(ms:number)=>{t+=ms;}};};

test('cadence is unchanged while a browser is connected and slower only when none is',()=>{
 const c=clock(),s=new AccountMirrorSchedule(c.now);
 assert.equal(s.cadence('a',10_000),60_000,'never seen: idle');
 s.seen('a');
 assert.equal(s.cadence('a',10_000),10_000);
 c.advance(29_000);assert.equal(s.cadence('a',10_000),10_000);
 c.advance(2_000);assert.equal(s.cadence('a',10_000),60_000);
 assert.equal(s.cadence('a',90_000),90_000,'never shortens a longer interval');
});
test('an open relay stream keeps the connection present until it closes, then grace applies',()=>{
 const c=clock(),s=new AccountMirrorSchedule(c.now);
 s.streamOpened('a');c.advance(10*60_000);
 assert.equal(s.present('a'),true);
 s.streamClosed('a');c.advance(29_000);assert.equal(s.present('a'),true);
 c.advance(2_000);assert.equal(s.present('a'),false);
});
test('returning after idle is reported, first contact is not',()=>{
 const c=clock(),s=new AccountMirrorSchedule(c.now);
 assert.equal(s.seen('a'),false);
 c.advance(5_000);assert.equal(s.seen('a'),false);
 c.advance(40_000);assert.equal(s.seen('a'),true);
 assert.equal(s.streamOpened('a'),false);
});
test('a trigger pulls the next read forward, spaced from the last read start',()=>{
 const c=clock(),s=new AccountMirrorSchedule(c.now);
 s.started('a');c.advance(500);
 const next={until:c.now()+9_500,source:'local' as const};
 assert.equal(s.request('a','baseline',next,false),c.now()+500);
 c.advance(10_000);
 assert.equal(s.request('a','hub-ready',{until:c.now()+9_000,source:'local'},false),c.now());
});
test('back-offs and provider rate limits are never shortened',()=>{
 const c=clock(),s=new AccountMirrorSchedule(c.now);
 assert.equal(s.request('a','baseline',{until:c.now()+30_000,source:'local',backoff:true},false),null);
 assert.equal(s.request('a','stream-unsafe',{until:c.now()+60_000,source:'provider'},false),null);
 assert.equal(s.finished('a',c.now()+30_000,true),c.now()+30_000);
});
test('a trigger during a running read is applied when it finishes',()=>{
 const c=clock(),s=new AccountMirrorSchedule(c.now);
 s.started('a');
 assert.equal(s.request('a','baseline',undefined,true),null);
 c.advance(600);
 assert.equal(s.finished('a',c.now()+10_000,false),c.now()-600+1_000);
 assert.equal(s.finished('a',c.now()+10_000,false),c.now()+10_000,'consumed once');
});
test('a request whose deadline is already earlier changes nothing',()=>{
 const c=clock(),s=new AccountMirrorSchedule(c.now);
 assert.equal(s.request('a','baseline',{until:c.now()-1,source:'local'},false),null);
});
test('triggers are spaced per reason and capped per minute',()=>{
 const c=clock(),s=new AccountMirrorSchedule(c.now),next=()=>({until:c.now()+60_000,source:'local' as const});
 assert.notEqual(s.request('a','baseline',next(),false),null);
 assert.equal(s.request('a','baseline',next(),false),null,'same reason within 5 s');
 assert.notEqual(s.request('a','hub-ready',next(),false),null,'other reasons are independent');
 let granted=2;
 for(let i=0;i<20;i++){c.advance(5_000);if(s.request('a',i%2?'baseline':'viewer-returned',next(),false)!==null)granted++;}
 // 100 s elapsed: at most 6 per sliding minute.
 assert.ok(granted<=6+6,'granted '+granted);
 const window=(()=>{let n=0;const t=c.now();for(let i=0;i<12;i++){c.advance(5_000);if(s.request('a','stream-unsafe',next(),false)!==null)n++;}return {n,elapsed:c.now()-t};})();
 assert.ok(window.n<=6,'per minute '+window.n);
 assert.equal(s.request('b','baseline',next(),false)!==null,true,'connections independent');
});

test('a trading switch is read again even right after another change, also while a read is running',()=>{
 let now=100_000;const s=new AccountMirrorSchedule(()=>now);s.seen('c');s.started('c');now+=2000;
 const next={until:now+30_000,source:'local' as const};
 assert.equal(s.request('c','trading-changed',next,false),now);now+=500;
 assert.equal(s.request('c','trading-changed',next,true),null);
 assert.ok(s.finished('c',now+30_000,false)<=now);
 assert.equal(s.request('c','viewer-returned',next,false),now);assert.equal(s.request('c','viewer-returned',next,false),null);
});
