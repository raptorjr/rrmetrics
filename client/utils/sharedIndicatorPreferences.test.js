const test=require('node:test'),assert=require('node:assert/strict');
const {legacySeeds,rewriteLayout,createSharedIndicatorPreferences}=require('./sharedIndicatorPreferences');
const sessions=(id,opacity,visible=true)=>({id:'rr-sessions',instanceId:id,params:{opacity},style:{colors:['#112233']},intervals:{hours:[1,4]},visible});
const volume=(id,params)=>({id:'rr-volume',instanceId:id,params,style:{},visible:true});
const chart=initial=>{
 let setup=structuredClone(initial);
 return {getIndicatorSetup:()=>structuredClone(setup),getActiveIndicators:()=>setup.map(i=>({...i,descriptor:{defaultConfig:i.params}})),
   applyIndicatorPreferences(id,pref){setup=setup.map(i=>i.instanceId===id?{...i,...pref,params:{...i.params,...pref.params}}:i);},
   change(id,params){setup=setup.map(i=>i.instanceId===id?{...i,params:{...i.params,...params}}:i);}};
};
function harness(charts,initial={}){
 let server=structuredClone(initial),fail=false;
 const writes=[],errors=[];
 const request=async(url,options)=>{
  if(fail)return {ok:false};
  if(!options)return {ok:true,json:async()=>({settings:structuredClone(server)})};
  const key=url.split('/').at(-1),body=JSON.parse(options.body);writes.push({key,...body});
  if(!body.initialize||!Object.hasOwn(server,key))server[key]=body.settings;
  return {ok:true,json:async()=>({settings:server[key]})};
 };
 const manager=createSharedIndicatorPreferences({request,getCharts:()=>charts,onError:e=>errors.push(e)});
 return {manager,writes,errors,fail:v=>{fail=v;},server:()=>server};
}
test('legacy migration is deterministic, and layout rewrites preserve presence, placement and local visibility',()=>{
 const first=sessions('a',10,false),second={...sessions('b',30),pane:'local-pane'};
 const layout={cells:[{chart:{indicators:[first]}},{chart:{indicators:[second,{id:'ema',instanceId:'e'}]}},{chart:{indicators:[]}}]};
 const seed=legacySeeds(layout);
 assert.equal(seed['rr-sessions'].params.opacity,10);
 const result=rewriteLayout(layout,seed);
 assert.equal(result.cells[1].chart.indicators[0].params.opacity,10);
 assert.equal(result.cells[1].chart.indicators[0].pane,'local-pane');
 assert.equal(result.cells[0].chart.indicators[0].visible,false);
 assert.equal(result.cells[1].chart.indicators[1].id,'ema');
 assert.equal(result.cells[2].chart.indicators.length,0);
 assert.equal(layout.cells[1].chart.indicators[0].params.opacity,30);
});
test('existing profile wins, confirmed edit propagates to all instances, new charts and later sessions inherit it',async()=>{
 const a=chart([sessions('a',10,false)]),b=chart([sessions('b',20),volume('v',{height:12})]),c=chart([]);
 const charts=[a,b,c],saved={params:{opacity:55},style:{colors:['#ff0000']},intervals:{minutes:false}};
 const h=harness(charts,{'rr-sessions':saved});
 const layout={cells:[{chart:{indicators:[sessions('old',12)]}}]};
 await h.manager.initialize(layout);
 assert.equal(h.writes.length,0);
 assert.equal(a.getIndicatorSetup()[0].params.opacity,55);
 assert.equal(a.getIndicatorSetup()[0].visible,false);
 assert.deepEqual(b.getIndicatorSetup()[0].intervals,{minutes:false});
 a.change('a',{opacity:25}); // a dialog preview has not been committed.
 assert.equal(b.getIndicatorSetup()[0].params.opacity,55);
 h.manager.commit(a,'a');
 await h.manager.flush();
 assert.equal(b.getIndicatorSetup()[0].params.opacity,25);
 assert.equal(c.getIndicatorSetup().length,0);
 assert.equal(h.server()['rr-sessions'].params.opacity,25);
 const d=chart([sessions('d',3)]);charts.push(d);h.manager.schedule(d);
 await Promise.resolve();
 assert.equal(d.getIndicatorSetup()[0].params.opacity,25);
 const reopened=chart([sessions('reopen',1)]);
 const next=harness([reopened],h.server());await next.manager.initialize(layout);
 assert.equal(reopened.getIndicatorSetup()[0].params.opacity,25);
});
test('volume pane shares common settings without discarding overlay height, save errors can retry',async()=>{
 const overlay=chart([volume('v',{height:18,period:20})]),pane=chart([{...volume('p',{period:7}),id:'rr-volume-pane'}]);
 const h=harness([overlay,pane],{'rr-volume':{params:{height:22,period:30},style:{},intervals:null}});
 await h.manager.initialize();
 assert.equal(pane.getIndicatorSetup()[0].params.height,undefined);
 assert.equal(pane.getIndicatorSetup()[0].params.period,30);
 h.fail(true);pane.change('p',{period:40});h.manager.commit(pane,'p');
 assert.equal(await h.manager.flush(),false);
 assert.equal(overlay.getIndicatorSetup()[0].params.period,40);
 assert.equal(overlay.getIndicatorSetup()[0].params.height,22);
 assert.ok(h.errors.at(-1).includes('not saved'));
 h.fail(false);assert.equal(await h.manager.retry(),true);
 assert.deepEqual(h.server()['rr-volume'].params,{height:22,period:40});
});
test('failed load never seeds or overwrites preferences; retry loads authoritative settings',async()=>{
 const a=chart([sessions('a',10)]),h=harness([a],{'rr-sessions':{params:{opacity:66},style:{},intervals:null}});
 h.fail(true);assert.equal(await h.manager.initialize(),false);
 a.change('a',{opacity:20});h.manager.commit(a,'a');assert.equal(h.writes.length,0);
 h.fail(false);await h.manager.retry();assert.equal(a.getIndicatorSetup()[0].params.opacity,66);
});
