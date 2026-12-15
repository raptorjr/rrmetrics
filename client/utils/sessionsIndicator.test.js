const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {sessionsIndicator,customChartPlugins,normalizedSessions,sessionWindow,sessionRegions,sessionLegendLabel}=require('./sessionsIndicator');
const ts=s=>Date.parse(s),hour=3600000;
const session=(params={},zone='UTC')=>normalizedSessions({asiaEnabled:false,londonEnabled:false,newYorkEnabled:false,custom1Enabled:true,...params},zone)[0];
function vp(times,offset=0,width=times.length*20){
 return {data:times.map(time=>({time})),chartRect:{x:10,y:15,width,height:200},visibleRange:{from:Math.max(0,offset/20),to:times.length-1},barWidth:16,barSpacing:4,offset};
}
test('native descriptor exposes presets and independent custom inputs, style plots and visibility-compatible metadata',()=>{
 const d=sessionsIndicator.descriptor;
 assert.equal(d.id,'rr-sessions');assert.equal(d.category.label,'Custom Indicators');
 assert.deepEqual(normalizedSessions().map(s=>s.name),['Asia','London','New York']);
 assert.equal(d.inputs.custom3Zone,undefined);assert.equal(d.inputs.custom3Name.kind,'text');
 assert.equal(d.inputs.asiaName,undefined);assert.equal(d.inputs.londonName,undefined);assert.equal(d.inputs.newYorkName,undefined);
 assert.equal(d.plots.length,12);assert.equal(d.defaultStyle.colors.length,12);
 assert.equal(customChartPlugins[0].plugin,sessionsIndicator);
 assert.deepEqual(normalizedSessions({asiaEnabled:false,londonEnabled:false,newYorkEnabled:false,custom1Enabled:true,custom1Start:'invalid'}),[]);
 assert.equal(normalizedSessions({asiaName:'renamed',asiaZone:'not/a-zone'})[0].name,'Asia');
 assert.equal(sessionLegendLabel({opacity:30,asiaName:'renamed',londonEnabled:false,newYorkEnabled:false,custom1Enabled:true,custom1Name:'Opening range'}),'Sessions · Asia, Opening range');
 assert.equal(sessionLegendLabel({asiaEnabled:false,londonEnabled:false,newYorkEnabled:false}),'Sessions · None');
});
test('sessions follow the selected display zone including overnight, DST and fixed offsets',()=>{
 const ny=normalizedSessions({},'America/New_York').find(s=>s.key==='newYork'),london=normalizedSessions({},'Europe/London').find(s=>s.key==='london');
 const day=s=>ts(s+'T00:00:00Z');
 assert.equal(sessionWindow(ny,day('2026-03-06')).start,ts('2026-03-06T14:30:00Z'));
 assert.equal(sessionWindow(ny,day('2026-03-09')).start,ts('2026-03-09T13:30:00Z'));
 assert.equal(sessionWindow(london,day('2026-03-09')).start,ts('2026-03-09T08:00:00Z'));
 assert.equal(sessionWindow(london,day('2026-03-30')).start,ts('2026-03-30T07:00:00Z'));
 const night=session({custom1Start:'18:00',custom1End:'02:00'},'America/New_York');
 assert.deepEqual(sessionWindow(night,day('2026-01-05')),{start:ts('2026-01-05T23:00:00Z'),end:ts('2026-01-06T07:00:00Z')});
 const fall=session({custom1Start:'01:15',custom1End:'01:45'},'America/New_York');
 assert.deepEqual(sessionWindow(fall,day('2026-11-01')),{start:ts('2026-11-01T05:15:00Z'),end:ts('2026-11-01T06:45:00Z')});
 const spring=session({custom1Start:'02:15',custom1End:'04:00'},'America/New_York');
 assert.equal(sessionWindow(spring,day('2026-03-08')).start,ts('2026-03-08T07:15:00Z'));
 assert.equal(sessionWindow(session({},330),day('2026-01-05')).start,ts('2026-01-05T04:00:00Z'));
 assert.ok(normalizedSessions({},'Europe/Stockholm').every(s=>s.zone==='Europe/Stockholm'));
});
test('session edges interpolate inside an hourly bar, clip to chart and never extend past the revealed series',()=>{
 const s=session({custom1Start:'09:30',custom1End:'11:30'});
 const origin=ts('2026-01-05T09:00:00Z'),v=vp([origin,origin+hour,origin+2*hour,origin+3*hour]);
 const [r]=sessionRegions([s],v);
 assert.equal(r.x0,18);assert.equal(r.x1,58);assert.equal(r.startLine,true);assert.equal(r.endLine,true);
 const [active]=sessionRegions([s],vp([origin,origin+hour]));
 assert.equal(active.x1,48);assert.equal(active.endLine,false);
 const [clip]=sessionRegions([s],vp([origin,origin+hour,origin+2*hour,origin+3*hour],20,35));
 assert.equal(clip.x0,10);assert.equal(clip.startLine,false);
 assert.equal(clip.x1,38);
});
test('closed-market gap produces no fictitious shaded session and weekends are configurable',()=>{
 const s=session({custom1Start:'09:00',custom1End:'11:00'});
 const friday=ts('2026-01-02T18:00:00Z'),monday=ts('2026-01-05T12:00:00Z');
 assert.deepEqual(sessionRegions([s],vp([friday,friday+hour,monday,monday+hour])),[]);
 const saturday=ts('2026-01-03T08:00:00Z'),v=vp([saturday,saturday+hour,saturday+2*hour]);
 assert.deepEqual(sessionRegions([s],v),[]);
 assert.equal(sessionRegions([s],v,false).length,1);
});
test('background rectangles, clear vertical lines and measured top labels use native style controls without price data',()=>{
 const origin=ts('2026-01-05T09:00:00Z'),v=vp(Array.from({length:5},(_,i)=>origin+i*hour));
 const out=sessionsIndicator.calculate([],{params:{asiaEnabled:false,londonEnabled:false,newYorkEnabled:false,custom1Enabled:true,custom1Start:'09:30',custom1End:'12:00',opacity:12}});
 assert.equal(out.values.size,0);
 const style={...sessionsIndicator.descriptor.defaultStyle,plots:{custom1Boundary:{lineStyle:'dashed'}}};
 const [r]=sessionsIndicator.backgroundRects(out,v,style,{displayTimeZone:'UTC'});
 assert.deepEqual(r,{x:18,y:15,width:50,height:200,color:style.colors[6],alpha:.12});
 const calls=[];
 const ctx=new Proxy({measureText:()=>({width:20})},{get:(target,key)=>target[key]??((...args)=>calls.push([key,...args])),set:(target,key,value)=>{target[key]=value;return true;}});
 sessionsIndicator.render(ctx,out,v,style,{displayTimeZone:'UTC',legendBottom:65});
 assert.ok(calls.some(c=>c[0]==='setLineDash'&&c[1].join(',')==='6,4'));
 assert.ok(calls.some(c=>c[0]==='moveTo'&&c[1]===18&&c[2]===15));
 assert.ok(calls.some(c=>c[0]==='lineTo'&&c[2]===215));
 assert.ok(calls.some(c=>c[0]==='fillText'&&c[1]==='Custom 1'&&c[3]===71));
 calls.length=0;
 sessionsIndicator.render(ctx,out,v,style,{displayTimeZone:'UTC',legendBottom:95});
 assert.ok(calls.some(c=>c[0]==='fillText'&&c[3]===101));
 calls.length=0;
 sessionsIndicator.render(ctx,out,v,style,{displayTimeZone:'UTC',legendBottom:210});
 assert.ok(!calls.some(c=>c[0]==='fillText'));
 assert.deepEqual(sessionsIndicator.backgroundRects(out,v,{...style,plots:{custom1Background:{visible:false}}},{displayTimeZone:'UTC'}),[]);
 assert.equal(sessionsIndicator.update([],{},out),out);
 const grid=fs.readFileSync(path.join(__dirname,'../components/pages/ReplayTradeCanvasGrid.jsx'),'utf8');
 assert.ok(grid.includes('widget: {\n        plugins:liveMode?[...customChartPlugins,')&&grid.includes(']:customChartPlugins,'));
});

