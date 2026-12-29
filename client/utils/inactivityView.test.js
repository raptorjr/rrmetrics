const test=require('node:test');
const assert=require('node:assert/strict');
const {inactivityChoices,inactivityStatusText,inactivityWarnings,watchedAccounts,unwatchedAccounts,parseInactivity,inactivityRule}=require('./inactivityView');
const a=(state,daysLeft,more={})=>({key:'k'+state,name:'Main XFA',enabled:true,state,daysLeft,limitDays:30,warnDays:7,...more});
test('days left appear only from a few days before the first warning',()=>{
 assert.equal(inactivityStatusText(a('ok',20)),'');
 assert.equal(inactivityStatusText(a('soon',10)),'10 days left');
 assert.equal(inactivityStatusText(a('warn',7)),'7 days left');
 assert.equal(inactivityStatusText(a('last',1)),'Last day');
 assert.equal(inactivityStatusText(a('passed',0)),'Limit passed');
 assert.equal(inactivityStatusText(a('closed',null)),'Closed by provider');
 assert.equal(inactivityStatusText(a('unknown',null)),'No trades yet');
 assert.equal(inactivityRule(a('ok',20)),'Trade at least every 30 days · warn 7 days before');
});
test('warnings show while one is due, for watched accounts only',()=>{
 const list=[a('warn',6),a('last',1,{name:'Second'}),a('soon',9),a('warn',5,{enabled:false,key:'off'})];
 assert.deepEqual(inactivityWarnings(list).map(w=>w.text),['Main XFA: 6 days left to trade.','Second: trade today to keep this account.']);
 assert.equal(watchedAccounts(list).length,3);assert.deepEqual(unwatchedAccounts(list).map(x=>x.key),['off']);
});
test('limits are whole days with the warning first',()=>{
 assert.deepEqual(parseInactivity('30','7'),{limitDays:30,warnDays:7});
 for(const [l,w] of [['30','30'],['7.5','2'],['','7'],['0','1'],['400','7'],['30','61']])assert.equal(parseInactivity(l,w),null);
});
test('accounts to add are grouped by provider, without TradeZella history',()=>{
 const {providerLabel}=require('./providerLabel');
 const list=[a('off',null,{key:'projectx::c::2',name:'PRAC-2',provider:'projectx',enabled:false}),a('off',null,{key:'generic-csv::x',name:'Apex 1',provider:'apex',enabled:false}),
  a('off',null,{key:'tradezella::Old',name:'Old',provider:'tradezella',enabled:false}),a('off',null,{key:'projectx::c::1',name:'Combine',provider:'projectx',enabled:false}),a('warn',5,{key:'projectx::c::7',provider:'projectx'})];
 assert.deepEqual(inactivityChoices(list,p=>providerLabel(p)).map(g=>[g.provider,g.accounts.map(x=>x.name)]),[['Apex',['Apex 1']],['TopstepX',['Combine','PRAC-2']]]);
 assert.equal(providerLabel('tradezella'),'TradeZella');
 assert.equal(providerLabel('tradovate',{t:{key:'tradovate',label:'Tradovate'}}),'Tradovate');
});
