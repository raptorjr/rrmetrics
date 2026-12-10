// Optional browser observations, never provider commands or financial evidence.
const {reviewChartObservation}=require('./reviewChartObservation');
const MAX=32000;
function liveEntryObservationScope({connectionId,accountId,contractId,directAction,ticket,now=Date.now}){
 try{
  const body=ticket?.route==='Order/place'?ticket.body:null;
  const direct=directAction?.kind==='place'?directAction:null;
  if(!body&&!direct||typeof connectionId!=='string'||!connectionId||!Number.isSafeInteger(accountId)||accountId<1||typeof contractId!=='string'||!contractId)return null;
  const side=body?body.side:direct.side==='buy'?0:direct.side==='sell'?1:null;
  const quantity=body?body.size:direct.quantity;
  if(![0,1].includes(side)||!Number.isSafeInteger(quantity)||quantity<1||quantity>150||body&&(body.accountId!==accountId||body.contractId!==contractId))return null;
  const observedAt=now();if(!Number.isSafeInteger(observedAt)||observedAt<=0)return null;
  return {connectionId,accountId,contractId,side,quantity,observedAt};
 }catch{return null;}
}
function captureLiveEntryDrawings(options){
 try{
  const scope=liveEntryObservationScope(options);
  if(!scope||typeof options.capture!=='function')return null;
  const observed=reviewChartObservation(options.capture(scope.contractId));if(!observed)return null;
  let json=JSON.stringify({...scope,...observed});
  if(new TextEncoder().encode(json).length>MAX&&observed.chartSetup)json=JSON.stringify({...scope,drawings:observed.drawings});
  return new TextEncoder().encode(json).length<=MAX?JSON.parse(json):null;
 }catch{return null;}
}
async function saveLiveEntryDrawings(observation,ack,request=fetch){
 if(!observation||ack?.acknowledged!==true||!Number.isSafeInteger(ack.orderId)||ack.orderId<=0)return false;
 try{
  const response=await request('/api/live/entry-drawing-evidence',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({...observation,orderId:ack.orderId}),signal:AbortSignal.timeout(5000)});
  return response.ok;
 }catch{return false;}
}
module.exports={captureLiveEntryDrawings,saveLiveEntryDrawings,liveEntryObservationScope};
