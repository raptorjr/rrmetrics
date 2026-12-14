// RR Metrics custom indicator. Native TradeCanvas inputs, style, visibility
// and layout persistence; no execution state and no price-derived values.
const {getDisplayTimeZone}=require('./dateUtils');
const DAY=86400000,MINUTE=60000,MAX_DAYS=3660;
const SLOTS=[
 {key:'asia',title:'Asia',enabled:true,name:'Asia',start:'09:00',end:'15:00',color:'#648cdb'},
 {key:'london',title:'London',enabled:true,name:'London',start:'08:00',end:'16:30',color:'#c59b50'},
 {key:'newYork',title:'New York',enabled:true,name:'New York',start:'09:30',end:'16:00',color:'#22a58c'},
 {key:'custom1',title:'Custom 1',enabled:false,name:'Custom 1',start:'09:30',end:'10:00',color:'#a78bfa'},
 {key:'custom2',title:'Custom 2',enabled:false,name:'Custom 2',start:'08:00',end:'09:00',color:'#e38b62'},
 {key:'custom3',title:'Custom 3',enabled:false,name:'Custom 3',start:'18:00',end:'00:00',color:'#72b6c8'},
];
const defaults={opacity:10,showLabels:true,weekdaysOnly:true};
const inputs={opacity:{kind:'number',label:'Background opacity (%)',min:0,max:50,step:1},showLabels:{kind:'boolean',label:'Show session labels'},weekdaysOnly:{kind:'boolean',label:'Weekdays only (session start date)'}};
const plots=[],colors=[];
for(const s of SLOTS){
 for(const [suffix,kind,label] of [['Enabled','boolean','enabled'],['Name','text','name'],['Start','text','start (chart time, HH:MM)'],['End','text','end (chart time, HH:MM)']]){
  if(suffix==='Name'&&!s.key.startsWith('custom'))continue;
  defaults[s.key+suffix]=s[suffix.toLowerCase()];
  inputs[s.key+suffix]={kind,label:s.title+' '+label};
 }
 plots.push({key:s.key+'Background',title:s.title+' background',color:colors.length,kind:'dots'});
 colors.push(s.color);
 plots.push({key:s.key+'Boundary',title:s.title+' boundaries',color:colors.length,kind:'line'});
 colors.push(s.color);
}
const fmtCache=new Map(),windowCache=new Map();
function boundedSet(cache,key,value,limit){if(cache.size>=limit)cache.delete(cache.keys().next().value);cache.set(key,value);return value;}
function formatter(zone){
 if(fmtCache.has(zone))return fmtCache.get(zone);
 try{return boundedSet(fmtCache,zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}),64);}
 catch{return null;}
}
function localParts(ms,fmt){
 const p={};for(const part of fmt.formatToParts(ms))p[part.type]=part.value;
 return {day:Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day)),minute:Number(p.hour)*60+Number(p.minute)};
}
function minuteOf(text,end=false){
 if(typeof text!=='string'||!/^\d{2}:\d{2}$/.test(text))return null;
 const [h,m]=text.split(':').map(Number);
 return h===24&&m===0&&end?1440:h<24&&m<60?h*60+m:null;
}
function normalizedSessions(params={},zone='UTC'){
 const p={...defaults,...params};
 return SLOTS.flatMap((s,i)=>{
  if(p[s.key+'Enabled']!==true)return [];
  const name=s.key.startsWith('custom')?(String(p[s.key+'Name']||s.title).trim().slice(0,40)||s.title):s.title;
  const start=minuteOf(p[s.key+'Start']),end=minuteOf(p[s.key+'End'],true);
  if(start==null||end==null||start===end)return [];
  return [{key:s.key,name,start,end,zone,colorIndex:i*2}];
 });
}
// A wall time can have two instants on an autumn clock change, or none
// on a spring change. Choose the earlier start / later end; a missing
// wall time moves forward by the clock gap, never by a fixed UTC offset.
function wallTime(day,minute,fmt,later){
 const target=day+minute*MINUTE;
 const offsets=new Set();
 for(const delta of [-36*60*MINUTE,0,36*60*MINUTE]){
  const t=target+delta,p=localParts(t,fmt);
  offsets.add(p.day+p.minute*MINUTE-t);
 }
 const candidates=[...offsets].map(o=>target-o).map(t=>{const p=localParts(t,fmt);return {t,wall:p.day+p.minute*MINUTE};});
 const exact=candidates.filter(c=>c.wall===target).map(c=>c.t).sort((a,b)=>a-b);
 if(exact.length)return later?exact.at(-1):exact[0];
 return candidates.filter(c=>c.wall>target).sort((a,b)=>a.wall-b.wall||a.t-b.t)[0]?.t??target;
}
function sessionWindow(session,day){
 const key=[session.zone,session.start,session.end,day].join('|');
 if(windowCache.has(key))return windowCache.get(key);
 const offset=typeof session.zone==='number'?session.zone:null;
 const fmt=offset==null?formatter(session.zone):null;
 const resolve=(d,m,later)=>offset==null?wallTime(d,m,fmt,later):d+(m-offset)*MINUTE;
 const start=resolve(day,session.start,false);
 const end=resolve(day+(session.end<session.start?DAY:0),session.end,true);
 return boundedSet(windowCache,key,{start,end},8192);
}
function inferStep(data,from,to){
 let step=Infinity;
 // Take the smallest positive interval in a small local sample, not the
 // gap between sessions. RR Metrics sends millisecond time-based OHLC bars.
 for(const anchor of [from,to,Math.floor((from+to)/2)]){
  for(let i=Math.max(1,anchor-32);i<=Math.min(data.length-1,anchor+32);i++){
   const d=data[i].time-data[i-1].time;if(d>0&&d<step)step=d;
  }
 }
 return Number.isFinite(step)?step:0;
}
function lowerBound(data,time){
 let lo=0,hi=data.length;
 while(lo<hi){const mid=(lo+hi)>>>1;if(data[mid].time<time)lo=mid+1;else hi=mid;}
 return lo;
}
// Time maps to the LEFT edge of its containing bar, with fractional
// placement inside the known bar interval. Closed-market gaps collapse
// to the same edge rather than producing a fictitious candle or session.
function sessionRegions(sessions,viewport,weekdaysOnly=true){
 const data=viewport.data,rect=viewport.chartRect;
 if(!data||data.length<2||!rect||rect.width<=0||rect.height<=0)return [];
 const from=Math.max(0,Math.floor(viewport.visibleRange.from)-1),to=Math.min(data.length-1,Math.ceil(viewport.visibleRange.to)+1);
 if(from>to)return [];
 const unit=viewport.barWidth+viewport.barSpacing,step=inferStep(data,from,to);
 if(!(unit>0)||!(step>0)||step>=DAY)return [];
 const first=data[0].time,last=data.at(-1).time+step;
 const low=data[from].time,high=Math.min(last,data[to].time+step);
 const edge=i=>rect.x+i*unit-viewport.offset-viewport.barSpacing/2;
 const timeX=t=>{
  const i=lowerBound(data,t);
  if(i===0)return edge(0);
  if(i<data.length&&data[i].time===t)return edge(i);
  const j=i-1;
  return edge(j)+Math.min(1,Math.max(0,(t-data[j].time)/step))*unit;
 };
 const out=[];
 for(const session of sessions){
  const offset=typeof session.zone==='number'?session.zone:null;
  const fmt=offset==null?formatter(session.zone):null;
  if(offset==null&&!fmt)continue;
  const dayAt=t=>offset==null?localParts(t,fmt).day:Math.floor((t+offset*MINUTE)/DAY)*DAY;
  const begin=dayAt(low)-DAY,finish=dayAt(high);
  // Don't generate years of offscreen calendar windows on extreme zoom.
  if((finish-begin)/DAY>MAX_DAYS)continue;
  for(let day=begin;day<=finish;day+=DAY){
   const weekday=new Date(day).getUTCDay();if(weekdaysOnly&&(weekday===0||weekday===6))continue;
   const {start,end}=sessionWindow(session,day);
   if(end<=low||start>=high||end<=start)continue;
   const startX=timeX(Math.max(first,start)),endX=timeX(Math.min(last,end));
   const x0=Math.max(rect.x,startX),x1=Math.min(rect.x+rect.width,endX);
   if(x1<=x0)continue;
   out.push({session,x0,x1,startX,endX,startLine:start>=first&&startX>=rect.x&&startX<=rect.x+rect.width,endLine:end<=last&&endX>=rect.x&&endX<=rect.x+rect.width});
  }
 }
 return out;
}
const cachedRegions=new WeakMap();
function regions(output,viewport,context){
 // RR's chart formatter falls back to the profile display preference when
 // the chart's zone is unset. Explicit IANA and fixed offsets take priority.
 const zone=context?.displayTimeZone??getDisplayTimeZone();
 const old=cachedRegions.get(output),data=viewport.data,r=viewport.chartRect;
 const key=[typeof zone,zone,viewport.visibleRange.from,viewport.visibleRange.to,viewport.offset,viewport.barWidth,viewport.barSpacing,r.x,r.y,r.width,r.height,data?.length,data?.[0]?.time,data?.at(-1)?.time].join('|');
 if(old?.key===key&&old.data===data)return old.regions;
 const next=sessionRegions(output.meta.sessions.map(s=>({...s,zone})),viewport,output.meta.weekdaysOnly);
 cachedRegions.set(output,{key,data,regions:next});return next;
}
const plotVisible=(style,key)=>style.plots?.[key]?.visible!==false;
const plotColor=(style,index)=>style.colors?.[index]??colors[index];
function sessionLegendLabel(params){
 const p={...defaults,...params};
 const names=SLOTS.filter(s=>p[s.key+'Enabled']===true).map(s=>s.key.startsWith('custom')?(String(p[s.key+'Name']||s.title).trim().slice(0,40)||s.title):s.title);
 return 'Sessions · '+(names.length?names.join(', '):'None');
}
const sessionsIndicator={
 descriptor:{id:'rr-sessions',name:'Sessions',shortName:'Sessions',placement:'overlay',category:{id:'rr-custom',label:'Custom Indicators'},readsExchangeTimeZone:true,legendLabel:sessionLegendLabel,
  defaultConfig:defaults,inputs,plots,defaultStyle:{colors,lineWidths:[1],opacity:1}},
 calculate(_data,config){
  const p={...defaults,...config.params},opacity=Number(p.opacity);
  return {values:new Map(),meta:{sessions:normalizedSessions(p),opacity:Number.isFinite(opacity)?Math.max(0,Math.min(50,opacity))/100:0.1,showLabels:p.showLabels===true,weekdaysOnly:p.weekdaysOnly===true}};
 },
 // The schedule is independent of every price and of newly arriving bars.
 // The geometry below reads only the currently revealed viewport series.
 update(_data,_config,previous){return previous;},
 backgroundRects(output,viewport,style,context){
  const {y,height}=viewport.chartRect;
  if(!output.meta.opacity)return [];
  return regions(output,viewport,context).filter(r=>plotVisible(style,r.session.key+'Background')).map(r=>({x:r.x0,y,width:r.x1-r.x0,height,color:plotColor(style,r.session.colorIndex),alpha:output.meta.opacity}));
 },
 render(ctx,output,viewport,style,context){
  const {y,height}=viewport.chartRect,all=regions(output,viewport,context);
  if(!all.length)return;
  ctx.save();
  ctx.lineWidth=Math.max(1,Math.min(4,style.lineWidths?.[0]??1));
  for(const r of all){
   const key=r.session.key+'Boundary';
   if(!plotVisible(style,key))continue;
   const dash=style.plots?.[key]?.lineStyle;
   ctx.setLineDash(dash==='dashed'?[6,4]:dash==='dotted'?[1,3]:[]);
   ctx.strokeStyle=plotColor(style,r.session.colorIndex+1);ctx.globalAlpha=0.85;
   ctx.beginPath();
   if(r.startLine){ctx.moveTo(r.startX,y);ctx.lineTo(r.startX,y+height);}
   if(r.endLine){ctx.moveTo(r.endX,y);ctx.lineTo(r.endX,y+height);}
   ctx.stroke();
  }
  if(output.meta.showLabels){
   ctx.globalAlpha=1;ctx.font='11px sans-serif';ctx.textAlign='center';ctx.textBaseline='top';
   const fullTop=Math.max(y,Number.isFinite(context?.legendBottom)?context.legendBottom:y)+6;
   const folded=viewport.chartRect.width<=480?context?.foldedLegend:null;
   const occupied=[[],[],[]];
   for(const r of [...all].sort((a,b)=>a.x0-b.x0||a.x1-b.x1)){
    if(!plotVisible(style,r.session.key+'Background')&&!plotVisible(style,r.session.key+'Boundary'))continue;
    const w=ctx.measureText(r.session.name).width+8;if(r.x1-r.x0<w)continue;
    const x=(r.x0+r.x1)/2,lo=x-w/2,hi=x+w/2;
    // Only use the higher baseline when the complete label clears the folded toggle.
    // Keep the measured expanded clearance, and avoid collisions between staggered labels.
    const top=folded&&Number.isFinite(folded.right)&&Number.isFinite(folded.top)&&lo>=folded.right+4?Math.max(y,folded.top)+6:fullTop;
    let row=-1;
    for(let i=0;i<occupied.length;i++){
     const ty=top+i*14;
     if(ty+12>y+height)continue;
     if(occupied.flat().some(b=>lo<b.hi&&hi>b.lo&&ty<b.y+14&&ty+14>b.y))continue;
     row=i;break;
    }
    if(row<0)continue;
    const ty=top+row*14;
    occupied[row].push({lo,hi,y:ty});ctx.fillStyle=plotColor(style,r.session.colorIndex+1);
    ctx.fillText(r.session.name,x,ty);
   }
  }
  ctx.restore();
 },
};
const customChartPlugins=[{kind:'indicator',plugin:sessionsIndicator}];
module.exports={sessionsIndicator,customChartPlugins,normalizedSessions,sessionWindow,sessionRegions,sessionLegendLabel};
