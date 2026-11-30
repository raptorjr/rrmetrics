// Real elapsed time only. No dependency on replay timestamps or playback speed.
const MINUTE=60000, MAX_TICK=5000, MAX_ACTIVE=24*60*MINUTE;
const DEFAULT_SETTINGS=Object.freeze({version:1,enabled:true,focusMinutes:45,breakMinutes:10,longBreakMinutes:20,longEvery:3,idleMinutes:2,snoozeMinutes:5});
const RANGES={focusMinutes:[5,180],breakMinutes:[1,60],longBreakMinutes:[1,120],longEvery:[2,8],idleMinutes:[1,10],snoozeMinutes:[1,30]};
function validateSettings(input){
 if(!input||input.version!==1||typeof input.enabled!=='boolean')return null;
 const result={version:1,enabled:input.enabled};
 for(const [key,[min,max]] of Object.entries(RANGES)){
  const value=input[key];if(!Number.isInteger(value)||value<min||value>max)return null;
  result[key]=value;
 }
 if(result.longBreakMinutes<result.breakMinutes)return null;
 return result;
}
const localDay=now=>{const d=new Date(now);return [d.getFullYear(),d.getMonth()+1,d.getDate()].join('-');};
const fresh=(now,day=localDay(now))=>({version:1,day,lastTick:now,lastInput:now,activeMs:0,cycles:0,idleSince:null,snoozeUntil:0,breakStartedAt:null,breakTargetMs:0,restCredited:false,wasActive:false});
function restoreTimer(value,now,day=localDay(now)){
 if(!value||value.version!==1||value.day!==day||!Number.isFinite(value.lastTick)||value.lastTick>now||
 !Number.isFinite(value.activeMs)||value.activeMs<0||value.activeMs>MAX_ACTIVE||
 !Number.isInteger(value.cycles)||value.cycles<0||value.cycles>8)return fresh(now,day);
 const base=fresh(now,day);
 return {...base,activeMs:value.activeMs,cycles:value.cycles,lastTick:value.lastTick,
  lastInput:Math.min(now,Number.isFinite(value.lastInput)?value.lastInput:value.lastTick),
  idleSince:Number.isFinite(value.idleSince)?Math.min(now,value.idleSince):value.lastTick,
  snoozeUntil:Number.isFinite(value.snoozeUntil)?Math.max(0,Math.min(MAX_ACTIVE,value.snoozeUntil)):0,
  breakStartedAt:Number.isFinite(value.breakStartedAt)?Math.min(now,value.breakStartedAt):null,
  breakTargetMs:Number.isFinite(value.breakTargetMs)?Math.max(0,Math.min(120*MINUTE,value.breakTargetMs)):0,
  restCredited:value.restCredited===true,wasActive:false};
}
const recommendedBreak=(state,settings)=>(state.cycles+1>=settings.longEvery?settings.longBreakMinutes:settings.breakMinutes)*MINUTE;
function creditRest(s,settings){
 if(s.restCredited)return s;
 const completed=s.activeMs>=settings.focusMinutes*MINUTE;
 return {...s,activeMs:0,snoozeUntil:0,cycles:completed?(s.cycles+1>=settings.longEvery?0:s.cycles+1):s.cycles,restCredited:true};
}
function tick(state,settings,{now,day=localDay(now),eligible,playing=false,input=false}){
 if(!settings.enabled)return fresh(now,day);
 let s=state.day!==day||now<state.lastTick?fresh(now,day):{...state};
 const gap=now-s.lastTick;
 if(input)s.lastInput=now;
 if(s.breakStartedAt!==null){
  if(now-s.breakStartedAt>=s.breakTargetMs)s=creditRest(s,settings);
  if(!playing)return {...s,lastTick:now,wasActive:false};
  s=resume(s,settings,now);
 }
 // Background throttling or system sleep is not active time.
 if(gap>MAX_TICK){s.wasActive=false;s.idleSince=s.idleSince??s.lastTick;}
 const engaged=!!eligible&&(playing||now-s.lastInput<settings.idleMinutes*MINUTE);
 if(engaged){
  if(s.idleSince!==null&&now-s.idleSince>=recommendedBreak(s,settings))s=creditRest(s,settings);
  if(s.wasActive&&gap<=MAX_TICK)s.activeMs=Math.min(MAX_ACTIVE,s.activeMs+gap);
  s.idleSince=null;s.restCredited=false;
 }else{
  s.idleSince=s.idleSince??(eligible&&!playing?Math.min(now,s.lastInput):now);
  if(now-s.idleSince>=recommendedBreak(s,settings))s=creditRest(s,settings);
 }
 return {...s,lastTick:now,wasActive:engaged};
}
function beginBreak(s,settings,now){
 return {...s,breakStartedAt:now,breakTargetMs:recommendedBreak(s,settings),restCredited:false,idleSince:now,lastTick:now,wasActive:false};
}
function resume(s,settings,now){
 if(s.breakStartedAt===null)return s;
 if(now-s.breakStartedAt>=s.breakTargetMs)s=creditRest(s,settings);
 else if(s.activeMs>=settings.focusMinutes*MINUTE)s={...s,snoozeUntil:s.activeMs+settings.snoozeMinutes*MINUTE};
 return {...s,breakStartedAt:null,breakTargetMs:0,idleSince:null,lastInput:now,lastTick:now,restCredited:false,wasActive:false};
}
const snooze=(s,settings)=>({...s,snoozeUntil:s.activeMs+settings.snoozeMinutes*MINUTE});
const reminderDue=(s,settings)=>settings.enabled&&s.breakStartedAt===null&&s.activeMs>=settings.focusMinutes*MINUTE&&s.activeMs>=s.snoozeUntil;
const clock=ms=>{const sec=Math.max(0,Math.floor(ms/1000));return String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');};
module.exports={MINUTE,DEFAULT_SETTINGS,RANGES,validateSettings,localDay,fresh,restoreTimer,tick,recommendedBreak,beginBreak,resume,snooze,reminderDue,clock};
