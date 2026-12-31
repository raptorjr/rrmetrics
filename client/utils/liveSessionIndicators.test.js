const {test}=require('node:test');const assert=require('node:assert/strict');
const {topstepTradingHours,sessionIndicators,liveSessionIndicators,sessionIndicatorDetails}=require('./liveSessionIndicators');
const {setActiveDisplayPreferences}=require('./dateUtils');
const market={instrument:'MGC'},at=s=>Date.parse('2026-12-07T'+s+'Z');
test('regular exchange and Topstep cutoffs are distinct; matching closed schedules omit duplicate status',()=>{
 const rows=when=>liveSessionIndicators(market,at(when),topstepTradingHours);
 assert.deepEqual(rows('20:00').map(r=>[r.kind,r.state,r.countdown]),[['exchange','open','2h'],['provider','open','1h 10m']]);
 assert.deepEqual(rows('21:08').map(r=>[r.state,r.countdown]),[['open','52m'],['warning','2m']]);
 assert.deepEqual(rows('21:10').map(r=>[r.state,r.countdown]),[['open','50m'],['closed','1h 50m']]);
 assert.deepEqual(rows('22:00').map(r=>[r.kind,r.state,r.countdown]),[['exchange','closed','1h']]);
 assert.equal(liveSessionIndicators(market,at('20:00')).length,1);
 assert.deepEqual(liveSessionIndicators({instrument:'OTHER'},at('20:00'),topstepTradingHours),[]);
});
test('generic providers only get a second icon for a distinct schedule or warning',()=>{
 const now=at('20:00'),schedule={marketOpen:true,exchangeNextAt:now+3600000},provider={name:'Other broker',open:true,nextAt:schedule.exchangeNextAt};
 assert.equal(sessionIndicators(schedule,provider,now).length,1);
 assert.equal(sessionIndicators(schedule,{...provider,nextAt:now+1800000},now)[1].label,'Other broker trading open · scheduled cutoff');
 assert.equal(sessionIndicators(schedule,{...provider,open:false},now)[1].state,'closed');
 assert.equal(sessionIndicators(schedule,{...provider,flattening:true},now)[1].state,'warning');
 assert.equal(sessionIndicators(schedule,{...provider,nextAt:NaN},now).length,1);
});
test('details use shared display preferences across midnight and keep the countdown independent',()=>{
 const now=at('22:00'),row=sessionIndicators({marketOpen:false,exchangeNextAt:now+3600000},null,now)[0];
 try{setActiveDisplayPreferences({timeZone:'Europe/Oslo',dateFormat:'dmy-dot',timeFormat:'24h'});
 assert.match(sessionIndicatorDetails(row),/08\.12\.2026 00:00/);
 assert.match(sessionIndicatorDetails(row),/in 1h/);
 assert.doesNotMatch(sessionIndicatorDetails(row,true),/20\d\d|\d\d:\d\d/);assert.match(sessionIndicatorDetails(row,true),/in 1h/);
 setActiveDisplayPreferences({timeZone:'America/New_York',dateFormat:'ymd-dash',timeFormat:'12h'});
 assert.match(sessionIndicatorDetails(row),/2026-12-07 06:00 PM/i);
 }finally{setActiveDisplayPreferences(null);}
});
