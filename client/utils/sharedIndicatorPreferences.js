// RR custom indicators have profile-level configuration. Chart membership,
// instance IDs, manual hide/show, order and panes stay in each saved layout.
const URL='/api/backtesting/indicator-preferences';
const keyFor=id=>id==='rr-volume-pane'?'rr-volume':typeof id==='string'&&/^rr-[a-z][a-z0-9-]{0,48}$/.test(id)?id:null;
function paramsFor(id,params,allowed){
  return Object.fromEntries(Object.entries(params??{}).filter(([key])=>
    (id!=='rr-volume-pane'||key!=='height')&&
    (id!=='rr-sessions'||(!key.endsWith('Zone')&&!['asiaName','londonName','newYorkName'].includes(key)))&&
    (!allowed||allowed.includes(key))));
}
function project(ind,prior){
  return {params:{...prior?.params,...paramsFor(ind.id,ind.params)},style:ind.style??{},intervals:ind.intervals??null};
}
function legacySeeds(layout){
  const found={};
  for(const cell of layout?.cells??[])for(const ind of cell.chart?.indicators??[]){
    const key=keyFor(ind.id);
    if(key&&!Object.hasOwn(found,key))found[key]=project(ind);
  }
  return found;
}
function rewriteLayout(layout,settings){
  return {...layout,cells:layout.cells.map(cell=>cell.chart?{...cell,chart:{...cell.chart,
    ...(Array.isArray(cell.chart.indicators)?{indicators:cell.chart.indicators.map(ind=>{
      const pref=settings[keyFor(ind.id)];
      return pref?{...ind,params:{...ind.params,...paramsFor(ind.id,pref.params)},style:pref.style,intervals:pref.intervals??undefined}:ind;
    })}:{}),
  }}:cell)};
}
function createSharedIndicatorPreferences({request,getCharts,onError}){
  let settings={},ready=false,disposed=false,legacy=null,loading=null,writing=null;
  const pending=new Map(),scheduled=new WeakSet();
  const report=message=>{if(!disposed)onError(message);};
  async function put(key,preference,initialize=false){
    const response=await request(URL+'/'+encodeURIComponent(key),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({settings:preference,initialize})});
    if(!response.ok)throw Error('Shared indicator settings could not be saved.');
    return (await response.json()).settings;
  }
  function apply(chart){
    if(!ready||disposed||typeof chart.applyIndicatorPreferences!=='function')return;
    for(const ind of chart.getActiveIndicators()){
      const pref=settings[keyFor(ind.id)];
      if(pref)chart.applyIndicatorPreferences(ind.instanceId,{...pref,
        params:paramsFor(ind.id,pref.params,Object.keys(ind.descriptor.defaultConfig)),intervals:pref.intervals??undefined});
    }
  }
  function applyAll(){for(const chart of getCharts())apply(chart);}
  function schedule(chart){
    if(!ready||disposed||scheduled.has(chart))return;
    scheduled.add(chart);
    queueMicrotask(()=>{scheduled.delete(chart);if(getCharts().includes(chart))apply(chart);});
  }
  function initialize(layout){
    if(disposed)return Promise.resolve(false);
    if(loading)return loading;
    legacy=layout??legacy;
    loading=(async()=>{
      try{
        const response=await request(URL);
        if(!response.ok)throw Error('Load failed');
        const loaded=(await response.json()).settings;
        if(disposed)return false;
        settings={...loaded};
        for(const [key,pref] of Object.entries(legacySeeds(legacy))){
          if(!Object.hasOwn(settings,key))settings[key]=await put(key,pref,true);
          if(disposed)return false;
        }
        ready=true;applyAll();report('');return true;
      }catch{ready=false;report('Could not load shared indicator settings. Retry to synchronize charts.');return false;}
      finally{loading=null;}
    })();
    return loading;
  }
  function flush(){
    if(writing)return writing;
    if(!pending.size)return Promise.resolve(true);
    writing=(async()=>{
      try{
        while(pending.size){
          const [key,pref]=pending.entries().next().value;
          await put(key,pref);
          // A newer confirmed edit may have arrived while this write was in flight.
          if(pending.get(key)===pref)pending.delete(key);
        }
        report('');return true;
      }catch{report('Shared indicator settings were not saved. Retry before leaving.');return false;}
      finally{writing=null;}
    })();
    return writing;
  }
  function commit(chart,instanceId){
    const ind=chart.getIndicatorSetup().find(x=>x.instanceId===instanceId);
    const key=ind&&keyFor(ind.id);
    if(!key||disposed)return;
    if(!ready){report('Shared indicator settings are not loaded. Retry before editing.');return;}
    const pref=project(ind,settings[key]);
    if(JSON.stringify(settings[key])===JSON.stringify(pref))return;
    settings[key]=pref;pending.set(key,pref);applyAll();void flush();
  }
  return {initialize,apply,schedule,commit,flush,retry:()=>ready?flush():initialize(legacy),
    rewrite:layout=>ready?rewriteLayout(layout,settings):layout,
    dispose:()=>{disposed=true;},};
}
module.exports={keyFor,project,legacySeeds,rewriteLayout,createSharedIndicatorPreferences};
