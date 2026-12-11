// Explicit bounded MGC/MNQ investigations, not a general expired-contract API.
import {foregroundProjectXFetch,ProjectXBudgetError} from './ProjectXRequestBudget';
import {MirrorError,providerRetryDelay} from './ProjectXAccountMirror';
const candidates=['Q26','V26','Z26','G27'].map(x=>'CON.F.US.MGC.'+x);
const steps=['contract','1m','5m','1h','1d','roll-overlap','continuous-daily','continuous-hourly','continuous-roll-hourly','continuous-nov-hourly'] as const;
type Step=typeof steps[number];
type Probe={contractId:string;step:Step};
type MnqProbe={contractId:string;step:'contract'|'mnq-daily'|'mnq-june-hourly'|'mnq-september-hourly'|'mnq-march-daily'|'mnq-spring-daily'|'mnq-march-edge-hourly'};
// Fixed regular-session samples; neither arbitrary dates nor arbitrary contracts are accepted.
const intradayWindows:Record<string,{contractId:string;date:string;minutes:number;start?:string;end?:string}>={
 "intraday-mgc-roll-old-1m": {
  "contractId": "CON.F.US.MGC.Z26",
  "date": "2026-11-24",
  "minutes": 1,
  "start": "2026-11-24T21:00:00Z",
  "end": "2026-11-24T22:00:00Z"
 },
 "intraday-mgc-roll-old-5m": {
  "contractId": "CON.F.US.MGC.Z26",
  "date": "2026-11-24",
  "minutes": 5,
  "start": "2026-11-24T21:00:00Z",
  "end": "2026-11-24T22:00:00Z"
 },
 "intraday-mgc-roll-old-15m": {
  "contractId": "CON.F.US.MGC.Z26",
  "date": "2026-11-24",
  "minutes": 15,
  "start": "2026-11-24T21:00:00Z",
  "end": "2026-11-24T22:00:00Z"
 },
 "intraday-mgc-roll-old-30m": {
  "contractId": "CON.F.US.MGC.Z26",
  "date": "2026-11-24",
  "minutes": 30,
  "start": "2026-11-24T21:00:00Z",
  "end": "2026-11-24T22:00:00Z"
 },
 "intraday-mgc-roll-old-1h": {
  "contractId": "CON.F.US.MGC.Z26",
  "date": "2026-11-24",
  "minutes": 60,
  "start": "2026-11-24T21:00:00Z",
  "end": "2026-11-24T22:00:00Z"
 },
 "intraday-mgc-roll-new-1m": {
  "contractId": "CON.F.US.MGC.G27",
  "date": "2026-11-24",
  "minutes": 1,
  "start": "2026-11-24T23:00:00Z",
  "end": "2026-11-25T00:00:00Z"
 },
 "intraday-mgc-roll-new-5m": {
  "contractId": "CON.F.US.MGC.G27",
  "date": "2026-11-24",
  "minutes": 5,
  "start": "2026-11-24T23:00:00Z",
  "end": "2026-11-25T00:00:00Z"
 },
 "intraday-mgc-roll-new-15m": {
  "contractId": "CON.F.US.MGC.G27",
  "date": "2026-11-24",
  "minutes": 15,
  "start": "2026-11-24T23:00:00Z",
  "end": "2026-11-25T00:00:00Z"
 },
 "intraday-mgc-roll-new-30m": {
  "contractId": "CON.F.US.MGC.G27",
  "date": "2026-11-24",
  "minutes": 30,
  "start": "2026-11-24T23:00:00Z",
  "end": "2026-11-25T00:00:00Z"
 },
 "intraday-mgc-roll-new-1h": {
  "contractId": "CON.F.US.MGC.G27",
  "date": "2026-11-24",
  "minutes": 60,
  "start": "2026-11-24T23:00:00Z",
  "end": "2026-11-25T00:00:00Z"
 },
 "intraday-2026-10-08-1m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-10-08",
  "minutes": 1
 },
 "intraday-2026-10-08-5m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-10-08",
  "minutes": 5
 },
 "intraday-2026-10-08-15m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-10-08",
  "minutes": 15
 },
 "intraday-2026-10-08-30m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-10-08",
  "minutes": 30
 },
 "intraday-2026-10-08-1h": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-10-08",
  "minutes": 60
 },
 "intraday-2026-10-23-1m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-10-23",
  "minutes": 1
 },
 "intraday-2026-10-23-5m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-10-23",
  "minutes": 5
 },
 "intraday-2026-10-23-15m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-10-23",
  "minutes": 15
 },
 "intraday-2026-10-23-30m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-10-23",
  "minutes": 30
 },
 "intraday-2026-10-23-1h": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-10-23",
  "minutes": 60
 },
 "intraday-2026-11-06-1m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-11-06",
  "minutes": 1
 },
 "intraday-2026-11-06-5m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-11-06",
  "minutes": 5
 },
 "intraday-2026-11-06-15m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-11-06",
  "minutes": 15
 },
 "intraday-2026-11-06-30m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-11-06",
  "minutes": 30
 },
 "intraday-2026-11-06-1h": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-11-06",
  "minutes": 60
 },
 "intraday-2026-11-09-1m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-11-09",
  "minutes": 1
 },
 "intraday-2026-11-09-5m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-11-09",
  "minutes": 5
 },
 "intraday-2026-11-09-15m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-11-09",
  "minutes": 15
 },
 "intraday-2026-11-09-30m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-11-09",
  "minutes": 30
 },
 "intraday-2026-11-09-1h": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-11-09",
  "minutes": 60
 },
 "intraday-2026-09-15-15m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-09-15",
  "minutes": 15
 },
 "intraday-2026-09-15-30m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-09-15",
  "minutes": 30
 },
 "intraday-2026-11-24-1m": {
  "contractId": "CON.F.US.MGC.Z26",
  "date": "2026-11-24",
  "minutes": 1
 },
 "intraday-2026-11-24-5m": {
  "contractId": "CON.F.US.MGC.Z26",
  "date": "2026-11-24",
  "minutes": 5
 },
 "intraday-2026-11-24-1h": {
  "contractId": "CON.F.US.MGC.Z26",
  "date": "2026-11-24",
  "minutes": 60
 },
 "intraday-2026-11-25-1m": {
  "contractId": "CON.F.US.MGC.G27",
  "date": "2026-11-25",
  "minutes": 1
 },
 "intraday-2026-11-25-5m": {
  "contractId": "CON.F.US.MGC.G27",
  "date": "2026-11-25",
  "minutes": 5
 },
 "intraday-2026-11-25-1h": {
  "contractId": "CON.F.US.MGC.G27",
  "date": "2026-11-25",
  "minutes": 60
 },
 "intraday-2026-09-14-1m": {
  "contractId": "CON.F.US.MNQ.U26",
  "date": "2026-09-14",
  "minutes": 1
 },
 "intraday-2026-09-14-5m": {
  "contractId": "CON.F.US.MNQ.U26",
  "date": "2026-09-14",
  "minutes": 5
 },
 "intraday-2026-09-14-1h": {
  "contractId": "CON.F.US.MNQ.U26",
  "date": "2026-09-14",
  "minutes": 60
 },
 "intraday-2026-09-15-1m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-09-15",
  "minutes": 1
 },
 "intraday-2026-09-15-5m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-09-15",
  "minutes": 5
 },
 "intraday-2026-09-15-1h": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-09-15",
  "minutes": 60
 },
 "intraday-2026-12-07-1m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-12-07",
  "minutes": 1
 },
 "intraday-2026-12-07-5m": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-12-07",
  "minutes": 5
 },
 "intraday-2026-12-07-1h": {
  "contractId": "CON.F.US.MNQ.Z26",
  "date": "2026-12-07",
  "minutes": 60
 }
};
type IntradayProbe={contractId:string;step:string};
export function validIntradayHistoricalProbe(v:unknown):v is IntradayProbe{
 return object(v)&&typeof v.step==='string'&&Object.hasOwn(intradayWindows,v.step)&&v.contractId===intradayWindows[v.step].contractId;
}
export async function readIntradayHistoricalProbe(token:string,probe:IntradayProbe,signal:AbortSignal,fetcher:typeof fetch=foregroundProjectXFetch){
 if(!validIntradayHistoricalProbe(probe))throw Error('Invalid intraday diagnostic step.');
 return readFixedHistoricalProbe(token,probe,signal,fetcher);
}
const mnqCandidates=['H26','M26','U26','Z26','H27'].map(x=>'CON.F.US.MNQ.'+x);
const hourlyWindows:Record<string,[string,string]>={
 'CON.F.US.MGC.Q26':['2026-06-14T22:00:00Z','2026-06-17T21:00:00Z'],
 'CON.F.US.MGC.Z26':['2026-08-09T22:00:00Z','2026-08-12T21:00:00Z'],
 'CON.F.US.MGC.G27':['2026-11-25T23:00:00Z','2026-11-30T22:00:00Z']
};
const rollWindows:Record<string,[string,string]>={
 'CON.F.US.MGC.Q26':['2026-07-28T20:00:00Z','2026-07-30T22:00:00Z'],
 'CON.F.US.MGC.Z26':['2026-07-28T20:00:00Z','2026-07-30T22:00:00Z']
};
// Separate November overlap step: the middle delivery participates in both.

