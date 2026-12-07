// Explicit evidence-only experiment. These UTC boundaries represent the
// 17:00 Chicago reopen on these specific November dates, NOT a general
// holiday calendar or a fixed UTC offset for other months/markets.
const seconds=iso=>Date.parse(iso)/1000;
const THANKSGIVING_2026=Object.freeze({
 contractId:'CON.F.US.MGC.G27',
 nativeTime:seconds('2026-11-27T00:00:00Z'),
 before:seconds('2026-11-28T00:00:00Z'),
 sessions:Object.freeze([
  Object.freeze({date:'2026-11-26',start:seconds('2026-11-25T23:00:00Z'),end:seconds('2026-11-26T23:00:00Z')}),
  Object.freeze({date:'2026-11-27',start:seconds('2026-11-26T23:00:00Z'),end:seconds('2026-11-27T23:00:00Z')}),
 ])
});
const FIELDS=['open','high','low','close','volume'];
const prices=FIELDS.slice(0,4);
const valid=b=>!!b&&Number.isSafeInteger(b.time)&&FIELDS.every(k=>Number.isFinite(b[k]))&&b.volume>=0&&b.high>=Math.max(b.open,b.close,b.low)&&b.low<=Math.min(b.open,b.close,b.high);
const pick=b=>Object.fromEntries(['time',...FIELDS].map(k=>[k,b[k]]));
const iso=t=>new Date(t*1000).toISOString();
function aggregate(rows){
 if(!rows.length)return null;
 return {open:rows[0].open,high:Math.max(...rows.map(b=>b.high)),low:Math.min(...rows.map(b=>b.low)),close:rows.at(-1).close,volume:rows.reduce((sum,b)=>sum+b.volume,0)};
}
function analyzeHolidaySessions(scenario,native,hourly,receivedAt){
 if(!valid(native)||native.time!==scenario.nativeTime||!Array.isArray(hourly)||hourly.length>1000)throw Error('Invalid holiday evidence.');
 const first=scenario.sessions[0].start,last=scenario.sessions.at(-1).end;
 const rows=hourly.filter(b=>b?.time>=first&&b.time<last).sort((a,b)=>a.time-b.time);
 if(rows.some((b,i)=>!valid(b)||b.time%3600!==0||i>0&&rows[i-1].time===b.time))throw Error('Invalid hourly evidence.');
 const sessions=scenario.sessions.map(s=>{
  const selected=rows.filter(b=>b.time>=s.start&&b.time<s.end);
  return {date:s.date,startUtc:iso(s.start),endUtcExclusive:iso(s.end),hours:selected.length,firstUtc:selected.length?iso(selected[0].time):null,lastUtc:selected.length?iso(selected.at(-1).time):null,candle:aggregate(selected),hourly:selected.map(pick)};
 });
 const combined=aggregate(rows),differentFields=combined?FIELDS.filter(k=>combined[k]!==native[k]):FIELDS.slice();
 const bothPresent=sessions.every(s=>s.hours>0);
 return {version:1,contractId:scenario.contractId,nativeTimeUtc:iso(native.time),native:pick(native),receivedAt:Number.isFinite(receivedAt)?receivedAt:null,sessions,combined,bothPresent,priceMatch:bothPresent&&prices.every(k=>!differentFields.includes(k)),volumeMatch:bothPresent&&!differentFields.includes('volume'),differentFields,note:'Candidate session candles from hourly history only. Equality does not prove each split matches TopstepX; missing or differently aligned source bars may invalidate reconstruction. No chart data was changed.'};
}
module.exports={THANKSGIVING_2026,analyzeHolidaySessions};
