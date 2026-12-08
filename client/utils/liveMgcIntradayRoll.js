// Fixed, sample-supported MGC November map, diagnostic only.
// Compare the last complete native bar before the daily maintenance break
// and the first complete native bar after the known 23:00 UTC cutover.
const specs=[{"side":"old","contractId":"CON.F.US.MGC.Z26","date":"2026-11-24","start":"2026-11-24T21:00:00Z","end":"2026-11-24T22:00:00Z","ticks":289,"tf":"1m","minutes":1,"step":"intraday-mgc-roll-old-1m"},{"side":"old","contractId":"CON.F.US.MGC.Z26","date":"2026-11-24","start":"2026-11-24T21:00:00Z","end":"2026-11-24T22:00:00Z","ticks":289,"tf":"5m","minutes":5,"step":"intraday-mgc-roll-old-5m"},{"side":"old","contractId":"CON.F.US.MGC.Z26","date":"2026-11-24","start":"2026-11-24T21:00:00Z","end":"2026-11-24T22:00:00Z","ticks":289,"tf":"15m","minutes":15,"step":"intraday-mgc-roll-old-15m"},{"side":"old","contractId":"CON.F.US.MGC.Z26","date":"2026-11-24","start":"2026-11-24T21:00:00Z","end":"2026-11-24T22:00:00Z","ticks":289,"tf":"30m","minutes":30,"step":"intraday-mgc-roll-old-30m"},{"side":"old","contractId":"CON.F.US.MGC.Z26","date":"2026-11-24","start":"2026-11-24T21:00:00Z","end":"2026-11-24T22:00:00Z","ticks":289,"tf":"1h","minutes":60,"step":"intraday-mgc-roll-old-1h"},{"side":"new","contractId":"CON.F.US.MGC.G27","date":"2026-11-24","start":"2026-11-24T23:00:00Z","end":"2026-11-25T00:00:00Z","ticks":0,"tf":"1m","minutes":1,"step":"intraday-mgc-roll-new-1m"},{"side":"new","contractId":"CON.F.US.MGC.G27","date":"2026-11-24","start":"2026-11-24T23:00:00Z","end":"2026-11-25T00:00:00Z","ticks":0,"tf":"5m","minutes":5,"step":"intraday-mgc-roll-new-5m"},{"side":"new","contractId":"CON.F.US.MGC.G27","date":"2026-11-24","start":"2026-11-24T23:00:00Z","end":"2026-11-25T00:00:00Z","ticks":0,"tf":"15m","minutes":15,"step":"intraday-mgc-roll-new-15m"},{"side":"new","contractId":"CON.F.US.MGC.G27","date":"2026-11-24","start":"2026-11-24T23:00:00Z","end":"2026-11-25T00:00:00Z","ticks":0,"tf":"30m","minutes":30,"step":"intraday-mgc-roll-new-30m"},{"side":"new","contractId":"CON.F.US.MGC.G27","date":"2026-11-24","start":"2026-11-24T23:00:00Z","end":"2026-11-25T00:00:00Z","ticks":0,"tf":"1h","minutes":60,"step":"intraday-mgc-roll-new-1h"}];
const plan=specs.map(({contractId,step})=>({contractId,step}));
const fields=['open','high','low','close'];
function analyzeMgcIntradayRoll(results){
 const samples=specs.map(s=>{
  const r=results.find(x=>x.contractId===s.contractId&&x.step===s.step);
  const start=Date.parse(s.start),end=Date.parse(s.end),period=s.minutes*60000,expected=(end-start)/period;
  const target=new Date(s.side==='old'?end-period:start).toISOString();
  const out={timeframe:s.tf,side:s.side,time:target,contractId:s.contractId,adjustmentTicks:s.ticks,expectedCount:expected,observedCount:r?.count??0,status:r?.status??'not-requested'};
  if(r?.status!=='returned'||r.limitReached||!Array.isArray(r.bars))return {...out,complete:false,raw:null,adjusted:null};
  const map=new Map();let valid=true;
  for(const b of r.bars){
   const t=Date.parse(b?.time);
   if(!Number.isFinite(t)||t<start||t>=end||t%period||map.has(t)||!fields.every(k=>Number.isFinite(b?.[k])&&Math.abs(b[k]*10-Math.round(b[k]*10))<1e-6&&Number.isSafeInteger(Math.round(b[k]*10)+s.ticks))||!Number.isFinite(b.volume)||b.volume<0||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close,b.high)){valid=false;break;}
   map.set(t,b);
  }
  const complete=valid&&map.size===expected;
  const b=valid?map.get(Date.parse(target)):null;
  const raw=b?{...Object.fromEntries(fields.map(k=>[k,b[k]])),volume:b.volume}:null;
  const adjusted=b?{...Object.fromEntries(fields.map(k=>[k,(Math.round(b[k]*10)+s.ticks)/10])),volume:b.volume}:null;
  const aggregate=complete?(()=>{const rows=[...map.entries()].sort((a,b)=>a[0]-b[0]).map(x=>x[1]);return {open:rows[0].open,high:Math.max(...rows.map(x=>x.high)),low:Math.min(...rows.map(x=>x.low)),close:rows.at(-1).close,volume:rows.reduce((n,x)=>n+x.volume,0)};})():null;
  return {...out,complete,raw,adjusted,hourAggregate:aggregate};
 });
 const comparisons=samples.filter(s=>s.timeframe!=='1h').map(s=>{
  const h=samples.find(x=>x.side===s.side&&x.timeframe==='1h');
  const a=s.hourAggregate,b=h?.hourAggregate;
  return {side:s.side,timeframe:s.timeframe,status:!a||!b?'insufficient-coverage':[...fields,'volume'].every(k=>a[k]===b[k])?'exact':'different',differences:a&&b?Object.fromEntries([...fields,'volume'].map(k=>[k,a[k]-b[k]])):null};
 });
 return {cutover:'2026-11-24T23:00:00.000Z',maintenanceBreak:{start:'2026-11-24T22:00:00.000Z',end:'2026-11-24T23:00:00.000Z'},samples,comparisons,chartActivation:false,limitations:['Conditional on the existing sample-supported November roll map; not proof of minute-chart parity.','No filling of missing slots or history before provider coverage.']};
}
module.exports={plan,analyzeMgcIntradayRoll};
