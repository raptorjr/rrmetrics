const {formatDateTimeEST}=require('./dateUtils');
const {timeframeSeconds}=require('./historicalReplay');
const ID='rr-economic-news',PREFIX='rr-news:',DAY=86400000,TTL=60000,MAX_MONTHS=6,MAX_CACHE=12,MAX_MARKS=2000;
const impacts=['high','medium','low','non-economic'];
const colors=['#e8505b','#e38b35','#d2ad35','#8b96a6'];
const economicNewsIndicator={
 descriptor:{id:ID,name:'Economic News',shortName:'Economic News',placement:'overlay',category:{id:'rr-custom',label:'Custom Indicators'},
  independentScale:true,readsExchangeTimeZone:false,defaultConfig:{},inputs:{},plots:impacts.map((key,color)=>({key,title:({'high':'High impact','medium':'Medium impact','low':'Low impact','non-economic':'Non-economic'})[key],color,kind:'dots'})),defaultStyle:{colors,lineWidths:[1],opacity:1}},
 calculate(){return {values:new Map()};},
 update(_data,_config,previous){return previous;},
 render(){}, // Native chart marks own geometry, collision handling and interaction.
};
function monthRanges(from,to){
 if(!Number.isFinite(from)||!Number.isFinite(to)||from>=to)return [];
 const ranges=[];const date=new Date(from);let start=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),1);
 while(start<to&&ranges.length<=MAX_MONTHS){
  const d=new Date(start),end=Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1);
  ranges.push({start,end});start=end;
 }
 return ranges.length>MAX_MONTHS?null:ranges;
}
function newsRange(chart,tf){
 const visible=chart.getVisibleTimeRange(true),bars=chart.getData(),step=timeframeSeconds(tf)*1000;
 if(!visible||!bars.length||!step||!chart.isTimeAligned())return null;
 // Use the library's extrapolated visible slots, not a wall-clock guess.
 // The marker manager clips off-screen marks and maps future slots using
 // exactly the same time scale as existing drawings.
 const from=Math.max(bars[0].time,visible.from-step),to=visible.to+step;
 return Number.isFinite(from)&&Number.isFinite(to)&&from<to?{from,to}:null;
}
function eventMarks(events,range,style={}){
 const rows=events.filter(x=>x.scheduledMs>=range.from&&x.scheduledMs<range.to&&impacts.includes(x.impact)&&style.plots?.[x.impact]?.visible!==false).sort((a,b)=>a.scheduledMs-b.scheduledMs||impacts.indexOf(a.impact)-impacts.indexOf(b.impact)||a.id.localeCompare(b.id));
 return rows.map(event=>{
  const idx=impacts.indexOf(event.impact);
  const text=[formatDateTimeEST(event.scheduledMs),event.impact,event.category,...[['Previous',event.previous],['Forecast',event.forecast],['Actual',event.actual]].filter(([,v])=>v!=null).map(([k,v])=>k+': '+v)].join(' · ');
  return {id:PREFIX+event.id,time:event.scheduledMs,kind:'news',shape:'folder',priority:impacts.length-idx,future:true,title:event.currency+' · '+event.title,text,color:style.colors?.[idx]||colors[idx]};
 });
}
// One bounded cache per Live grid, shared by all charts. Requests read only
// the local calendar endpoint, never the external feed. No replay data access.
function createEconomicNewsHost({request,getWidgets,onNotice,onOpen,now=Date.now}){
 const cache=new Map(),applied=new WeakMap();let disposed=false,timer=null,notices='';
 const report=message=>{if(message!==notices){notices=message;onNotice(message);}};
 function replace(chart,marks){
  const key=JSON.stringify(marks);
  const existing=chart.getMarks();
  const own=existing.filter(m=>m.id.startsWith(PREFIX));
  if(applied.get(chart)===key&&own.length===marks.length&&own.every((m,i)=>m.id===marks[i].id&&m.time===marks[i].time&&m.color===marks[i].color&&m.text===marks[i].text&&m.shape===marks[i].shape&&m.priority===marks[i].priority&&m.future===marks[i].future))return;
  const other=existing.filter(m=>!m.id.startsWith(PREFIX));
  chart.setMarks([...other,...marks.slice(0,Math.max(0,MAX_MARKS-other.length))]);applied.set(chart,key);
 }
 function load(range){
  const key=range.start,old=cache.get(key),at=now();
  if(old?.pending||old&&at<old.next)return;
  const controller=new AbortController(),entry={rows:old?.rows??null,next:at+TTL,pending:true,controller};
  cache.set(key,entry);
  void (async()=>{
   try{
    const r=await request('/api/economic-calendar/events?start='+range.start+'&end='+range.end,{signal:controller.signal});
    if(!r.ok)throw Error('Calendar unavailable');
    const data=await r.json();if(!Array.isArray(data.events))throw Error('Invalid calendar');
    if(disposed||cache.get(key)!==entry)return;
    entry.rows=data.events;entry.error=false;entry.stale=!!data.status?.error||(data.feedEnabled&&(!data.status?.lastSuccess||now()-data.status.lastSuccess>2*3600000));
   }catch{if(!controller.signal.aborted)entry.error=true;}
   finally{entry.pending=false;if(!disposed&&cache.get(key)===entry){entry.next=now()+TTL;schedule();}}
  })();
 }
 function refresh(){
  if(disposed)return;
  const wanted=new Map(),views=[];let message='';
  for(const widget of getWidgets()){
   const chart=widget.getChart(),ind=chart.getActiveIndicators().find(i=>i.id===ID&&i.shown);
   const range=ind&&newsRange(chart,widget.getTimeframe());
   if(!range){replace(chart,[]);continue;}
   const months=monthRanges(range.from,range.to);
   if(!months){replace(chart,[]);message='Economic News: zoom in to view up to six months of events.';continue;}
   views.push({chart,ind,range,months});for(const m of months)wanted.set(m.start,m);
  }
  // Release obsolete in-flight reads; retain a small LRU of completed months.
  for(const [key,entry] of cache)if(!wanted.has(key)&&entry.pending){entry.controller.abort();cache.delete(key);}
  for(const [key,m] of wanted){
   if(cache.has(key)){const entry=cache.get(key);cache.delete(key);cache.set(key,entry);}
   if([...cache.values()].filter(e=>e.pending).length<2)load(m);
  }
  for(const [key] of cache)if(cache.size>MAX_CACHE&&!wanted.has(key))cache.delete(key);
  for(const {chart,ind,range,months} of views){
   const entries=months.map(m=>cache.get(m.start)),rows=entries.flatMap(e=>e?.rows??[]);
   const marks=eventMarks(rows,range,chart.getIndicatorStyle(ind.instanceId)??{});
   const otherCount=chart.getMarks().filter(m=>!m.id.startsWith(PREFIX)).length;
   if(marks.length>MAX_MARKS-otherCount){replace(chart,[]);message='Economic News: zoom in to see all events.';continue;}
   replace(chart,marks);
   if(entries.some(e=>e?.error||e?.stale))message='Economic News: calendar data may be out of date.';
   else if(entries.some(e=>!e?.rows)&&!message)message='Economic News: loading events…';
  }
  report(message);
 }
 function schedule(){if(disposed||timer!==null)return;timer=setTimeout(()=>{timer=null;refresh();},100);}
 function invalidate(){for(const entry of cache.values())entry.next=0;schedule();}
 function click(marks){const ids=new Set(marks.filter(m=>m.id.startsWith(PREFIX)).map(m=>m.id.slice(PREFIX.length)));if(!ids.size)return;const rows=new Map();for(const entry of cache.values())for(const event of entry.rows??[])if(ids.has(event.id))rows.set(event.id,event);if(rows.size)onOpen([...rows.values()].sort((a,b)=>a.scheduledMs-b.scheduledMs));}
 return {schedule,invalidate,click,refresh,dispose(){disposed=true;if(timer!==null)clearTimeout(timer);for(const entry of cache.values())entry.controller.abort();cache.clear();}};
}
module.exports={ID,PREFIX,economicNewsIndicator,monthRanges,newsRange,eventMarks,createEconomicNewsHost};
