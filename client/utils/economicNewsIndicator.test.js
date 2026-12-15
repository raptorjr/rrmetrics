const {test}=require('node:test'),assert=require('node:assert/strict');
const {monthRanges,newsRange,eventMarks,createEconomicNewsHost,ID,PREFIX}=require('./economicNewsIndicator');
const start=Date.UTC(2026,11,15,13,30),event={id:'one',scheduledMs:start,title:'CPI',currency:'USD',impact:'high',category:'Inflation',actual:'1%'};
test('month requests have bounded non-overlapping UTC ranges',()=>{
 assert.deepEqual(monthRanges(Date.UTC(2026,11,31),Date.UTC(2027,0,2)),[{start:Date.UTC(2026,11,1),end:Date.UTC(2027,0,1)},{start:Date.UTC(2027,0,1),end:Date.UTC(2027,1,1)}]);
 assert.equal(monthRanges(Date.UTC(2026,0,1),Date.UTC(2026,7,1)),null);
});
test('marks use exact event timestamp, shared filters and style; no off-screen event on last bar',()=>{
 const c={getVisibleTimeRange:()=>({from:start-60000,to:start}),getData:()=>[{time:start-60000},{time:start}],isTimeAligned:()=>true};
 const range=newsRange(c,'1m');assert.equal(range.to,start+60000);
 const marks=eventMarks([event,{...event,id:'future',scheduledMs:start+60000}],range);
 assert.equal(marks.length,1);assert.equal(marks[0].time,start);assert.equal(marks[0].id,PREFIX+'one');assert.equal(marks[0].shape,'folder');assert.equal(marks[0].priority,4);assert.equal(marks[0].future,true);assert.match(marks[0].text,/Actual: 1%/);
 assert.equal(eventMarks([event],range,{plots:{high:{visible:false}}}).length,0);
 assert.equal(eventMarks([event],range,{colors:['#ff0000']})[0].color,'#ff0000');
});
test('two active charts share one local read; hidden indicator removes only its own marks',async()=>{
 let shown=true,requests=0,opened=null;
 function chart(){let marks=[{id:'other',time:start,title:'Other'}];return {getVisibleTimeRange:()=>({from:start,to:start}),getData:()=>[{time:start}],isTimeAligned:()=>true,getActiveIndicators:()=>[{id:ID,shown,instanceId:'n'}],getIndicatorStyle:()=>null,getMarks:()=>marks,setMarks:v=>{marks=v;}};}
 const charts=[chart(),chart()],host=createEconomicNewsHost({request:async()=>{requests++;return {ok:true,json:async()=>({events:[event]})};},getWidgets:()=>charts.map(c=>({getChart:()=>c,getTimeframe:()=> '1m'})),onNotice:()=>{},onOpen:v=>{opened=v;}});
 try{
 host.refresh();await new Promise(r=>setImmediate(r));host.refresh();
 assert.equal(requests,1);assert.equal(charts[0].getMarks().length,2);assert.equal(charts[1].getMarks().length,2);
 host.click(charts[0].getMarks());assert.deepEqual(opened,[event]);
 shown=false;host.refresh();assert.deepEqual(charts.map(c=>c.getMarks().map(m=>m.id)),[['other'],['other']]);
 }finally{host.dispose();}
});

test('future chart slots request the relevant upcoming calendar range, including month rollover',()=>{
 const last=Date.UTC(2026,11,31,23,58),future=last+180000;
 const c={getVisibleTimeRange:includeFuture=>{assert.equal(includeFuture,true);return {from:last-60000,to:future};},getData:()=>[{time:last-60000},{time:last}],isTimeAligned:()=>true};
 const range=newsRange(c,'1m');assert.equal(range.to,future+60000);assert.equal(monthRanges(range.from,range.to).length,2);
 const marks=eventMarks([{...event,id:'upcoming',scheduledMs:future,impact:'medium',actual:null},{...event,id:'beyond',scheduledMs:future+60000}],range);
 assert.equal(marks.length,1);assert.equal(marks[0].time,future);assert.equal(marks[0].priority,3);assert.equal(marks[0].shape,'folder');assert.equal(marks[0].future,true);assert.ok(!marks[0].text.includes('Actual:'));
});
