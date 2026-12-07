// Profile-scoped visual layouts, independent of account state and the
// connection credentials. Exact symbols only; no drawings carried across
// expired or unavailable contracts.
function compatibleLiveLayout(layout,markets){
 if(!layout?.cells?.length)return null;
 const allowed=new Set(markets.map(m=>m.displaySymbol));
 if(layout.cells.some(c=>!allowed.has(c.symbol)))return null;
 return layout;
}
// Restore exact saved symbols only. Never silently choose a different
// delivery for a saved layout whose contract is no longer available.
function selectLiveStartupMarket(markets,layout){
 const saved=compatibleLiveLayout(layout,markets);
 const first=saved?.cells[0]?.symbol;
 return markets.find(m=>m.displaySymbol===first)||markets.find(m=>m.instrument==='MNQ'&&m.contract.activeContract)||markets.find(m=>m.contract.activeContract)||markets[0];
}
async function loadLiveWorkspaceLayout(request,kind,signal){
 const r=await request('/api/backtesting/live-layout/'+kind,{signal}),d=await r.json();
 if(!r.ok)throw Error(d.error||'Could not load Live layout.');
 return d.layout??null;
}
async function saveLiveWorkspaceLayout(request,kind,layout){
 const r=await request('/api/backtesting/live-layout/'+kind,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(layout)}),d=await r.json();
 if(!r.ok)throw Error(d.error||'Could not save Live layout.');
 return d.layout;
}
// Only write changed visual state; never treat an unsuccessful write as saved.
function createLiveLayoutSaver(write){
 let last=null,pending=null;
 return {
  seed(value){last=value?JSON.stringify(value):null;},
  async save(value){
   if(!value)return false;
   const fingerprint=JSON.stringify(value);
   if(pending){await pending;return this.save(value);}
   if(fingerprint===last)return true;
   const task=Promise.resolve().then(()=>write(value)).then(()=>{last=fingerprint;return true;});
   pending=task;
   try{return await task;}finally{if(pending===task)pending=null;}
  }
 };
}
module.exports={compatibleLiveLayout,selectLiveStartupMarket,loadLiveWorkspaceLayout,saveLiveWorkspaceLayout,createLiveLayoutSaver};
