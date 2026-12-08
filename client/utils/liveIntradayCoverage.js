// Diagnostic only: compare genuine native rows in a fixed two-hour window.
// Missing slots cannot imply zero trading or a complete aggregate.
const FIELDS=['open','high','low','close','volume'];
function summarizeIntraday(plan,results){
 const byKey=new Map(results.map(r=>[r.contractId+'/'+r.step,r]));
 const windows=plan.filter(p=>p.step.endsWith('-1h')).map(p=>{
  const prefix=p.step.slice(0,-2),date=p.step.slice(9,19),start=Date.parse(date+'T14:00:00Z');
  const native=['1m','5m','15m','30m','1h'].filter(tf=>plan.some(q=>q.contractId===p.contractId&&q.step===prefix+tf)).map(tf=>{
   const result=byKey.get(p.contractId+'/'+prefix+tf),step={'1m':60000,'5m':300000,'15m':900000,'30m':1800000,'1h':3600000}[tf],expected=7200000/step;
   const source=Array.isArray(result?.bars)?result.bars:[],bars=new Map();
   let valid=result?.status==='returned'&&!result.limitReached&&Number.isFinite(start);
   for(const b of source){
    const t=Date.parse(b?.time);
    if(!Number.isFinite(t)||t<start||t>=start+7200000||t%step||bars.has(t)||!FIELDS.every(k=>Number.isFinite(b?.[k]))||b.volume<0||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close,b.high)){valid=false;break;}
    bars.set(t,b);
   }
   const missing=[];
   for(let t=start;t<start+7200000;t+=step)if(!bars.has(t))missing.push(new Date(t).toISOString());
   const hourBars=[0,1].map(hour=>{
    if(!valid)return null;
    const rows=[];
    for(let t=start+hour*3600000;t<start+(hour+1)*3600000;t+=step){const b=bars.get(t);if(!b)return null;rows.push(b);}
    return {time:new Date(start+hour*3600000).toISOString(),open:rows[0].open,high:Math.max(...rows.map(b=>b.high)),low:Math.min(...rows.map(b=>b.low)),close:rows.at(-1).close,volume:rows.reduce((s,b)=>s+b.volume,0)};
   });
   return {timeframe:tf,status:result?.status??'not-requested',expected,observed:source.length,valid,complete:valid&&missing.length===0,missingCount:missing.length,firstMissing:missing[0]??null,lastMissing:missing.at(-1)??null,hourBars};
  });
  const ref=native.find(n=>n.timeframe==='1h');
  const comparisons=native.filter(n=>n.timeframe!=='1h').map(n=>({timeframe:n.timeframe,hours:n.hourBars.map((b,i)=>{
   const target=ref.hourBars[i];if(!b||!target)return {status:'insufficient-coverage'};
   const differences=Object.fromEntries(FIELDS.map(k=>[k,b[k]-target[k]]));
   return {time:b.time,status:FIELDS.every(k=>differences[k]===0)?'exact':'different',differences};
  })}));
  return {contractId:p.contractId,date,native,comparisons};
 });
 return {windows,limitations:['Two-hour samples only, not a retention guarantee.','No interpolation, no map activation, no persistent history.','Missing slots are not automatically zero-volume bars.']};
}
module.exports={summarizeIntraday};
