// Stream-first verification of an acknowledged coordinated native close or
// one-contract reduction (owner decision 2026-12-21: "trust the stream, with
// REST as a backup and a background check"). Only while the stream authority
// is active; the caller reads REST exactly as before on anything else.
//
// Expected post-action book: the reviewed pre-send book without the retired
// children, and the live stream position (none for a full close, one contract
// less for a reduction). The retired children must each have an exact
// post-send cancelled receipt, the closing market order an exact filled
// receipt, the complete stream account book must equal the expected book,
// and the existing closing-order and execution receipt checks must match.
const {validCoordinatedRecovery,coordinatedReductionMatches}=require('./practiceCoordinatedCloseExperiment');
const {nativeClose,assess}=require('./practiceNativeGroupClose');
const {nativeMatchingReport}=require('./practiceFastPreflight');
const {nativeExecutionReceipt}=require('./practiceNativeExecutionReceipt');
const {coordinatedReductionReceipt}=require('./practiceStreamReceipt');
const id=v=>Number.isSafeInteger(v)&&v>0;
const iso=ms=>new Date(ms).toISOString();

function coordinatedRoute(ack){
 if(!nativeClose(ack)||!validCoordinatedRecovery(ack)||ack.acknowledged!==true)return null;
 return ack.command.route==='Position/closeContract'?'close':ack.command.route==='Position/partialCloseContract'?'partial':null;
}
function expectedCoordinatedState(view,ack,receipts,accounts){
 const kind=coordinatedRoute(ack);if(!kind)return null;
 const c=ack.context,retired=new Set(ack.coordinatedClose.requests.slice(1).map(r=>r.body.orderId));
 if(!Array.isArray(receipts)||receipts.length!==retired.size+1)return null;
 const terminal=[];let market=null;
 for(const r of receipts){
  if(!r?.details||r.accountId!==c.accountId||r.contractId!==c.contractId||!id(r.id)||!Number.isFinite(r.updatedAt))return null;
  const d=r.details;
  if(retired.has(r.id)){
   const o=c.orders.find(x=>x.id===r.id);
   if(!o||r.status!==3||d.fillVolume!==0||d.type!==o.type||d.size!==o.size||(d.parentOrderId??null)!==(o.parentOrderId??null))return null;
   // TopstepX omits a null link in the stream; never accept a different one.
   if(d.linkedOrderId!==undefined&&(d.linkedOrderId??null)!==(o.linkedOrderId??null))return null;
   if((d.limitPrice??null)!==(o.limitPrice??null)||(d.stopPrice??null)!==(o.stopPrice??null))return null;
   terminal.push({...o,status:3,fillVolume:0,updateTimestamp:iso(r.updatedAt)});
  }else{
   if(market||c.orders.some(o=>o.id===r.id))return null;
   market=r;
  }
 }
 if(!market||market.status!==2||market.details.type!==2||market.details.parentOrderId!=null)return null;
 const orders=c.orders.filter(o=>!retired.has(o.id)).map(o=>({...o}));
 const row=view?.snapshot?.snapshots?.find(s=>s.accountId===c.accountId);
 const streamPositions=Array.isArray(row?.positions)?row.positions.filter(p=>p.contractId===c.contractId):null;
 if(!streamPositions)return null;
 const old=c.positions[0];let positions;
 if(kind==='close'){if(streamPositions.length!==0)return null;positions=[];}
 else{
  if(streamPositions.length!==1)return null;
  const sp=streamPositions[0];
  if(sp.id!==old.id||sp.side!==(old.type===1?'Long':'Short')||sp.size!==old.size-1||!(sp.averagePrice>0))return null;
  positions=[{...old,size:sp.size,averagePrice:sp.averagePrice}];
 }
 if(!Array.isArray(accounts))return null;
 const state={...c,accounts:accounts.map(a=>({...a})),orders,positions};
 return {kind,state,evidence:[...terminal,...orders.map(o=>({...o}))],market};
}
async function coordinatedStreamOnly({getView,watermark,ack,accounts,now=Date.now,active=()=>true,waitMs=600,stepMs=25,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
 if(!watermark||!coordinatedRoute(ack))return null;
 const until=now()+waitMs;
 for(;;){
  if(!active())return null;
  const view=getView?.(),receipts=view?.getOrderReceiptsAfter?.(ack.context.accountId,watermark.sequence);
  const built=expectedCoordinatedState(view,ack,receipts,accounts);
  if(built){
   const t=now();let reductionProof=null;
   if(built.kind==='close'){if(!assess(ack,built.state,built.evidence))return {status:'expected book invalid'};}
   else{
    const r=coordinatedReductionReceipt(view,watermark,ack,t),price=built.market.details.filledPrice;
    if(r.status!=='matched'||!(price>0))return {status:'receipt '+r.status};
    reductionProof={...r,filledPrice:price};
    if(!coordinatedReductionMatches(ack,built.state,built.evidence,true))return {status:'expected book invalid'};
   }
   if(nativeMatchingReport(view,built.state,t).status!=='matched')return {status:'stream book differs'};
   const proof=nativeExecutionReceipt(view,watermark,ack,built.state,built.evidence,t,reductionProof);
   if(proof.status!=='matched')return {status:'receipt '+proof.status};
   return active()?{status:'matched',state:built.state,evidence:built.evidence,reductionProof}:null;
  }
  if(now()>=until)return {status:'no complete events in time'};
  await sleep(stepMs);
 }
}
module.exports={coordinatedStreamOnly,expectedCoordinatedState};
