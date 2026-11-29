// Version 1 practice presentation. Original source times/identities are never
// rewritten: day numbering is a label, not a synthetic trading calendar.
const {getInstrumentSpec}=require('./backtestingReplay');
const {formatDateEST,formatTimeEST,getDisplayTimeZone,getTimeFormat}=require('./dateUtils');
const DAY=86400000;
const dateFormatters=new Map(),clockFormatters=new Map();
function civilDay(ms,zone){
  const key=String(zone||'UTC');
  let f=dateFormatters.get(key);
  if(!f){f=new Intl.DateTimeFormat('en-CA',{timeZone:key,year:'numeric',month:'numeric',day:'numeric',weekday:'short'});dateFormatters.set(key,f);}
  const p=Object.fromEntries(f.formatToParts(ms).map(x=>[x.type,x.value]));
  return {day:Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day))/DAY,weekday:p.weekday};
}
function virtualDay(ms,start,zone){
  const at=civilDay(ms,zone),begin=civilDay(Date.parse(start),zone);
  return 'Day '+String(at.day-begin.day+1).padStart(2,'0')+' · '+at.weekday;
}
function virtualTime(ms,zone,timeFormat='24h'){
  const key=zone+'|'+timeFormat;
  let f=clockFormatters.get(key);
  if(!f){f=new Intl.DateTimeFormat(undefined,{timeZone:zone,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:timeFormat==='24h'?'h23':'h12'});clockFormatters.set(key,f);}
  return f.format(ms);
}
function practiceTimeLabel(seconds,session){
  const date=new Date(seconds*1000);
  if(!session?.mask?.hideDates)return formatDateEST(date)+' '+formatTimeEST(date);
  const zone=getDisplayTimeZone();
  return virtualDay(date.getTime(),session.startTime,zone)+' · '+virtualTime(date.getTime(),zone,getTimeFormat());
}
function practiceChartTimeFormatter(session){
  if(!session?.mask?.hideDates)return null;
  return (ms,context)=>{
    const setting=context?.timeZone;
    const offset=typeof setting==='number'?setting*60000:0;
    const zone=typeof setting==='number'?'UTC':setting||Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
    const origin=new Date(Date.parse(session.startTime)+offset).toISOString();
    const day=virtualDay(ms+offset,origin,zone);
    if(context?.kind==='crosshair'||context?.kind==='tooltip')return day+' · '+virtualTime(ms+offset,zone,getTimeFormat());
    return context?.kind==='time'?virtualTime(ms+offset,zone,getTimeFormat()):day;
  };
}
// A stable positive, tick-aligned translation per contract family and session.
// No scaling, no rounding of underlying prices onto a new grid. Micro and
// full-size versions of the same future share a translation.
function priceMaskOffset(session,instrument){
  if(!session?.mask?.shiftPrices)return 0;
  const root=String(instrument).toUpperCase(),family=({MNQ:'NQ',MES:'ES',MGC:'GC'})[root]||root;
  const spec=getInstrumentSpec(root);
  let hash=2166136261;
  for(const c of 'practice-mask-v1|'+session.id+'|'+family){hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0;}
  const ticks=Math.max(1,Math.round((.20+.60*(hash/4294967296))*spec.basePrice/spec.tickSize));
  return Number((ticks*spec.tickSize).toFixed(spec.decimals));
}
function practiceBarTransform(session,instrument){
  const offset=priceMaskOffset(session,instrument);
  if(!offset)return null;
  // Preserve normal decimal futures ticks without introducing binary rounding noise.
  const shift=value=>Number((value+offset).toPrecision(15));
  return bar=>({...bar,open:shift(bar.open),high:shift(bar.high),low:shift(bar.low),close:shift(bar.close)});
}
// Keep catalogue keys and exact contract source IDs for queries/checkpoints;
// only human-facing symbol names and descriptions are replaced.
function practiceMarkets(markets,session){
  if(!session?.mask?.hideDates)return markets;
  const groups=new Map();
  for(const m of markets){const list=groups.get(m.instrument)||[];list.push(m);groups.set(m.instrument,list);}
  return markets.map(m=>{
    const peers=groups.get(m.instrument).slice().sort((a,b)=>a.key.localeCompare(b.key));
    const name=peers.length===1?m.instrument:m.instrument+' '+String.fromCharCode(65+peers.findIndex(p=>p.key===m.key));
    return {...m,label:name,displaySymbol:name};
  });
}
module.exports={virtualDay,practiceTimeLabel,practiceChartTimeFormatter,priceMaskOffset,practiceBarTransform,practiceMarkets};
