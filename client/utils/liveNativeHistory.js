// Completed native history and minute-derived live tail never overlap.
// Intraday UTC alignment is validated at the provider boundary. Daily and
// custom session alignment are deliberately not inferred from minute bars.
// Daily uses provider-native snapshots, including the forming candle.
const {aggregateCandles}=require('./historicalReplay');
const {holidayCandidate,verifiedHolidaySplit}=require('./liveHolidaySessions');
const STEPS=Object.freeze({'1m':60,'2m':120,'3m':180,'5m':300,'10m':600,'15m':900,'30m':1800,'1h':3600,'2h':7200,'4h':14400});
const MAX_BARS=20000,MAX_SERIES=24,MAX_PENDING=2,DAILY_REFRESH=60000;
const supportsLiveHistory=tf=>tf==='1d'||Object.hasOwn(STEPS,tf);
const sameBar=(a,b)=>a&&b&&['time','open','high','low','close','volume'].every(k=>a[k]===b[k]);
function createLiveNativeHistory(readPage,changed,now=Date.now,scenarioFor=()=>null,diagnostics=null){
 const entries=new Map();
 function entry(symbol,tf){
  const key=JSON.stringify([symbol,tf]);let e=entries.get(key);
  if(e){entries.delete(key);entries.set(key,e);return e;}
  e={prefix:[],minute:null,version:0,composedVersion:-1,bars:[],pending:null,attempted:false,exhausted:false,error:null,retryAt:0,dailyReceivedAt:null,dailyRefreshAt:0,pendingKind:null,holiday:null,projection:null};
  entries.set(key,e);
  while(entries.size>MAX_SERIES){const old=[...entries].find(([k,v])=>k!==key&&!v.pending);if(!old)break;entries.delete(old[0]);}
  return e;
 }
 function compose(symbol,tf,minutes){
  if(tf==='1d'){
   const e=entry(symbol,tf),scenario=scenarioFor(symbol),candidate=holidayCandidate(scenario,e.prefix);
   if(!candidate||e.holiday?.native!==candidate||!e.holiday.split)return e.prefix;
   if(e.projection?.prefix===e.prefix&&e.projection.holiday===e.holiday)return e.projection.bars;
   const bars=e.prefix.flatMap(b=>b===candidate?e.holiday.split:[b]).slice(-MAX_BARS);
   e.projection={prefix:e.prefix,holiday:e.holiday,bars};return bars;
  }
  const step=STEPS[tf];if(!step||!minutes?.length)return null;
  const e=entry(symbol,tf);
  if(e.minute===minutes&&e.composedVersion===e.version)return e.bars;
  const boundary=Math.ceil(minutes[0].time/step)*step;
  // The bounded minute stream eventually drops older candles. Keep the
  // completed buckets already seen, without freezing its old forming bar.
  if(e.minute?.length&&minutes[0].time>e.minute[0].time){
   const oldStart=Math.ceil(e.minute[0].time/step)*step,oldLast=e.minute.at(-1).time;
   const retained=new Map(e.prefix.map(b=>[b.time,b]));
   for(const b of e.bars)if(b.time>=oldStart&&b.time<boundary&&b.time+step<=oldLast&&!retained.has(b.time))retained.set(b.time,b);
   e.prefix=[...retained.values()].sort((a,b)=>a.time-b.time).slice(-MAX_BARS);
   e.version++;
  }
  const recent=tf==='1m'?minutes:aggregateCandles(minutes,tf);
  // Retain the initial approximate first bucket only when native history
  // has not supplied it. Never add overlapping REST and streamed volumes.
  const prefix=e.prefix.filter(b=>b.time<boundary);
  const tail=prefix.length&&prefix.at(-1).time===recent[0]?.time?recent.slice(1):recent;
  const next=[...prefix,...tail].slice(-MAX_BARS);
  const old=new Map(e.bars.map(b=>[b.time,b]));
  e.bars=next.map(b=>sameBar(old.get(b.time),b)?old.get(b.time):b);
  e.minute=minutes;e.composedVersion=e.version;
  return e.bars;
 }
 function dailyPage(symbol,older){
  const e=entry(symbol,'1d');if(e.pending)return e.pending;
  const at=now(),scenario=scenarioFor(symbol),candidate=holidayCandidate(scenario,e.prefix);
  if(!older&&candidate&&e.holiday?.native!==candidate&&[...entries.values()].filter(v=>v.pending).length<MAX_PENDING){
   const attempt={native:candidate,split:null,state:'checking'};e.holiday=attempt;
   const task=Promise.resolve().then(()=>readPage(symbol,'1h',scenario.before)).then(result=>{
    attempt.split=verifiedHolidaySplit(scenario,candidate,result?.bars);attempt.state=attempt.split?'applied':'unverified';return !!attempt.split;
   }).catch(()=>{attempt.state='unverified';return false;}).finally(()=>{e.pending=null;e.pendingKind=null;changed();});
   e.pending=task;e.pendingKind='holiday';changed();return task;
  }
  const mode=!e.attempted?'initial':older?'older':'refresh';
  if(at<e.retryAt||mode==='older'&&(e.exhausted||!e.prefix.length||e.prefix.length>=MAX_BARS)||mode==='refresh'&&at<e.dailyRefreshAt)return Promise.resolve(false);
  if([...entries.values()].filter(v=>v.pending).length>=MAX_PENDING)return Promise.resolve(false);
  const before=mode==='older'?e.prefix[0].time:Math.floor(at/60000)*60;
  if(before<=0)return Promise.resolve(false);
  const finish=diagnostics?.start('native history load',{symbol,timeframe:'1d',mode});
  const task=Promise.resolve().then(()=>readPage(symbol,'1d',before,mode)).then(result=>{
   if(!result||!Array.isArray(result.bars)||result.bars.length>1000||result.bars.some(b=>!Number.isSafeInteger(b.time)||b.time%60||b.time>before||mode==='older'&&b.time===before))throw Error('Invalid daily history page.');
   const merged=new Map(e.prefix.map(b=>[b.time,b]));
   for(const b of result.bars){const old=merged.get(b.time);merged.set(b.time,sameBar(old,b)?old:b);}
   const next=[...merged.values()].sort((a,b)=>a.time-b.time).slice(-MAX_BARS);
   if(next.length!==e.prefix.length||next.some((b,i)=>b!==e.prefix[i]))e.prefix=next;
   e.attempted=true;e.error=null;
   if(mode==='older')e.exhausted=result.bars.length===0;
   else{e.dailyRefreshAt=now()+DAILY_REFRESH;if(result.tailUnavailable!==undefined)e.tailUnavailable=result.tailUnavailable;if(result.bars.length&&!result.tailUnavailable)e.dailyReceivedAt=Number.isFinite(result.receivedAt)?result.receivedAt:now();if(mode==='initial'&&!result.bars.length)e.error='No daily candles returned.';}
   e.missingDays=result.missingDays;
   finish?.({outcome:'ok',count:result.bars.length,totalBars:e.prefix.length});
   return result.bars.length>0;
  }).catch(error=>{finish?.({outcome:'failed'});e.error=error.message||'Could not load daily history.';e.retryAt=now()+30000;return false;}).finally(()=>{e.pending=null;e.pendingKind=null;changed();});
  e.pending=task;e.pendingKind=mode;changed();return task;
 }
 function page(symbol,tf,minutes,older=false){
  if(tf==='1d')return dailyPage(symbol,older);
  const step=STEPS[tf];if(!step||!minutes?.length)return Promise.resolve(false);
  const e=entry(symbol,tf);if(e.pending)return e.pending;
  if(e.exhausted||now()<e.retryAt||(!older&&(tf==='1m'||e.attempted)))return Promise.resolve(false);
  if([...entries.values()].filter(v=>v.pending).length>=MAX_PENDING)return Promise.resolve(false);
  if(older&&compose(symbol,tf,minutes).length>=MAX_BARS)return Promise.resolve(false);
  const boundary=Math.min(Math.ceil(minutes[0].time/step)*step,Math.floor(now()/1000/step)*step);
  const before=older&&(tf==='1m'||e.attempted)?Math.min(boundary,compose(symbol,tf,minutes)[0]?.time??boundary):boundary;
  if(before<=0)return Promise.resolve(false);
  const finish=diagnostics?.start('native history load',{symbol,timeframe:tf,mode:older?'older':'initial'});
  const task=Promise.resolve().then(()=>readPage(symbol,tf,before)).then(result=>{
   if(!result||!Array.isArray(result.bars)||result.bars.length>1000||result.bars.some(b=>!Number.isSafeInteger(b.time)||b.time%step||b.time>=before))throw Error('Invalid native history page.');
   const merged=new Map(e.prefix.map(b=>[b.time,b]));
   for(const b of result.bars)merged.set(b.time,b);
   e.prefix=[...merged.values()].sort((a,b)=>a.time-b.time).slice(-MAX_BARS);
   e.attempted=true;e.exhausted=result.bars.length===0;e.error=null;e.version++;
   finish?.({outcome:'ok',count:result.bars.length,totalBars:e.prefix.length});
   return result.bars.length>0;
  }).catch(error=>{finish?.({outcome:'failed'});e.error=error.message||'Could not load older candles.';e.retryAt=now()+30000;return false;}).finally(()=>{e.pending=null;changed();});
  e.pending=task;changed();return task;
 }
 return {compose,page,dailyNative:symbol=>entry(symbol,'1d').prefix,status:(symbol,tf)=>{const e=entry(symbol,tf);return {pending:!!e.pending&&!['refresh','holiday'].includes(e.pendingKind),holidayRepair:tf==='1d'&&holidayCandidate(scenarioFor(symbol),e.prefix)===e.holiday?.native?e.holiday?.state??null:null,initialPending:tf!=='1m'&&!e.attempted&&!e.error,error:e.error,exhausted:e.exhausted,receivedAt:e.dailyReceivedAt,missingDays:e.missingDays,tailUnavailable:e.tailUnavailable};}};
}
module.exports={createLiveNativeHistory,STEPS,MAX_BARS,supportsLiveHistory};
