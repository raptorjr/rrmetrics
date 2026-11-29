// Inactive histories are optional, limited to two exact chart series. Active
// chart data is never truncated by this setting. Cache entries cannot be reused
// at a replay clock before the data they contain.
function createReplayChartCache(toMs,limit=2){
  let floor='auto',entries=[];
  const allowed=tf=>floor!=='auto'&&toMs(tf)>0&&toMs(tf)>=toMs(floor);
  const matches=(a,b)=>a.identity===b.identity&&a.tf===b.tf&&a.zone===b.zone;
  return {
    configure(value){floor=value;entries=entries.filter(e=>allowed(e.tf)).slice(-limit);},
    remember(state,bars){
      if(!state?.progress||state.loading||state.failed||!allowed(state.tf)||!bars.length||bars[bars.length-1].time!==state.progress.last?.time)return;
      entries=entries.filter(e=>!matches(e,state));
      entries.push({identity:state.identity,tf:state.tf,zone:state.zone,progress:{...state.progress,last:{...state.progress.last}},bars:bars.map(bar=>({...bar}))});
      entries=entries.slice(-limit);
    },
    take(key,replayTime){
      const n=entries.findIndex(e=>matches(e,key));
      if(n<0)return null;
      const [entry]=entries.splice(n,1);
      return allowed(entry.tf)&&entry.progress.through<=replayTime?entry:null;
    },
    clear(){entries=[];},
    get size(){return entries.length;}
  };
}
module.exports={createReplayChartCache};
