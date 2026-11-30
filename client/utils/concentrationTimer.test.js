const {test}=require('node:test');
const assert=require('node:assert/strict');
const {MINUTE,DEFAULT_SETTINGS,validateSettings,fresh,restoreTimer,tick,recommendedBreak,beginBreak,resume,snooze,reminderDue}=require('./concentrationTimer');
const day='2026-11-30';
const cfg={...DEFAULT_SETTINGS,focusMinutes:5};
const step=(s,now,opts={},settings=cfg)=>tick(s,settings,{now,day,eligible:true,playing:true,...opts});
function advance(s,seconds,opts={},settings=cfg){
 for(let i=0;i<seconds;i++)s=step(s,s.lastTick+1000,opts,settings);
 return s;
}
test('visible playback accumulates real elapsed time and reminders snooze in active time',()=>{
 let s=step(fresh(0,day),0);
 s=advance(s,300);assert.equal(s.activeMs,5*MINUTE);assert.equal(reminderDue(s,cfg),true);
 s=snooze(s,cfg);assert.equal(reminderDue(s,cfg),false);
 s=advance(s,60,{eligible:false});assert.equal(s.activeMs,5*MINUTE);
 s=step(s,s.lastTick);s=advance(s,299);assert.equal(reminderDue(s,cfg),false);
 s=advance(s,1);assert.equal(reminderDue(s,cfg),true);
});
test('paused chart analysis counts until idle threshold, a short absence does not erase concentration',()=>{
 let s=step(fresh(0,day),0,{playing:false,input:true});
 s=advance(s,60,{playing:false});assert.equal(s.activeMs,MINUTE);
 s=advance(s,60,{playing:false});assert.equal(s.activeMs,119000);assert.equal(s.wasActive,false);
 s=advance(s,120,{playing:false});assert.equal(s.activeMs,119000);
 s=step(s,s.lastTick,{playing:false,input:true});assert.equal(s.wasActive,true);assert.equal(s.activeMs,119000);
 s=advance(s,60,{playing:false});assert.equal(s.activeMs,179000);
});
test('qualifying inferred absence resets the interval; background playback does not count',()=>{
 let s=step(fresh(0,day),0);s=advance(s,300);
 s=step(s,s.lastTick,{eligible:false});s=advance(s,599,{eligible:false});assert.equal(s.activeMs,5*MINUTE);
 s=step(s,s.lastTick+1000,{eligible:false});assert.equal(s.activeMs,0);assert.equal(s.cycles,1);
 s=advance(s,600,{eligible:false});assert.equal(s.cycles,1);
 s=step(s,s.lastTick,{eligible:true});s=advance(s,1);assert.equal(s.activeMs,1000);
});
test('three completed intervals recommend a longer third break and manual breaks never force a lockout',()=>{
 let s=step(fresh(0,day),0);
 for(let i=0;i<3;i++){
  s=advance(s,300);assert.equal(reminderDue(s,cfg),true);
  const target=(i===2?20:10)*MINUTE;
  assert.equal(recommendedBreak(s,cfg),target);
  s=beginBreak(s,cfg,s.lastTick);assert.equal(s.breakTargetMs,target);assert.equal(reminderDue(s,cfg),false);
  s=step(s,s.lastTick+target-1,{playing:false});assert.equal(s.activeMs,5*MINUTE);
  s=step(s,s.lastTick+1,{playing:false});assert.equal(s.activeMs,0);
  assert.notEqual(s.breakStartedAt,null);
  s=resume(s,cfg,s.lastTick);assert.equal(s.breakStartedAt,null);
  assert.equal(s.cycles,(i+1)%3);s=step(s,s.lastTick);
 }
 s=advance(s,300);s=beginBreak(s,cfg,s.lastTick);
 const early=resume(s,cfg,s.lastTick+60*1000);assert.equal(early.activeMs,5*MINUTE);assert.equal(early.breakStartedAt,null);assert.equal(reminderDue(early,cfg),false);
});
test('switching accounts restores tab state; sleep is not active time; next local day resets',()=>{
 let s=step(fresh(0,day),0);s=advance(s,120);
 const now=s.lastTick+3000;
 s=restoreTimer(s,now,day);s=step(s,now);assert.equal(s.activeMs,120000);
 s=step(s,now+30000);assert.equal(s.activeMs,120000); // suspended tab or device sleep
 s=step(s,s.lastTick+11*MINUTE);assert.equal(s.activeMs,0);
 s=advance(s,120);
 s=tick(s,cfg,{now:s.lastTick+1000,day:'2026-12-01',eligible:true,playing:true});
 assert.equal(s.activeMs,0);assert.equal(s.cycles,0);
 assert.equal(restoreTimer(s,s.lastTick,'2026-12-02').activeMs,0);
});
test('disabled timer and invalid settings cannot invent observations or retain active time',()=>{
 assert.deepEqual(validateSettings(DEFAULT_SETTINGS),DEFAULT_SETTINGS);
 assert.equal(validateSettings({...DEFAULT_SETTINGS,focusMinutes:0}),null);
 assert.equal(validateSettings({...DEFAULT_SETTINGS,breakMinutes:30,longBreakMinutes:20}),null);
 let s=advance(step(fresh(0,day),0),120);
 s=step(s,s.lastTick+1000,{}, {...cfg,enabled:false});
 assert.equal(s.activeMs,0);assert.equal(s.wasActive,false);assert.equal(reminderDue(s,{...cfg,enabled:false}),false);
});
test('ten minutes since last input is a qualifying paused absence, not twelve',()=>{
 let s=step(fresh(0,day),0);s=advance(s,300);
 s=step(s,s.lastTick,{playing:false,input:true});
 s=advance(s,599,{playing:false});assert.ok(s.activeMs>=5*MINUTE);
 s=advance(s,1,{playing:false});assert.equal(s.activeMs,0);assert.equal(s.cycles,1);
});
