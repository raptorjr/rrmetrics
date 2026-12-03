const {test}=require('node:test');
const assert=require('node:assert/strict');
const {groupReplaySessions,sessionDefaultName,allowedMinutes,closestAllowedTime}=require('./replayAccountPresentation');
test('account grouping preserves stable identity, carried balances and complete totals under filters',()=>{
 const common={accountId:'a',accountName:'First account',accountStartingBalance:25000};
 const first={...common,id:'one',sequence:1,balance:23340,tradeCount:4,winRate:25,status:'completed'};
 const second={...common,id:'two',sequence:2,balance:23540,tradeCount:1,winRate:100,status:'in_progress'};
 const other={...first,id:'three',accountId:'b',sequence:1};
 const groups=groupReplaySessions([second,other,first]);
 assert.equal(groups.length,2);assert.deepEqual(groups[0].sessions,[first,second]);
 assert.equal(groups[0].balance,23540);assert.equal(groups[0].realizedPnl,-1460);
 assert.equal(groups[0].tradeCount,5);assert.equal(groups[0].winRate,40);
 const filtered=groupReplaySessions([second,other,first],'in_progress');
 assert.equal(filtered.length,1);assert.deepEqual(filtered[0].sessions,[second]);assert.equal(filtered[0].tradeCount,5);
 assert.equal(sessionDefaultName(second),'Session 3');assert.equal(sessionDefaultName(null),'Session 1');
});
test('bounded time selection disables invalid minutes and adjusts to an allowed hour',()=>{
 const day='2026-11-02',min=day+'T14:35:00',max=day+'T16:20:00';
 assert.deepEqual(allowedMinutes(day,13,min,max),[]);
 assert.deepEqual(allowedMinutes(day,14,min,max),Array.from({length:25},(_,i)=>i+35));
 assert.deepEqual(allowedMinutes(day,16,min,max),Array.from({length:21},(_,i)=>i));
 assert.equal(closestAllowedTime(day,[14],14,5,min,max),day+'T14:35:00');
 assert.equal(closestAllowedTime(day,[16],16,50,min,max),day+'T16:20:00');
 assert.equal(closestAllowedTime(day,[13],13,0,min,max),null);
 assert.equal(closestAllowedTime(day,[14,15,16],12,0,min,max),day+'T14:35:00');
});

test('practice account play follows lifecycle rather than rounded progress',()=>{
 const {practiceAccountAction,practiceContinuation}=require('./replayAccountPresentation');
 const current={id:'month1',accountId:'a',accountName:'Practice',mode:'practice',status:'in_progress',accountStatus:'active',sealed:false,canContinue:false,progress:100,revision:7};
 assert.equal(practiceAccountAction(current),'resume');
 assert.equal(practiceContinuation(current),null);
 const done={...current,status:'completed',canContinue:true};
 assert.equal(practiceAccountAction(done),'next');
 assert.deepEqual(practiceContinuation(done),{name:'Practice',mode:'practice',accountId:'a',previousSessionId:'month1',previousRevision:7});
 for(const session of [{...done,sealed:true},{...done,accountStatus:'depleted'},{...done,canContinue:false},{...done,mode:'backtest'}]){
  assert.equal(practiceAccountAction(session),null);assert.equal(practiceContinuation(session),null);
 }
 const next={...current,id:'month2',sequence:2,progress:0,revision:0};
 const first={...done,sequence:1,tradeCount:0,winRate:0,accountStartingBalance:50000,balance:50000};
 const second={...next,tradeCount:0,winRate:0,accountStartingBalance:50000,balance:50000};
 const group=groupReplaySessions([second,first],'completed')[0];
 assert.equal(group.latest.id,'month2');assert.equal(practiceAccountAction(group.latest),'resume');
});

test('virtual practice accounts collapse by default without changing classic backtests',()=>{
 const {accountIsCollapsed}=require('./replayAccountPresentation');
 const practice={id:'a',latest:{mode:'practice'}},backtest={id:'b',latest:{mode:'backtest'}};
 assert.equal(accountIsCollapsed(practice,{}),true);
 assert.equal(accountIsCollapsed(practice,{a:false}),false);
 assert.equal(accountIsCollapsed(backtest,{}),false);
 assert.equal(accountIsCollapsed(backtest,{b:true}),true);
});


test('account win rate uses exact wins and decisive counts across periods including breakevens',()=>{
 const base={accountId:'a',accountName:'A',accountStartingBalance:10000,balance:10000,status:'completed'};
 const first={...base,id:'one',sequence:1,tradeCount:4,winningTradeCount:1,decisiveTradeCount:2,winRate:50};
 const second={...base,id:'two',sequence:2,tradeCount:3,winningTradeCount:2,decisiveTradeCount:2,winRate:100};
 const third={...base,id:'three',sequence:3,tradeCount:3,winningTradeCount:0,decisiveTradeCount:0,winRate:0};
 const [group]=groupReplaySessions([third,first,second]);
 assert.equal(group.tradeCount,10);assert.equal(group.winRate,75);
});
