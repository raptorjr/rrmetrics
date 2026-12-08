// Research-only: ordered deliveries and tick metadata are explicit inputs.
const day=86400000;
const delivery=/^(CON\.F\.[A-Z0-9_-]+\.[A-Z0-9_-]+)\.[FGHJKMNQUVXZ]\d{2,4}$/;
const root=id=>typeof id==='string'?delivery.exec(id)?.[1]:undefined;
function dateKey(time){
 if(typeof time!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z)?$/.test(time))return null;
 const d=time.slice(0,10),ms=Date.parse(d);
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===d?ms:null;
}
function ticks(value,size){
 if(!Number.isFinite(value))return null;
 const n=Math.round(value/size);
 return Number.isSafeInteger(n)&&Math.abs(value/size-n)<1e-6?n:null;
}
function adjacent(a,b){
 const f=new Date(a).getUTCDay(),t=new Date(b).getUTCDay();
 // Holidays and missing weekdays require separate calendar evidence.
 return f>=1&&f<=5&&t>=1&&t<=5&&(b-a===day||f===5&&t===1&&b-a===3*day);
}
function analyzeRollCandidates({contractIds,tickSize,symbolId,dailyStep,results}){
 if(!Array.isArray(contractIds)||contractIds.length<2||contractIds.length>64||new Set(contractIds).size!==contractIds.length||!root(contractIds[0])||!contractIds.every(id=>root(id)===root(contractIds[0]))||!Number.isFinite(tickSize)||tickSize<=0||typeof symbolId!=='string'||!symbolId||!Array.isArray(results))throw Error('Invalid candidate analysis inputs.');
 const metadata=new Map(),series=new Map(),invalid=new Set(),seen=new Set();
 for(const r of results){
  if(!r||!contractIds.includes(r.contractId)||!['contract',dailyStep].includes(r.step))continue;
  const key=r.contractId+'/'+r.step;
  if(seen.has(key)){invalid.add(r.contractId);continue;}seen.add(key);
  if(r.step==='contract'&&r.status==='available')metadata.set(r.contractId,r);
  if(r.step===dailyStep&&r.status==='returned'&&!r.limitReached&&Array.isArray(r.bars)&&r.bars.length){
   const rows=new Map();
   for(const b of r.bars){
    const k=dateKey(b?.time);
    if(k===null||rows.has(k)||!Number.isFinite(b.close)||!Number.isFinite(b.volume)||b.volume<0){invalid.add(r.contractId);break;}
    rows.set(k,b);
   }
   series.set(r.contractId,rows);
  }
 }
 const pairs=contractIds.slice(0,-1).map((from,i)=>{
  const to=contractIds[i+1],a=series.get(from),b=series.get(to);
  const compatible=[from,to].every(id=>!invalid.has(id)&&metadata.get(id)?.tickSize===tickSize&&metadata.get(id)?.symbolId===symbolId);
  if(!a||!b||!compatible)return {from,to,status:'missing-or-incompatible-evidence',pairedSessions:0,candidateCount:0,candidates:[],decision:'insufficient'};
  const rows=[...new Set([...a.keys(),...b.keys()])].sort((x,y)=>x-y).map(time=>({time,old:a.get(time),next:b.get(time)}));
  const candidates=[];let pairedSessions=0;
  for(let j=0;j<rows.length;j++){
   const current=rows[j],previous=rows[j-1];
   if(current.old&&current.next)pairedSessions++;
   if(!previous?.old||!previous?.next||!current.old||!current.next||!adjacent(previous.time,current.time))continue;
   if([previous.old,previous.next,current.old,current.next].some(r=>r.volume<=0))continue;
   if(previous.old.volume>=previous.next.volume&&current.next.volume>current.old.volume){
    const x=ticks(previous.old.close,tickSize),y=ticks(previous.next.close,tickSize),gap=x===null||y===null?null:y-x;
    candidates.push({previousTime:previous.old.time,crossoverTime:current.old.time,previousOldVolume:previous.old.volume,previousNewVolume:previous.next.volume,crossoverOldVolume:current.old.volume,crossoverNewVolume:current.next.volume,previousOldClose:previous.old.close,previousNewClose:previous.next.close,previousCloseGapTicks:Number.isSafeInteger(gap)?gap:null});
   }
  }
  const decision=!pairedSessions?'insufficient':!candidates.length?'no-observed-crossover':candidates.length!==1?'ambiguous':candidates[0].previousCloseGapTicks===null?'invalid-anchor':'unique-candidate';
  return {from,to,status:pairedSessions?'observed-overlap':'no-overlap',pairedSessions,candidateCount:candidates.length,candidates:candidates.slice(0,12),decision};
 });
 return {tickSize,method:'observed adjacent-session volume crossovers; previous close adjustment hypothesis',pairs};
}
function candidateOffsets(analysis,contractIds,anchor){
 if(!Array.isArray(contractIds)||!contractIds.length||contractIds.at(-1)!==anchor)return null;
 const out=[{contractId:anchor,adjustmentTicks:0}];let total=0,last=Infinity;
 for(let i=contractIds.length-2;i>=0;i--){
  const p=analysis?.pairs?.find(p=>p.from===contractIds[i]&&p.to===contractIds[i+1]),c=p?.candidates?.[0],cut=dateKey(c?.crossoverTime);
  if(p?.decision!=='unique-candidate'||p.candidateCount!==1||!Number.isSafeInteger(c?.previousCloseGapTicks)||cut===null||cut>=last)return null;
  total+=c.previousCloseGapTicks;if(!Number.isSafeInteger(total))return null;
  out.unshift({contractId:contractIds[i],adjustmentTicks:total});last=cut;
 }
 return out;
}
module.exports={analyzeRollCandidates,candidateOffsets};
