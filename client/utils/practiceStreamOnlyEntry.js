// Stream-first verification of an acknowledged native unit entry (owner
// decision 2026-12-21: "where possible we trust the stream, with REST as a
// backup and a background check"). Only while the stream authority is active.
//
// The post-entry book is built from the reviewed pre-send book plus the exact
// post-send User Hub receipts for the new parent and its two children, and the
// live stream position. It must then pass the same native entry assessment
// (assessUnit), match the complete stream account book (nothing hidden), and
// match the exact receipt check used for corroboration. Anything missing,
// late or different returns null and the caller reads REST exactly as before.
const {nativeUnit,assessUnit}=require('./practiceNativeUnitEntry');
const {nativeMatchingReport}=require('./practiceFastPreflight');
const {nativeExecutionReceipt}=require('./practiceNativeExecutionReceipt');
const id=v=>Number.isSafeInteger(v)&&v>0;
const iso=ms=>new Date(ms).toISOString();
function receiptRow(r,c){
 const d=r.details;
 return {id:r.id,accountId:c.accountId,contractId:c.contractId,type:d.type,side:d.side==='Buy'?0:d.side==='Sell'?1:null,size:d.size,status:r.status,fillVolume:d.fillVolume,limitPrice:d.limitPrice??null,stopPrice:d.stopPrice??null,trailPrice:d.trailPrice??null,parentOrderId:d.parentOrderId??null,linkedOrderId:d.linkedOrderId,filledPrice:d.filledPrice??null,customTag:d.customTag,creationTimestamp:iso(r.updatedAt),updateTimestamp:iso(r.updatedAt)};
}
function expectedEntryState(view,ack,receipts){
 const c=ack.context,b=ack.command.body;
 if(!Array.isArray(receipts)||receipts.length!==3||receipts.some(r=>!r?.details||r.accountId!==c.accountId||r.contractId!==c.contractId||!id(r.id)||!Number.isFinite(r.updatedAt)))return null;
 const parentR=receipts.find(r=>r.id===ack.orderId),childR=receipts.filter(r=>r.id!==ack.orderId&&r.details.parentOrderId===ack.orderId);
 if(!parentR||childR.length!==2)return null;
 const parent=receiptRow(parentR,c);
 // Identity is the provider's own acknowledgment (exact order ID). The
 // stream may omit the tag; never accept a different one.
 if(parent.customTag===undefined)parent.customTag=b.customTag;
 if(parent.customTag!==b.customTag)return null;
 const children=childR.map(r=>receiptRow(r,c));
 // TopstepX links TP→SL one way; the stream omits the other child's link.
 // Carry null only when its sibling explicitly links to it.
 for(const ch of children){
  if(ch.linkedOrderId===undefined){const sib=children.find(x=>x!==ch);if(sib?.linkedOrderId!==ch.id)return null;ch.linkedOrderId=null;}
  delete ch.filledPrice;delete ch.customTag;
 }
 const row=view?.snapshot?.snapshots?.find(r=>r.accountId===c.accountId);
 const streamPositions=Array.isArray(row?.positions)?row.positions.filter(p=>p.contractId===c.contractId):null;
 if(!streamPositions||streamPositions.length!==1)return null;
 const sp=streamPositions[0],prior=c.positions.find(p=>p.id===sp.id);
 if(!id(sp.id)||!['Long','Short'].includes(sp.side))return null;
 const positions=[{...(prior??{}),id:sp.id,accountId:c.accountId,contractId:c.contractId,type:sp.side==='Long'?1:2,size:sp.size,averagePrice:sp.averagePrice,creationTimestamp:prior?.creationTimestamp??iso(parentR.updatedAt)}];
 const state={...c,accounts:c.accounts.map(a=>({...a})),orders:[...c.orders.map(o=>({...o})),...children],positions};
 return {state,evidence:{entry:parent,protection:state.orders.filter(o=>c.orders.some(x=>x.id===o.id))}};
}
async function nativeEntryStreamOnly({getView,watermark,ack,now=Date.now,active=()=>true,waitMs=600,stepMs=25,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
 if(!watermark||!nativeUnit(ack)||ack.acknowledged!==true||!id(ack.orderId)||!Array.isArray(ack.context?.orders))return null;
 const until=now()+waitMs;
 for(;;){
  if(!active())return null;
  const view=getView?.();
  const receipts=view?.getOrderReceiptsAfter?.(ack.context.accountId,watermark.sequence);
  const built=Array.isArray(receipts)&&receipts.length===3?expectedEntryState(view,ack,receipts):null;
  if(built&&built.evidence.entry.status===2&&built.state.orders.filter(o=>o.parentOrderId===ack.orderId).every(o=>[1,6].includes(o.status))){
   const t=now();
   if(!assessUnit(ack,built.state,built.evidence))return {status:'expected book invalid'};
   if(nativeMatchingReport(view,built.state,t).status!=='matched')return {status:'stream book differs'};
   const proof=nativeExecutionReceipt(view,watermark,ack,built.state,built.evidence,t);
   if(proof.status==='matched')return active()?{status:'matched',...built}:null;
   return {status:'receipt '+proof.status};
  }
  if(now()>=until)return {status:'no complete events in time'};
  await sleep(stepMs);
 }
}
module.exports={nativeEntryStreamOnly,expectedEntryState};
