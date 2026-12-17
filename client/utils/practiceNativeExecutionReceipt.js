// Corroboration only, after an acknowledged action and independent direct
// exact order evidence plus a complete fresh account/contract book.
// Never a stream-only release or a recovery/replay authority.
const {nativeMatchingReport}=require('./practiceFastPreflight');
const {nativeUnit,assessUnit}=require('./practiceNativeUnitEntry');
const {nativeClose,assess}=require('./practiceNativeGroupClose');
const {validCoordinatedRecovery}=require('./practiceCoordinatedCloseExperiment');
const id=v=>Number.isSafeInteger(v)&&v>0;
const counter=v=>Number.isSafeInteger(v)&&v>=0;
const unavailable={status:'unavailable'},different={status:'different'};
function nativeExecutionReceipt(view,watermark,ack,state,evidence,now=Date.now()){
 if(!watermark||ack?.acknowledged!==true||!/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(ack.context?.contractId??'')||!view||view.generation!==watermark.generation||watermark.sentAt!==ack.sentAt||now<ack.sentAt||now-ack.sentAt>15000||!counter(watermark.sequence)||!counter(view.orderBarrier)||view.orderBarrier<=watermark.sequence||!counter(watermark.positionEvents)||view.diagnostics?.counts?.position!==watermark.positionEvents+1||!counter(watermark.accountEvents)||!counter(view.diagnostics?.counts?.account)||view.diagnostics.counts.account<watermark.accountEvents||typeof view.getOrderReceiptsAfter!=='function')return unavailable;
 // Complete current projection includes the whole selected account, not
 // merely the selected contract. No other working/suspended orders or
 // positions may be hidden. The exact native null-link rule is reused.
 if(nativeMatchingReport(view,state,now).status!=='matched')return different;
 const c=ack.context,entry=nativeUnit(ack),close=nativeClose(ack)&&ack.command.route==='Position/closeContract'&&validCoordinatedRecovery(ack);
 let exact,expectedCount;
 if(entry){
  if(!assessUnit(ack,state,evidence))return different;
  const children=state.orders.filter(o=>o.parentOrderId===ack.orderId);
  if(children.length!==2)return different;
  exact=[evidence.entry,...children];expectedCount=3;
 }else if(close){
  if(!assess(ack,state,evidence))return different;
  exact=evidence;expectedCount=exact.length+1;
 }else return unavailable;
 const receipts=view.getOrderReceiptsAfter(c.accountId,watermark.sequence);
 if(!Array.isArray(receipts)||receipts.length!==expectedCount)return unavailable;
 const ids=new Set(),sequences=new Set();
 for(const r of receipts){
  if(!r||r.accountId!==c.accountId||r.contractId!==c.contractId||!id(r.id)||ids.has(r.id)||!counter(r.seq)||r.seq<=watermark.sequence||r.seq>view.orderBarrier||sequences.has(r.seq)||!Number.isFinite(r.receivedAt)||r.receivedAt<ack.sentAt||r.receivedAt>now||!Number.isFinite(r.updatedAt)||r.updatedAt<ack.sentAt-5000||r.updatedAt>now+5000||!r.details)return different;
  ids.add(r.id);sequences.add(r.seq);
 }
 if(Math.max(...sequences)!==view.orderBarrier)return unavailable;
 for(const row of exact){
  const r=receipts.find(x=>x.id===row.id),f=r?.details;
  if(!f||r.status!==row.status||r.updatedAt!==Date.parse(row.updateTimestamp)||f.type!==row.type||f.side!==(row.side===0?'Buy':'Sell')||f.size!==row.size||f.fillVolume!==row.fillVolume)return different;
  // Never infer non-null linkage. An omitted null is allowed only if
  // independently explicit null on the exact direct row (or the already
  // independently validated unlinked entry parent).
  for(const k of ['parentOrderId','linkedOrderId']){
   if(f[k]===undefined){if(row[k]!==null&&!(entry&&row.id===ack.orderId&&row[k]==null))return different;}
   else if((f[k]??null)!==(row[k]??null))return different;
  }
  for(const k of ['limitPrice','stopPrice','trailPrice'])if((f[k]??null)!==(row[k]??null))return different;
  if(f.filledPrice!==undefined&&f.filledPrice!==null&&f.filledPrice!==row.filledPrice)return different;
 }
 if(close){
  const r=receipts.find(x=>!exact.some(o=>o.id===x.id)),f=r?.details,p=c.positions[0];
  if(!f||c.orders.some(o=>o.id===r.id||o.parentOrderId===r.id)||r.status!==2||f.type!==2||f.side!==(p.type===1?'Sell':'Buy')||f.size!==p.size||f.fillVolume!==p.size||f.parentOrderId!=null||f.linkedOrderId!=null||f.limitPrice!=null||f.stopPrice!=null||f.trailPrice!=null)return different;
 }
 return {status:'matched'};
}
module.exports={nativeExecutionReceipt};
