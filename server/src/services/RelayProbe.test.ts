import {test} from 'node:test';import assert from 'node:assert/strict';import {runRelayProbe,PROBE_FRAMES} from './RelayProbe';
test('bounded synthetic relay emits ordered burst pairs, previous write duration and terminal receipt',async()=>{
 let at=0;const frames:Record<string,unknown>[]=[];
 assert.equal(await runRelayProbe({active:()=>true,wall:()=>100000+at,mono:()=>at,sleep:async n=>{at+=n;},write:async f=>{frames.push(f);at+=3;}}),true);
 assert.equal(frames.length,PROBE_FRAMES+1);assert.equal(frames[0].previousWriteMs,null);assert.equal(frames[1].previousWriteMs,3);assert.equal(frames[1].elapsedMs,25);assert.equal(frames[2].elapsedMs,250);assert.equal(frames.at(-1)?.kind,'complete');assert.equal(frames.at(-1)?.elapsedMs,10000);
});
test('probe stops on revoked access or stalled writer, never emits completion',async()=>{
 for(const stalled of [false,true]){
  let at=0,n=0;
  assert.equal(await runRelayProbe({active:()=>stalled||n<2,mono:()=>at,sleep:async ms=>{at+=ms;},write:async()=>{n++;at+=stalled?19000:1;}}),false);
  assert.equal(n,stalled?1:2);
 }
});

test('balanced schedule is counterbalanced and includes isolated samples',async()=>{let at=0;const frames:Record<string,unknown>[]=[];await runRelayProbe({balanced:true,active:()=>true,mono:()=>at,sleep:async ms=>{at+=ms;},write:async f=>{frames.push(f);}});assert.equal(frames.length,81);assert.equal(frames[80].elapsedMs,12000);for(const offset of [0,1])assert.equal(frames.slice(0,64).filter((f,i)=>i%2===offset&&String(f.padding).length===2048).length,16);assert.equal(frames.slice(64,80).filter(f=>String(f.padding).length===2048).length,8);assert.equal(frames[2].padding,'x'.repeat(2048));});
