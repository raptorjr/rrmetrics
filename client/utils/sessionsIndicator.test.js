const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {sessionsIndicator,customChartPlugins,normalizedSessions,sessionWindow,sessionRegions}=require('./sessionsIndicator');
const ts=s=>Date.parse(s),hour=3600000;
const session=(params={})=>normalizedSessions({asiaEnabled:false,londonEnabled:false,newYorkEnabled:false,custom1Enabled:true,...params})[0];
function vp(times,offset=0,width=times.length*20){
 return {data:times.map(time=>({time})),chartRect:{x:10,y:15,width,height:200},visibleRange:{from:Math.max(0,offset/20),to:times.length-1},barWidth:16,barSpacing:4,offset};
}
test('native descriptor exposes presets and independent custom inputs, style plots and visibility-compatible metadata',()=>{
 const d=sessionsIndicator.descriptor;
 assert.equal(d.id,'rr-sessions');assert.equal(d.category.label,'Custom Indicators');
 assert.deepEqual(normalizedSessions().map(s=>s.name),['Asia','London','New York']);
 assert.equal(d.inputs.custom3Zone.kind,'text');
 assert.equal(d.plots.length,12);assert.equal(d.defaultStyle.colors.length,12);
 assert.equal(customChartPlugins[0].plugin,sessionsIndicator);
 assert.deepEqual(normalizedSessions({asiaEnabled:false,londonEnabled:false,newYorkEnabled:false,custom1Enabled:true,custom1Start:'invalid'}),[]);
 assert.deepEqual(normalizedSessions({asiaEnabled:false,londonEnabled:false,newYorkEnabled:false,custom1Enabled:true,custom1Zone:'not/a-zone'}),[]);
});
test('session windows follow US and UK daylight saving independently, including overnight and ambiguous local time',()=>{
 const ny=normalizedSessions().find(s=>s.key==='newYork'),london=normalizedSessions().find(s=>s.key==='london');
 const day=s=>ts(s+'T00:00:00Z');
 assert.equal(sessionWindow(ny,day('2026-03-06')).start,ts('2026-03-06T14:30:00Z'));
 assert.equal(sessionWindow(ny,day('2026-03-09')).start,ts('2026-03-09T13:30:00Z'));
 assert.equal(sessionWindow(london,day('2026-03-09')).start,ts('2026-03-09T08:00:00Z'));
 assert.equal(sessionWindow(london,day('2026-03-30')).start,ts('2026-03-30T07:00:00Z'));
 const night=session({custom1Start:'18:00',custom1End:'02:00'});
 assert.deepEqual(sessionWindow(night,day('2026-01-05')),{start:ts('2026-01-05T23:00:00Z'),end:ts('2026-01-06T07:00:00Z')});
 const fall=session({custom1Start:'01:15',custom1End:'01:45'});
 assert.deepEqual(sessionWindow(fall,day('2026-11-01')),{start:ts('2026-11-01T05:15:00Z'),end:ts('2026-11-01T06:45:00Z')});
 const spring=session({custom1Start:'02:15',custom1End:'04:00'});
 assert.equal(sessionWindow(spring,day('2026-03-08')).start,ts('2026-03-08T07:15:00Z'));
});
test('session edges interpolate inside an hourly bar, clip to chart and never extend past the revealed series',()=>{
 const s=session({custom1Zone:'UTC',custom1Start:'09:30',custom1End:'11:30'});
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
 const s=session({custom1Zone:'UTC',custom1Start:'09:00',custom1End:'11:00'});
 const friday=ts('2026-01-02T18:00:00Z'),monday=ts('2026-01-05T12:00:00Z');
 assert.deepEqual(sessionRegions([s],vp([friday,friday+hour,monday,monday+hour])),[]);
 const saturday=ts('2026-01-03T08:00:00Z'),v=vp([saturday,saturday+hour,saturday+2*hour]);
 assert.deepEqual(sessionRegions([s],v),[]);
 assert.equal(sessionRegions([s],v,false).length,1);
});
test('background rectangles, clear vertical lines and top labels use native style controls without price data',()=>{
 const origin=ts('2026-01-05T09:00:00Z'),v=vp(Array.from({length:5},(_,i)=>origin+i*hour));
 const out=sessionsIndicator.calculate([],{params:{asiaEnabled:false,londonEnabled:false,newYorkEnabled:false,custom1Enabled:true,custom1Zone:'UTC',custom1Start:'09:30',custom1End:'12:00',opacity:12}});
 assert.equal(out.values.size,0);
 const style={...sessionsIndicator.descriptor.defaultStyle,plots:{custom1Boundary:{lineStyle:'dashed'}}};
 const [r]=sessionsIndicator.backgroundRects(out,v,style);
 assert.deepEqual(r,{x:18,y:15,width:50,height:200,color:style.colors[6],alpha:.12});
 const calls=[];
 const ctx=new Proxy({measureText:()=>({width:20})},{get:(target,key)=>target[key]??((...args)=>calls.push([key,...args])),set:(target,key,value)=>{target[key]=value;return true;}});
 sessionsIndicator.render(ctx,out,v,style);
 assert.ok(calls.some(c=>c[0]==='setLineDash'&&c[1].join(',')==='6,4'));
 assert.ok(calls.some(c=>c[0]==='moveTo'&&c[1]===18&&c[2]===15));
 assert.ok(calls.some(c=>c[0]==='lineTo'&&c[2]===215));
 assert.ok(calls.some(c=>c[0]==='fillText'&&c[1]==='Custom 1'&&c[3]===27));
 assert.deepEqual(sessionsIndicator.backgroundRects(out,v,{...style,plots:{custom1Background:{visible:false}}}),[]);
 assert.equal(sessionsIndicator.update([],{},out),out);
 const grid=fs.readFileSync(path.join(__dirname,'../components/pages/ReplayTradeCanvasGrid.jsx'),'utf8');
 assert.ok(grid.includes('widget: {\n        plugins:customChartPlugins,'));
});
