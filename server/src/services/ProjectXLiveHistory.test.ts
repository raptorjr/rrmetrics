import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectLiveHistory} from './ProjectXLiveHistory';
import type {ProjectXTradeLeg} from './ProjectXReconstruction';
const leg=(id:number,side:number,size:number,price:number,pnl:number|null,extra:Partial<ProjectXTradeLeg>={}):ProjectXTradeLeg=>({id,accountId:7,contractId:'CON.F.US.MGC.G27',creationTimestamp:new Date(Date.UTC(2026,11,4,12,id)).toISOString(),price,profitAndLoss:pnl,fees:1,commissions:.5,side,size,voided:false,orderId:id,fillId:null,...extra});
test('Live history uses weighted entries and exits, includes scale ins and costs, and preserves raw execution IDs',()=>{
 const input=[leg(1,0,2,100,null),leg(2,0,3,102,null),leg(3,1,1,104,4),leg(4,1,4,105,14)];
 const r=projectLiveHistory(input);
 assert.equal(r.positions.length,1);const p=r.positions[0];
 assert.equal(p.enterPrice,101.2);assert.equal(p.exitPrice,104.8);assert.equal(p.quantity,5);assert.equal(p.grossPL,18);assert.equal(p.netPL,12);assert.deepEqual(p.tradeIds,[1,2,3,4]);assert.deepEqual(r.ungrouped,[]);
});
test('truncated, voided and unmatched executions are never invented into round trips',()=>{
 const legs=[leg(1,1,1,100,10),leg(2,0,1,99,null,{voided:true})];
 const r=projectLiveHistory(legs);assert.equal(r.positions.length,0);assert.equal(r.ungrouped.length,2);assert.equal(r.incomplete,true);
 assert.equal(projectLiveHistory([leg(1,0,1,100,null),leg(2,1,1,102,2)],true).positions.length,0);
});
