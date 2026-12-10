const {test}=require('node:test');
const assert=require('node:assert/strict');
const {liveAdvisoryMetrics,liveAdvisoryRisk,emptyAdvisory,updateAdvisory}=require('./liveMirrorAdvisory');
const at=Date.parse('2026-12-04T20:00:00Z'),account={id:7,currencyCode:'USD'};
const leg={id:1,accountId:7,creationTimestamp:new Date(at-1000).toISOString(),profitAndLoss:-100,fees:2,commissions:1,voided:false};
const history={accountId:7,startAt:at-86400000,endAt:at,receivedAt:at,trades:[leg],error:null,truncated:false};
const rules=Object.fromEntries(['dailyLoss','dailyProfit','trades','wins','losses','streak'].map(id=>[id,{mode:'off',unit:'count',value:1}]));
const profile={id:'risk',version:1,rules:{...rules,dailyLoss:{mode:'lock',unit:'usd',value:100},dailyProfit:{mode:'warn',unit:'percent',value:2},trades:{mode:'lock',unit:'count',value:5}}};
test('live money-limit preview uses reported net and never grants or enforces trade permissions',()=>{
 const r=liveAdvisoryRisk(profile,account,history,at,30000);
 assert.equal(r.net,-103);assert.equal(r.rows[0].reached,true);assert.equal(r.rows[0].locked,false);
 assert.equal(r.rows[1].limit,null);assert.equal(r.rows[2].value,null);
});
test('unknown, stale, truncated, cross-account, voided and incomplete-cost data fail closed',()=>{
 for(const h of [null,{...history,accountId:8},{...history,truncated:true},{...history,startAt:at-5000},{...history,receivedAt:at-31000},{...history,trades:[{...leg,voided:true}]},{...history,trades:[{...leg,fees:null}]},{...history,trades:[leg,leg]}]){
  assert.equal(liveAdvisoryMetrics(account,h,at,30000).net,null);
 }
 assert.equal(liveAdvisoryMetrics({...account,currencyCode:'SEK'},history,at,30000).net,null);
 assert.equal(liveAdvisoryMetrics(account,{...history,trades:[]},at,30000).net,0);
});
test('manual account strategy draft is independent and resets answers when changing strategy',()=>{
 const a=emptyAdvisory(),b=emptyAdvisory();
 const chosen=updateAdvisory(a,{kind:'strategy',strategy:{id:'s',version:1}});
 assert.equal(chosen.selection.strategy.id,'s');assert.equal(chosen.selection.policy,'fixed');assert.equal(b.selection.strategy,null);
 const next=updateAdvisory({...chosen,selection:{...chosen.selection,answers:[{conditionId:'x',answer:'yes'}]}},{kind:'strategy',strategy:null});
 assert.deepEqual(next.selection.answers,[]);assert.equal(next.selection.strategy,null);
});

test('acknowledged evidence clears only the exact unchanged checklist draft',()=>{
 const start=updateAdvisory(emptyAdvisory(),{kind:'strategy',strategy:{id:'s',version:1}});
 const chosen=updateAdvisory(start,{kind:'answer',id:'a',answer:'yes'});
 const action={kind:'entry-recorded',selection:chosen.selection};
 assert.deepEqual(updateAdvisory(chosen,action).selection.answers,[]);
 const next=updateAdvisory(chosen,{kind:'answer',id:'a',answer:'no'});
 assert.equal(updateAdvisory(next,action),next);
 const reset=updateAdvisory(updateAdvisory(chosen,{kind:'clear'}),{kind:'answer',id:'a',answer:'yes'});
 assert.equal(updateAdvisory(reset,action),reset);
});
