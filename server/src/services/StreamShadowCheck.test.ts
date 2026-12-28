import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareStreamToRest,StreamShadowTracker,shadowEventKey,type ShadowCounts,type ShadowResolved} from './StreamShadowCheck';
import {LiveAccountReadModel} from './live-account-read-model';
import {mergeShadowCounts} from '../db/stream-shadow';
import {emptyShadowCounts} from './StreamShadowCheck';

const T=1_800_000_000_000;
const order=(id:number,updatedAt:number,extra:Record<string,unknown>={})=>({id,contractId:'CON.F.US.MGC.G27',side:'Buy',size:1,type:1,status:1,limitPrice:2000,stopPrice:null,trailPrice:null,filledPrice:null,fillVolume:null,updatedAt,...extra});
const position=(extra:Record<string,unknown>={})=>({id:77,contractId:'CON.F.US.MGC.G27',side:'Long',size:1,averagePrice:2000,...extra});
const snap=(orders:unknown[],positions:unknown[]=[],more:Record<string,unknown>={})=>({accounts:[{id:1,name:'PRACTICE',monitored:true}],snapshots:[{accountId:1,orders,positions,error:null}],histories:[],history:null,...more});
const never=()=>false;

test('a REST order the stream never delivered is order-missing with its age',()=>{
 const r=compareStreamToRest(snap([]),snap([]),snap([order(5,T-8000)]),T,never,T+300);
 assert.deepEqual(r.findings.map(f=>[f.kind,f.entity,f.ageMs]),[['order-missing','o:1:5',8000]]);
});
test('in-flight changes are not findings: recent provider time or touched by the stream',()=>{
 const recent=compareStreamToRest(snap([]),snap([]),snap([order(5,T-200)]),T,never,T+300);
 assert.equal(recent.findings.length,0);assert.equal(recent.skipped,1);
 const touched=compareStreamToRest(snap([]),snap([]),snap([order(5,T-9000)]),T,k=>k==='o:1:5',T+300);
 assert.equal(touched.findings.length,0);
});
test('stale and extra orders; a newer stream state is not a finding',()=>{
 const stale=compareStreamToRest(snap([order(5,T-9000,{limitPrice:1990})]),snap([]),snap([order(5,T-5000)]),T,never,T);
 assert.deepEqual(stale.findings.map(f=>f.kind),['order-stale']);
 const ahead=compareStreamToRest(snap([order(5,T+100,{limitPrice:1990})]),snap([]),snap([order(5,T-5000)]),T,never,T);
 assert.equal(ahead.findings.length,0);
 const extra=compareStreamToRest(snap([order(5,T-20000)]),snap([]),snap([]),T,never,T);
 assert.deepEqual(extra.findings.map(f=>[f.kind,f.ageMs]),[['order-extra',null]]);
 const same=compareStreamToRest(snap([order(5,T-20000)]),snap([]),snap([order(5,T-20000)]),T,never,T);
 assert.equal(same.findings.length,0);
});
test('positions: missing, stale and extra',()=>{
 assert.deepEqual(compareStreamToRest(snap([],[]),snap([]),snap([],[position()]),T,never,T).findings.map(f=>f.kind),['position-missing']);
 assert.deepEqual(compareStreamToRest(snap([],[position({size:2})]),snap([]),snap([],[position()]),T,never,T).findings.map(f=>f.kind),['position-stale']);
 assert.deepEqual(compareStreamToRest(snap([],[position()]),snap([]),snap([],[]),T,never,T).findings.map(f=>f.kind),['position-extra']);
});
test('trades newer than the previous REST window that the stream lacks are trade-missing',()=>{
 const leg=(id:number,at:number)=>({id,accountId:1,creationTimestamp:new Date(at).toISOString()});
 const prev={accountId:1,startAt:T-86400000,endAt:T-20000,trades:[leg(1,T-30000)],error:null,truncated:false};
 const view={...prev,trades:[leg(1,T-30000),leg(2,T-15000)]};
 const rest={...snap([]),history:{accountId:1,startAt:T-86400000,endAt:T,trades:[leg(3,T-9000),leg(2,T-15000),leg(1,T-30000),leg(4,T-100)],error:null,truncated:false}};
 const r=compareStreamToRest({...snap([]),histories:[view]},{...snap([]),histories:[prev]},rest,T,never,T);
 assert.deepEqual(r.findings.map(f=>[f.kind,f.entity,f.ageMs]),[['trade-missing','t:1:3',9000]]);
 assert.equal(r.trades,3);
});
test('tracker: a later stream confirmation is late, silence is missed; needs a ready hub',()=>{
 let now=T;const out:{counts:ShadowCounts[];resolved:ShadowResolved[]}={counts:[],resolved:[]};
 const t=new StreamShadowTracker((c,r)=>{out.counts.push(c);out.resolved.push(...r);},()=>now);
 assert.equal(t.compare(snap([]),snap([]),snap([order(5,T-8000)]),T),null,'hub not ready');
 t.hubReady(T-60000);
 t.compare(snap([]),snap([]),snap([order(5,T-8000),order(6,T-8000)]),T);
 now=T+2000;t.event('o:1:5');
 now=T+31000;t.compare(snap([]),snap([]),snap([]),T+30000);
 assert.deepEqual(out.resolved.map(r=>[r.entity,r.outcome,r.delayMs]),[['o:1:5','late',10000],['o:1:6','missed',null]]);
 const total=out.counts.reduce(mergeShadowCounts,emptyShadowCounts());
 assert.equal(total.checks,2);assert.equal(total.late,1);assert.equal(total.missed,1);assert.equal(total.events,1);
 assert.deepEqual(total.byKind['order-missing'],{late:1,missed:1});
 assert.equal(total.missedAge.under15s,1);
});
test('read model feeds the tracker: events mark entities, publish compares before reconciling',()=>{
 let now=T;const resolved:ShadowResolved[]=[];
 const t=new StreamShadowTracker((_c,r)=>resolved.push(...r),()=>now,1000);t.hubReady(T-60000);
 const seed=snap([]),model=new LiveAccountReadModel(seed,t);
 // REST read started at T shows order 9 from T-5 s; no stream event ever came.
 model.publish(snap([order(9,T-5000)]),model.barrier(),T);
 now=T+2000;model.publish(snap([order(9,T-5000)]),model.barrier(),T+1500);
 assert.deepEqual(resolved.map(r=>[r.kind,r.outcome]),[['order-missing','missed']]);
 assert.equal(model.safe(),true,'observation never changes model safety');
});
test('event keys',()=>{
 assert.equal(shadowEventKey('GatewayUserOrder',{accountId:1,id:5}),'o:1:5');
 assert.equal(shadowEventKey('GatewayUserPosition',{accountId:1,id:7,contractId:'C'}),'p:1:C');
 assert.equal(shadowEventKey('GatewayUserTrade',{accountId:1,id:3}),'t:1:3');
 assert.equal(shadowEventKey('GatewayUserAccount',{id:1}),null);
 assert.equal(shadowEventKey('GatewayUserOrder',null),null);
});
test('a result kept from an earlier read is not compared with the stream',()=>{
 const kept={...snap([order(5,T-60000)]),snapshots:[{accountId:1,orders:[order(5,T-60000)],positions:[],error:null,carried:true}]};
 const r=compareStreamToRest(snap([]),snap([]),kept,T,never,T+300);
 assert.equal(r.findings.length,0);assert.equal(r.orders,0);
});
