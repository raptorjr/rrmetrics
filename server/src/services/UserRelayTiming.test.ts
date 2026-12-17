import {test} from 'node:test';import assert from 'node:assert/strict';import {createUserRelayTiming} from './UserRelayTiming';
test('per-reader relay timing resets between ordered frames, including heartbeats',()=>{
 let now=1000;const t=createUserRelayTiming(()=>now);
 assert.deepEqual(t.frame(),{version:1,sequence:1,emittedAt:1000,eventCount:0,firstHubAt:null,lastHubAt:null,observerMaxMs:0,fanoutMaxMs:0});
 t.observe({hubReceivedAt:1001,observerMs:3,fanoutMs:7});t.observe({hubReceivedAt:1005,observerMs:2,fanoutMs:9});now=1020;
 assert.deepEqual(t.frame(),{version:1,sequence:2,emittedAt:1020,eventCount:2,firstHubAt:1001,lastHubAt:1005,observerMaxMs:3,fanoutMaxMs:9});
 assert.equal(t.frame().eventCount,0);assert.equal(t.frame().sequence,4);
});

test('actual relay reports previous write promise duration without changing sequence',async()=>{
 let at=0;const t=createUserRelayTiming(()=>1000+at,()=>at),seen:ReturnType<typeof t.frame>[]=[];
 await t.write(async frame=>{seen.push(frame);at+=12;});await t.write(async frame=>{seen.push(frame);at+=3;});
 assert.equal(seen[0].previousWriteMs,undefined);assert.equal(seen[1].previousWriteMs,12);assert.equal(seen[1].sequence,2);assert.equal(t.frame().previousWriteMs,3);
});
