// Diagnostic framing only. A sequence is scoped to one HTTP stream,
// never a provider sequence or an authority to send/verify orders.
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const duration=v=>Number.isFinite(v)&&v>=0&&v<=86400000;
function createRelayFrameCheck(){
 let mode=null,sequence=0;
 return t=>{
  if(t===undefined){if(mode===1)return false;mode=0;return true;}
  if(mode===0||!t||t.version!==1||!integer(t.sequence)||t.sequence!==sequence+1||!integer(t.emittedAt)||!integer(t.eventCount)||!duration(t.observerMaxMs)||!duration(t.fanoutMaxMs)||t.previousWriteMs!==undefined&&!duration(t.previousWriteMs))return false;
  if(t.eventCount===0?(t.firstHubAt!==null||t.lastHubAt!==null):( !integer(t.firstHubAt)||!integer(t.lastHubAt)||t.firstHubAt>t.lastHubAt))return false;
  mode=1;sequence=t.sequence;return true;
 };
}
function relayTimingFields(t,receivedAt,decodeMs){
 if(!t||t.version!==1)return {};
 const result={relaySequence:t.sequence,relayEventCount:t.eventCount,relayEmittedAt:t.emittedAt,clientFrameAt:receivedAt,decodeMs};
 // Cross-host wall delta can be negative: do not label it actual latency.
 result.relayWallDeltaMs=receivedAt-t.emittedAt;
 if(t.previousWriteMs!==undefined)result.previousWriteMs=t.previousWriteMs;
 if(t.eventCount>0){
  result.hubFirstAt=t.firstHubAt;result.hubLastAt=t.lastHubAt;
  result.observerMaxMs=t.observerMaxMs;result.fanoutMaxMs=t.fanoutMaxMs;
  if(t.emittedAt>=t.firstHubAt)result.serverQueueMaxMs=t.emittedAt-t.firstHubAt;
  if(t.emittedAt>=t.lastHubAt)result.serverQueueLastMs=t.emittedAt-t.lastHubAt;
 }
 return result;
}
module.exports={createRelayFrameCheck,relayTimingFields};
