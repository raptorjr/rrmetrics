// Profile-scoped visual layouts, independent of account state and the
// connection credentials. Exact symbols only; no drawings carried across
// expired or unavailable contracts.
function compatibleLiveLayout(layout,markets){
 if(!layout?.cells?.length)return null;
 const allowed=new Set(markets.map(m=>m.displaySymbol));
 if(layout.cells.some(c=>!allowed.has(c.symbol)))return null;
 return layout;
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
module.exports={compatibleLiveLayout,loadLiveWorkspaceLayout,saveLiveWorkspaceLayout};
