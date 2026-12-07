// Regular weekly schedule only; holidays, expiration and special sessions
// require verified exceptions before this may be used for execution gating.
const supported=new Set(['MNQ','NQ','MES','ES','MGC','GC']);
const chicago=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function regularSession(root,at=Date.now()){
 if(!supported.has(root))return null;
 const parts=Object.fromEntries(chicago.formatToParts(at).map(p=>[p.type,p.value])),day=parts.weekday,m=Number(parts.hour)*60+Number(parts.minute);
 const weekend=day==='Sat'||day==='Fri'&&m>=960||day==='Sun'&&m<1020;
 const maintenance=day!=='Fri'&&day!=='Sat'&&day!=='Sun'&&m>=960&&m<1020;
 if(weekend||maintenance)return {marketOpen:false,tradingOpen:false,label:weekend?'Weekend closure':'Market closed · scheduled break'};
 if(m>=910&&m<960)return {marketOpen:true,tradingOpen:false,label:'Topstep trading closed · market open'};
 if(m>=908&&m<910)return {marketOpen:true,tradingOpen:true,label:'Topstep flattening window'};
 return {marketOpen:true,tradingOpen:true,label:null};
}
function allScheduledClosed(markets,at){
 return markets.length>0&&markets.every(m=>regularSession(m.instrument,at)?.marketOpen===false);
}
module.exports={regularSession,allScheduledClosed};
