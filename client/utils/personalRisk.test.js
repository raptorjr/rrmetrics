const {test}=require('node:test');
const assert=require('node:assert/strict');
const {RULES,evaluateRisk,overrideRisk,increasesExposure,riskMetrics}=require('./personalRisk');
const {replayTradingDay}=require('./replayDailyStats');
const ts=s=>Date.parse(s)/1000;
const time=ts('2026-01-05T15:00:00Z'),next=ts('2026-01-05T23:00:00Z');
const session={startingBalance:10000};
const trade=(i,pnl,t=time)=>({id:'replay-'+i,pnl,entryTime:t-60,exitTime:t,direction:'long',quantity:1,fills:[{kind:'entry',direction:'long',quantity:1,price:100,time:t-60},{kind:'exit',direction:'short',quantity:1,price:100+pnl/20,time:t}]});
const profile=(rules={},version=1)=>({id:'test',version,rules:Object.fromEntries(RULES.map(([id])=>[id,rules[id]??{mode:'off',value:1,unit:'count'}]))});
test('unrestricted never creates events; warning informs without locking; monetary threshold includes equality',()=>{
 const closed=[trade(1,-200)];
 assert.deepEqual(evaluateRisk(profile(),session,closed,null,'NQ',time,[]).rows,[]);
 const p=profile({dailyLoss:{mode:'warn',value:2,unit:'percent'}});
 const r=evaluateRisk(p,session,closed,null,'NQ',time,[]);
 assert.equal(r.rows[0].limit,200);assert.equal(r.rows[0].value,200);
 assert.equal(r.rows[0].triggered,true);assert.equal(r.rows[0].locked,false);
 assert.equal(r.events.length,1);assert.equal(r.events[0].tradeCount,1);
 assert.equal(evaluateRisk(p,session,closed,null,'NQ',time,r.events).events.length,1);
});
test('personal lockout latches until explicit override or next simulated trading day',()=>{
 const p=profile({dailyLoss:{mode:'lock',value:200,unit:'usd'},trades:{mode:'lock',value:3,unit:'count'}});
 let closed=[trade(1,-250)];let r=evaluateRisk(p,session,closed,null,'NQ',time,[]);
 assert.equal(r.rows[0].locked,true);
 closed=[...closed,trade(2,100,time+60)];
 r=evaluateRisk(p,session,closed,null,'NQ',time+60,r.events);
 assert.equal(r.rows[0].value,150);assert.equal(r.rows[0].locked,true);
 const events=overrideRisk(p,r,time+60,' deliberate ');
 assert.equal(events.at(-1).reason,'deliberate');assert.equal(events.at(-1).tradeCount,2);
 r=evaluateRisk(p,session,closed,null,'NQ',time+60,events);
 assert.equal(r.rows[0].locked,false);assert.equal(r.rows[0].overridden,true);
 closed=[...closed,trade(3,-100,time+120)];
 r=evaluateRisk(p,session,closed,null,'NQ',time+120,r.events);
 assert.equal(r.rows[1].locked,true);
 const tomorrow=evaluateRisk(p,session,closed,null,'NQ',next,r.events);
 assert.equal(tomorrow.rows.every(x=>!x.locked),true);
 assert.equal(tomorrow.events.length,r.events.length);
 assert.equal(tomorrow.rows[0].value,0);
});
test('realized partial exits and daily opening cash use execution evidence',()=>{
 const yesterday=ts('2026-01-02T15:00:00Z'),closed=[trade(1,1000,yesterday)];
 const position={id:'replay-2',direction:'long',quantity:1,entryPrice:100,realizedPnl:-220,entryTime:time-60,fills:[
  {kind:'entry',direction:'long',quantity:2,price:100,time:time-60},{kind:'exit',direction:'short',quantity:1,price:89,time}
 ]};
 const p=profile({dailyLoss:{mode:'lock',value:2,unit:'percent'}});
 const r=evaluateRisk(p,session,closed,position,'NQ',time,[]);
 assert.equal(r.rows[0].limit,220);assert.equal(r.rows[0].value,220);assert.equal(r.rows[0].locked,true);
 assert.equal(r.events[0].positionId,'replay-2');assert.equal(r.events[0].tradeCount,1);
 const later=riskMetrics(session,closed,position,'NQ',replayTradingDay(next));
 assert.equal(later.baseline,10780);assert.equal(later.dailyLoss,0);
});
test('completed round-trip counts, breakeven resets streak and version changes are explicit',()=>{
 const p=profile({streak:{mode:'lock',value:2,unit:'count'}});
 const closed=[trade(1,-50),trade(2,0),trade(3,-50)];
 let r=evaluateRisk(p,session,closed,null,'NQ',time,[]);
 assert.equal(r.rows[0].value,1);assert.equal(r.rows[0].locked,false);
 r=evaluateRisk(p,session,[...closed,trade(4,-50)],null,'NQ',time,r.events);
 assert.equal(r.rows[0].locked,true);
 const p2=profile({streak:{mode:'lock',value:3,unit:'count'}},2);
 assert.equal(evaluateRisk(p2,session,[...closed,trade(4,-50)],null,'NQ',time,r.events).rows[0].locked,false);
 assert.equal(increasesExposure(null,'short'),true);assert.equal(increasesExposure({direction:'long'},'long'),true);assert.equal(increasesExposure({direction:'long'},'short'),false);
});
test('unreconciled multi-day partial P/L is unavailable rather than a fabricated loss',()=>{
 const bad={...trade(1,-500,next),fills:[{kind:'entry',direction:'long',quantity:2,price:100,time:time-60},{kind:'exit',direction:'short',quantity:1,price:99,time},{kind:'exit',direction:'short',quantity:1,price:98,time:next}]};
 const p=profile({dailyLoss:{mode:'lock',value:1,unit:'usd'}});
 const r=evaluateRisk(p,session,[bad],null,'NQ',next,[]);
 assert.equal(r.rows[0].value,null);assert.equal(r.rows[0].locked,false);assert.equal(r.events.length,0);
});

test('risk notices group newly reached rules and never repeat saved triggers',()=>{
 const {riskNotice}=require('./personalRisk');
 const p={rules:{dailyLoss:{mode:'warn',unit:'usd'},trades:{mode:'lock',unit:'count'}}};
 const first={kind:'trigger',rule:'dailyLoss',value:210,limit:200};
 const second={kind:'trigger',rule:'trades',value:5,limit:5};
 const result={events:[first,second]};
 const notice=riskNotice(p,[],result);
 assert.equal(notice.pause,true);
 assert.deepEqual(notice.items.map(r=>r.mode),['warn','lock']);
 assert.equal(riskNotice(p,result.events,result),null);
 assert.equal(riskNotice(p,result.events,result,notice),notice);
 assert.equal(riskNotice({...p,pauseOnRisk:false},[],result).pause,false);
 assert.equal(riskNotice({...p,pauseOnRisk:false},[first],result,notice).pause,true);
});