type Row=Record<string,unknown>;
type Bar={time:string;open:number;high:number;low:number;close:number;volume:number};
const target=[4375.7,4480,4371.4,4419.6];
const sessionStart=Date.parse('2026-06-14T22:00:00Z'),sessionEnd=Date.parse('2026-06-15T21:00:00Z');
const dailyStart=Date.parse('2026-06-01T00:00:00Z'),dailyEnd=Date.parse('2026-12-01T00:00:00Z');
const object=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
export function validMgcHistoricalProbe(v:unknown):v is Probe{
 return object(v)&&typeof v.contractId==='string'&&candidates.includes(v.contractId)&&steps.includes(v.step as Step)&&(!['roll-overlap','continuous-daily','continuous-hourly','continuous-roll-hourly','continuous-nov-hourly'].includes(String(v.step))||v.contractId!=='CON.F.US.MGC.V26')&&(v.step!=='continuous-roll-hourly'||Object.hasOwn(rollWindows,v.contractId))&&(v.step!=='continuous-nov-hourly'||['CON.F.US.MGC.Z26','CON.F.US.MGC.G27'].includes(v.contractId));
}
export function validMnqHistoricalProbe(v:unknown):v is MnqProbe{
 return object(v)&&typeof v.contractId==='string'&&mnqCandidates.includes(v.contractId)&&(v.step==='contract'||v.step==='mnq-daily'&&!v.contractId.endsWith('.H26')||['mnq-march-daily','mnq-spring-daily','mnq-march-edge-hourly'].includes(String(v.step))&&['CON.F.US.MNQ.H26','CON.F.US.MNQ.M26'].includes(v.contractId)||v.step==='mnq-june-hourly'&&['CON.F.US.MNQ.M26','CON.F.US.MNQ.U26'].includes(v.contractId)||v.step==='mnq-september-hourly'&&['CON.F.US.MNQ.U26','CON.F.US.MNQ.Z26'].includes(v.contractId));
}
function comparison(bar:Bar){
 const values=[bar.open,bar.high,bar.low,bar.close];
 const differences=values.map((v,i)=>Math.round((v-target[i])*10)/10);
 return {differences,exactOhlc:differences.every(v=>v===0),constantOffset:differences.every(v=>v===differences[0])};
}
function aggregate(bars:Bar[]):Bar|null{
 if(!bars.length)return null;
 return {time:bars[0].time,open:bars[0].open,high:Math.max(...bars.map(b=>b.high)),low:Math.min(...bars.map(b=>b.low)),close:bars[bars.length-1].close,volume:bars.reduce((n,b)=>n+b.volume,0)};
}
export async function readMgcHistoricalProbe(token:string,probe:Probe,signal:AbortSignal,fetcher:typeof fetch=foregroundProjectXFetch){
 if(!validMgcHistoricalProbe(probe))throw Error('Invalid historical diagnostic step.');
 return readFixedHistoricalProbe(token,probe,signal,fetcher);
}
export async function readMnqHistoricalProbe(token:string,probe:MnqProbe,signal:AbortSignal,fetcher:typeof fetch=foregroundProjectXFetch){
 if(!validMnqHistoricalProbe(probe))throw Error('Invalid MNQ historical diagnostic step.');
 return readFixedHistoricalProbe(token,probe,signal,fetcher);
}
async function readFixedHistoricalProbe(token:string,probe:Probe|MnqProbe|IntradayProbe,signal:AbortSignal,fetcher:typeof fetch){
 if(!token)throw new MirrorError(401,'Stored journal session unavailable.');
 const {contractId,step}=probe,metadata=step==='contract',daily=step==='1d'||step==='roll-overlap'||step==='continuous-daily'||step==='mnq-daily'||step==='mnq-march-daily'||step==='mnq-spring-daily';
 const intraday=Object.hasOwn(intradayWindows,step)?intradayWindows[step]:undefined;
 const hourly=intraday?.minutes===60||step==='1h'||step==='continuous-hourly'||step==='continuous-roll-hourly'||step==='continuous-nov-hourly'||step==='mnq-june-hourly'||step==='mnq-september-hourly'||step==='mnq-march-edge-hourly';
 const window=intraday?[intraday.start??intraday.date+'T14:00:00Z',intraday.end??intraday.date+'T16:00:00Z']:step==='mnq-spring-daily'?['2026-02-01T00:00:00Z','2026-04-01T00:00:00Z']:step==='mnq-march-edge-hourly'?['2026-03-12T00:00:00Z','2026-03-18T00:00:00Z']:step==='mnq-march-daily'?['2026-03-01T00:00:00Z','2026-04-01T00:00:00Z']:step==='mnq-june-hourly'?['2026-06-11T00:00:00Z','2026-06-16T22:00:00Z']:step==='mnq-september-hourly'?['2026-09-14T00:00:00Z','2026-09-16T22:00:00Z']:step==='continuous-hourly'?hourlyWindows[contractId]:step==='continuous-roll-hourly'?rollWindows[contractId]:step==='continuous-nov-hourly'?['2026-11-24T21:00:00Z','2026-11-26T00:00:00Z']:null;
 const start=window?Date.parse(window[0]):daily?dailyStart:sessionStart,end=window?Date.parse(window[1]):step==='mnq-daily'?Date.parse('2026-12-08T00:00:00Z'):daily?dailyEnd:sessionEnd;
 const limit=daily?250:1500;
 const body=metadata?{contractId}:{contractId,live:false,startTime:new Date(start).toISOString(),endTime:new Date(end).toISOString(),unit:daily?4:hourly?3:2,unitNumber:intraday&&intraday.minutes!==60?intraday.minutes:step==='5m'?5:1,limit,includePartialBar:false};
 const base={contractId,step};
 const started=performance.now();
 const result=(data:Row):Row=>({...base,...data,durationMs:Math.max(0,Math.round(performance.now()-started))});
 let response:Response;
 try{response=await fetcher('https://api.topstepx.com/api/'+(metadata?'Contract/searchById':'History/retrieveBars'),{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',accept:'text/plain'},body:JSON.stringify(body),signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),redirect:'error'});}
 catch(e){if(e instanceof ProjectXBudgetError)throw e;if(signal.aborted)throw Error('Diagnostic cancelled.');return result({status:'transport-error'});}
 if(response.status===401||response.status===403)throw new MirrorError(401,'Stored journal session rejected.');
 if(response.status===429)throw new MirrorError(429,'Provider rate limit reached.',undefined,providerRetryDelay(response.headers.get('Retry-After')));
 if(!response.ok)return result({status:response.status===404?'http-not-found':'http-error',httpStatus:response.status});
 let data:unknown;try{data=await response.json();}catch{return result({status:'invalid-response'});}
 if(!object(data))return result({status:'invalid-response'});
 if(data.success!==true||data.errorCode!==0)return result({status:'provider-rejected',errorCode:Number.isSafeInteger(data.errorCode)?data.errorCode:null});
 if(metadata){
  if(data.contract==null)return result({status:'empty-contract'});
  const c=data.contract;
  if(!object(c)||c.id!==contractId||typeof c.activeContract!=='boolean')return result({status:'invalid-response'});
  return result({status:'available',activeContract:c.activeContract,name:typeof c.name==='string'&&/^[A-Za-z0-9 ._-]{1,80}$/.test(c.name)?c.name:null,tickSize:finite(c.tickSize)&&c.tickSize>0?c.tickSize:null,tickValue:finite(c.tickValue)&&c.tickValue>0?c.tickValue:null,symbolId:typeof c.symbolId==='string'&&c.symbolId.length<=128?c.symbolId:null});
 }
 if(!Array.isArray(data.bars)||data.bars.length>limit)return result({status:'invalid-response'});
 const rows=new Map<number,Bar>();
 const period=intraday?intraday.minutes*60000:step==='1m'?60000:step==='5m'?300000:3600000;
 for(const r of data.bars){
  if(!object(r))return result({status:'invalid-response'});
  const t=typeof r.t==='string'?Date.parse(r.t):NaN;
  if(!finite(t)||t%60000||!daily&&t%period||t<(daily?start-86400000:start)||t>end||!finite(r.o)||!finite(r.h)||!finite(r.l)||!finite(r.c)||!finite(r.v)||r.v<0||r.h<Math.max(r.o,r.c,r.l)||r.l>Math.min(r.o,r.c,r.h))return result({status:'invalid-response'});
  if(t>=end)continue;
  const bar={time:new Date(t).toISOString(),open:r.o,high:r.h,low:r.l,close:r.c,volume:r.v};
  const old=rows.get(t);
  if(old&&JSON.stringify(old)!==JSON.stringify(bar))return result({status:'invalid-response'});
  rows.set(t,bar);
 }
 const bars=[...rows.entries()].sort((a,b)=>a[0]-b[0]).map(x=>x[1]);
 const common={status:bars.length?'returned':'empty-history',start:body.startTime,end:body.endTime,count:bars.length,rawCount:data.bars.length,limitReached:data.bars.length===limit,first:bars[0]?.time??null,last:bars[bars.length-1]?.time??null};
 if(intraday||step.startsWith('continuous-')||step.startsWith('mnq-'))return result({...common,bars});
 if(step==='roll-overlap'){
  // Fixed completed dates only. Preserve exact provider timestamps, and do
  // not infer a session label or interpolate an absent delivery.
  const overlap=bars.filter(b=>b.time>='2026-07-24'&&b.time<'2026-08-01'||b.time>='2026-11-19'&&b.time<'2026-12-01');
  return result({...common,overlap});
 }
 if(daily){
  // Preserve provider timestamps instead of assuming a trading-date label.
  const june=bars.filter(b=>b.time>='2026-06-12'&&b.time<'2026-06-19').map(b=>({...b,comparison:comparison(b)}));
  return result({...common,june,volumes:bars.map(b=>[b.time,b.volume])});
 }
 const bar=aggregate(bars);
 return result({...common,expectedSessionSlots:(end-start)/period,observedSlots:bars.length,aggregate:bar,comparison:bar?comparison(bar):null});
}
