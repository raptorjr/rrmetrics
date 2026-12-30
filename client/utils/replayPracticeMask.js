// Version 1 practice presentation. Original source times/identities are never
// rewritten: day numbering is a label, not a synthetic trading calendar.
const {getInstrumentSpec}=require('./backtestingReplay');
const {formatDateEST,formatTimeEST,getDisplayTimeZone,getTimeFormat}=require('./dateUtils');
const {timeframeSeconds}=require('./historicalReplay');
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
function virtualTime(ms,zone,timeFormat='24h',seconds=true){
  const key=zone+'|'+timeFormat+'|'+seconds;
  let f=clockFormatters.get(key);
  if(!f){f=new Intl.DateTimeFormat(undefined,{timeZone:zone,hour:'2-digit',minute:'2-digit',...(seconds?{second:'2-digit'}:{}),hourCycle:timeFormat==='24h'?'h23':'h12'});clockFormatters.set(key,f);}
  return f.format(ms);
}
function practiceTimeLabel(seconds,session){
  const date=new Date(seconds*1000);
  if(!session?.mask?.hideDates)return formatDateEST(date)+' '+formatTimeEST(date);
  const zone=getDisplayTimeZone();
  return virtualDay(date.getTime(),session.mask?.dayStart??session.startTime,zone)+' · '+virtualTime(date.getTime(),zone,getTimeFormat());
}
function chartDateLabel(ms,zone){
  const key='chart-date|'+zone;
  let f=dateFormatters.get(key);
  if(!f){f=new Intl.DateTimeFormat('en-GB',{timeZone:zone,weekday:'short',day:'2-digit',month:'short',year:'2-digit'});dateFormatters.set(key,f);}
  const p=Object.fromEntries(f.formatToParts(ms).map(part=>[part.type,part.value]));
  return p.weekday+' '+p.day+' '+p.month+" '"+p.year;
}
function chartClockDetail(timeframe){
  const seconds=timeframeSeconds(typeof timeframe==='function'?timeframe():timeframe);
  return {dateOnly:seconds>=86400,seconds:seconds<60};
}
function practiceChartTimeFormatter(session,timeframe){
  if(!session?.mask?.hideDates)return null;
  return (ms,context)=>{
    const setting=context?.timeZone;
    const offset=typeof setting==='number'?setting*60000:0;
    const zone=typeof setting==='number'?'UTC':setting||getDisplayTimeZone();
    // A prop journey account inside a month counts days from the month's start.
    const origin=new Date(Date.parse(session.mask?.dayStart??session.startTime)+offset).toISOString();
    const day=virtualDay(ms+offset,origin,zone);
    if(context?.kind==='crosshair'||context?.kind==='tooltip'){
      const detail=chartClockDetail(timeframe);
      return detail.dateOnly?day:day+' · '+virtualTime(ms+offset,zone,getTimeFormat(),detail.seconds);
    }
    return context?.kind==='time'?virtualTime(ms+offset,zone,getTimeFormat(),false):day;
  };
}
// Shared chart labels use compact weekday dates, with a clock appropriate
// to the displayed interval, not the underlying source resolution.
function replayChartTimeFormatter(session,timeframe){
  const blind=practiceChartTimeFormatter(session,timeframe);
  if(blind)return blind;
  return (ms,context)=>{
    const setting=context?.timeZone,offset=typeof setting==='number'?setting*60000:0;
    const zone=typeof setting==='number'?'UTC':setting||getDisplayTimeZone();
    const date=ms+offset,kind=context?.kind;
    if(kind==='time')return virtualTime(date,zone,getTimeFormat(),false);
    if(kind==='year'||kind==='month'||kind==='day'){
      const opts=kind==='year'?{year:'numeric'}:kind==='month'?{month:'short'}:{day:'numeric'};
      return new Intl.DateTimeFormat(undefined,{timeZone:zone,...opts}).format(date);
    }
    const detail=chartClockDetail(timeframe);
    const label=chartDateLabel(date,zone);
    return detail.dateOnly?label:label+' · '+virtualTime(date,zone,getTimeFormat(),detail.seconds);
  };
}
// A stable positive, tick-aligned translation per contract family and session.
// No scaling, no rounding of underlying prices onto a new grid. Micro and
// full-size versions of the same future share a translation.
function stableHash(text){let hash=2166136261;for(const c of text)hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0;return hash;}
function priceMaskOffset(session,instrument){
  if(!session?.mask?.shiftPrices)return 0;
  const root=String(instrument).toUpperCase(),family=({MNQ:'NQ',MES:'ES',MGC:'GC'})[root]||root;
  const spec=getInstrumentSpec(root);
  // A prop journey seeds by journey and month, so its accounts line up.
  const hash=stableHash('practice-mask-v1|'+(session.mask.seed??session.id)+'|'+family);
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
  return markets.map(m=>{
    // Stable even when new contracts are imported during an account's life.
    const name=!m.sourceSymbol||m.sourceSymbol===m.instrument?m.instrument:m.instrument+' ['+stableHash('practice-symbol-v1|'+session.id+'|'+m.key).toString(36).toUpperCase()+']';
    return {...m,label:name,displaySymbol:name};
  });
}
module.exports={virtualDay,practiceTimeLabel,practiceChartTimeFormatter,replayChartTimeFormatter,priceMaskOffset,practiceBarTransform,practiceMarkets};