test('changing display zone immediately moves the same saved session, without changing settings',()=>{
 const origin=ts('2026-01-05T07:00:00Z'),v=vp(Array.from({length:10},(_,i)=>origin+i*hour));
 const out=sessionsIndicator.calculate([],{params:{asiaEnabled:false,londonEnabled:false,newYorkEnabled:false,custom1Enabled:true,custom1Start:'10:00',custom1End:'12:00',custom1Zone:'Asia/Tokyo'}});
 const style=sessionsIndicator.descriptor.defaultStyle;
 const rect=zone=>sessionsIndicator.backgroundRects(out,v,style,{displayTimeZone:zone})[0];
 assert.equal(rect('UTC').x,68);assert.equal(rect('Europe/Stockholm').x,48);assert.equal(rect(120).x,28);assert.equal(rect('UTC').x,68);
 assert.equal(out.meta.sessions[0].start,600);
});

test('phone session labels move beside a folded toggle, not over it; expanded and desktop clearance unchanged',()=>{
 const origin=ts('2026-01-05T09:00:00Z'),out=sessionsIndicator.calculate([],{params:{asiaEnabled:false,londonEnabled:false,newYorkEnabled:false,custom1Enabled:true,custom1Start:'09:30',custom1End:'12:00'}});
 const calls=[];
 const ctx=new Proxy({measureText:()=>({width:20})},{get:(target,key)=>target[key]??((...args)=>calls.push([key,...args])),set:(target,key,value)=>{target[key]=value;return true;}});
 const style=sessionsIndicator.descriptor.defaultStyle;
 const draw=(width,context)=>{
  calls.length=0;
  sessionsIndicator.render(ctx,out,vp(Array.from({length:5},(_,i)=>origin+i*hour),0,width),style,{displayTimeZone:'UTC',...context});
  return calls.find(c=>c[0]==='fillText')?.[3];
 };
 assert.equal(draw(100,{legendBottom:95}),101,'expanded list');
 assert.equal(draw(100,{legendBottom:65,foldedLegend:{top:35,right:20}}),41,'beside collapsed toggle');
 assert.equal(draw(100,{legendBottom:65,foldedLegend:{top:35,right:35}}),71,'overlapping toggle');
 assert.equal(draw(600,{legendBottom:65,foldedLegend:{top:35,right:20}}),71,'desktop unchanged');
 assert.equal(draw(100,{legendBottom:35}),41,'no stack');
});
