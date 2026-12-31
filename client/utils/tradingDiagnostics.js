// Diagnostic-only, document-local bounded journal. No network, storage,
 // provider payloads, arbitrary strings, headers, or credentials.
const ROUTES=new Set(['Auth/loginKey','Account/search','Contract/searchById','Order/v2/query','Order/searchOpen','Position/searchOpen','Order/searchById','Order/search','Trade/search','Order/place','Order/modify','Order/cancel','Position/closeContract','Position/partialCloseContract']);
const KINDS=new Set(['place','modify','modifyTrail','cancel','close','partialClose','breakeven','protectedAdd','protectedReduce','protectedClose','nativeGroupClose','nativeGroupReduce','nativeTargetExit','nativeUnitEntry','nativeUnitMove','nativeLegResize','nativeLegExit']);
const OUTCOMES=new Set(['working','modified','cancelled','filled','flat-confirmed','partially-filled-working','partially-filled-terminal','protected-reduced','protected-increased','protected-flat-confirmed','native-target-filled','native-unit-filled','native-unit-moved','native-batch-moved','native-position-closed','rejected','expired','reduced','cancelled-with-linked-orders']);
const NUM=['lineSilentMs','linePingMs','scrollY','offsetTop','rootTop','sinceConnectMs','durationMs','baselineWaitMs','baselineCooldownMs','request','operation','quantity','size','type','statusCode','closeCode','fillVolume','orderCount','positionCount','tradeCount','rejectedOrders','rejectedPositions','rejectedTrades','unrecognizedCount','accountEventCount','tradeEventCount','orderConflicts','positionConflicts','orderRejected','positionRejected','eventAgeMs','relayAgeMs','ageMs','previewMs','stateMs','authorizationMs','providerMs','totalMs','actionToAckMs','submitToAckMs','drawingCaptureMs','actionToVerificationMs','submitToVerificationMs','gestureToAckMs','verificationMs','gestureToVerificationMs','verificationAttempts','previousQuantity','currentQuantity','verifiedGroups','targetStatus','siblingStatus','targetFillVolume','siblingFillVolume','targetLimitOffsetTicks','targetFillOffsetTicks','originalLimitOffsetTicks','attempt','delayMs','marketAgeMs','marketPrice','lastPrice','bid','ask','sourceMs','generation','receivedAt','orderStatus','orderType','argumentCount','relaySequence','relayEventCount','relayEmittedAt','clientFrameAt','decodeMs','relayWallDeltaMs','hubFirstAt','hubLastAt','observerMaxMs','fanoutMaxMs','serverQueueMaxMs','serverQueueLastMs','serverMs','handlerMs','previousWriteMs','chunkSequence','chunkBytes','chunkAt','chunkWaitMs','chunkToDecodeMs','completedSteps','totalSteps','limitPrice','previousLimitPrice','stopPrice','filledPrice','averagePrice'];
const BOOL=['connectionReused','lineAnswers','chartRelease','ready','blocked','busy','settling','connected','marketReady','stale','available','acknowledged','locked','targetStillWorking','targetRepricedWorking','singlePairExitObserved','orderOverflow','positionOverflow','unsafe','baselineReady','dirty','success','fresh','terminal','detailPresent'];
const WORDS={
 action:KINDS,route:ROUTES,outcome:OUTCOMES,
 status:new Set(['connecting','connected','disconnected','revoked','ok','error','timeout','unavailable','denied','limited','wake','matched','awaiting','conflict','different','stream incomplete','stream stale','stream unavailable','native target receipt not evaluated']),
 reason:new Set(['learning-pause','learning-continue','learning-flat-verified','learning-flat-unverified','baseline-direct-accepted','baseline-accepted','baseline-shared','baseline-not-current','baseline-rejected','baseline-unavailable','baseline-timeout','baseline-denied','baseline-limited','native-no-anchor','native-stream-unavailable','native-generation-changed','native-account-event','native-account-refresh','native-account-refresh-ineligible','native-account-refresh-changed','native-position-event','native-order-event','native-anchor-expired','native-anchor-changed','native-anchor-captured','native-events-during-read','native-reviewed-book','native-account-eligibility','native-account-freshness','native-book-freshness','native-direct-null-link','invalid-page','scope-or-duplicate','invalid-position','invalid-order','invalid-row','account-or-book','contract-or-age','http','scope-not-ready','timeout','network','cancelled','invalid-json','provider-rejected','native-query-validation','child-evidence-unavailable','incomplete-open-book','account-unavailable','reservation','execution-locked','unknown','working','position-changed','book-not-fully-working','scope-or-original-pair','incomplete-evidence','other-child-changed','target-not-known-working','unacknowledged','unverified-step','preflight-stopped','scenario-book-changed','reviewed-book-changed','trailing-market-changed','trailing-order-changed','confirmation-expired','authorization-unavailable','book-changed','order-event','position-event','account-event','trade-event','unknown-event','projection-conflict','socket-network','socket-send','socket-http','socket-frame','socket-closed','socket-constructor','socket-timeout','market-contract','market-no-observation','market-checking','market-stopped','market-price-mismatch','market-clock','market-account','market-schedule','market-stale','market-closed','managed-invalid-observation','managed-revision','managed-clock','managed-age','managed-expired','managed-provider-cooldown','managed-no-observation','managed-not-current']),
 gate:new Set(['bracket-book-shape','bracket-parent-shape','bracket-child-missing','bracket-child-price-invalid','bracket-order-scope','bracket-child-link','bracket-parent-mismatch','bracket-distance-mismatch','bracket-book-valid']),
 cause:new Set(['stop-not-triggered','trigger-book-unexpected','trigger-distance-mismatch','trigger-watch-unclassified','verify-not-acknowledged','verify-no-result','verify-locked','verify-outcome-mismatch','verify-scope','verify-step-mismatch','bracket-cancel-unverified','read-unclassified','invalid-page','scope-or-duplicate','invalid-position','invalid-order','invalid-row','account-or-book','contract-or-age','http','scope-not-ready','timeout','network','cancelled','invalid-json','provider-rejected','native-query-validation','child-evidence-unavailable','incomplete-open-book','account-unavailable','reservation','execution-locked','unknown','bracket-book-shape','bracket-parent-shape','bracket-child-missing','bracket-child-price-invalid','bracket-order-scope','bracket-child-link','bracket-parent-mismatch','bracket-distance-mismatch','bracket-book-valid']),
 transport:new Set(['websocket','sse']),
 httpVersion:new Set(['h2','h3','http/1.1','http/1.0']),
 feed:new Set(['live','checking','quiet','stopped']),
 bracketStatus:new Set(['done','refused','changed','unclear','blocked','partial','no-bracket','closed','not-started','failed']),
 bracketCode:new Set(['wrong-side','ignored','add','move','split','remove']),
 bracketLine:new Set(['stop','target']),
 localAction:new Set(['reserve','release','status']),
 stage:new Set(['seen','start','order-evidence','account-snapshot','terminal-confirmation','validation','release','reservation-or-read','mutation-lock','verification-lock','native-preview-core','socket-upgrade','socket-subscribe','socket-first-frame','socket-established','socket-fallback']),
 source:new Set(['server-latest','stream-first','stream-only','rest','websocket-anchored','websocket-chain','last-price','bid-ask','reviewed-rest']),
 gesture:new Set(['chart-position-x','ticket-close','position-table-close','chart-menu-close','market-opposite']),
 side:new Set(['Buy','Sell','Long','Short','buy','sell','long','short']),
 component:new Set(['ticket-preferences','entry-controls','chart-series','preferences','journal-status','trades','device','connections','mirror','baseline','market-bars','market-catalogue','market-archive-range','market-continuous-preview','journal-statistics','journal-history','journal-chart-executions','layout','drawings','alerts','mirror-events','market-events','foreground','account-current','fast-baseline','managed-poll-wake'])
};
const SAFE_REASONS=new Set(['argumentShape','ambiguousEnvelope','id','accountId','accountScope','contractId','updateTimestamp','status','size','type','side','limitPrice','stopPrice','trailPrice','filledPrice','fillVolume','fillVolumeRange','requiredPrice','parentOrderId','linkedOrderId','account-snapshot-unavailable','order-coverage','book-missing','provider-order-rejections','provider-position-rejections','unrecognized-events','order-conflicts','position-conflicts','projection-order-rejections','projection-position-rejections','provider-order-rejections-unknown','provider-position-rejections-unknown','unrecognized-events-unknown','order-conflicts-unknown','position-conflicts-unknown','projection-order-rejections-unknown','projection-position-rejections-unknown','order-identity','order-link-fields','missing-parent-field','missing-linked-field','order-fill-volume','position-identity']);
const EVENTS=new Set(['view-shift','market-price','market-feed','connection','bracket-gesture','bracket-result','waiting-settle','rejected-modify-check','action','preview-start','preview-end','preview-error','submit-start','ack','submit-error','verify-start','verify-end','verify-failure','verify-wait','mirror-wake','receipt-wake','stream-comparison','order-rejection','late-verify-start','late-verify-end','controls','managed-account','baseline-read','request-start','request-end','request-error','reduction-evidence','native-preflight','native-execution-verification','authorization','relay-frame','relay-transport','relay-projected','local-request','browser-lock','preview-core','user-batch','order-event','position-event','market','recovery','recording-start','recording-stop']);
function createTradingRecorder({wall=Date.now,mono=()=>typeof performance!=='undefined'?performance.now():Date.now(),preLimit=1200,max=10000,preMs=180000,maxMs=1800000,setTimer=setTimeout,clearTimer=clearTimeout}={}){
 const origin=mono(),startedAt=wall();let seq=0,op=0,request=0,ring=[],capture=null,frozen=null,dropped=0,stopTimer=null;
 const aliases=new Map();let aliasSeq=0;
 // Notify header indicators only on recording transitions, never per event.
 const recordingListeners=new Set();
 const isRecording=()=>!!capture;
 const subscribeRecording=listener=>{recordingListeners.add(listener);return ()=>recordingListeners.delete(listener);};
 const notifyRecording=()=>{for(const listener of [...recordingListeners])try{listener();}catch{/* UI observers must not interrupt recording */}};
 function alias(v){if(!Number.isSafeInteger(v)||v<=0)return undefined;if(!aliases.has(v)){if(aliases.size>=12000)return undefined;aliases.set(v,++aliasSeq);}return aliases.get(v);}
 function clean(fields){
  const data={};for(const k of NUM){const v=fields?.[k];if(typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e15)data[k]=Math.round(v*1000000)/1000000;}
  for(const k of BOOL)if(typeof fields?.[k]==='boolean')data[k]=fields[k];
  for(const [k,allowed] of Object.entries(WORDS))if(allowed.has(fields?.[k]))data[k]=fields[k];
  if(Array.isArray(fields?.reasons))data.reasons=fields.reasons.filter(v=>SAFE_REASONS.has(v)).slice(0,24);
  const fieldKinds=new Set(['missing','null','array','object','number','string','boolean','other']);
  for(const k of ['limitPriceKind','stopPriceKind','trailPriceKind','parentOrderIdKind','linkedOrderIdKind'])if(fieldKinds.has(fields?.[k]))data[k]=fields[k];
  for(const k of ['order','parent','linked','position']){const a=alias(fields?.[k]);if(a!==undefined)data[k]=a;}
  return data;
 }
 function record(event,fields={}){
  try{
   if(!EVENTS.has(event))return;
   const at=wall(),ms=Math.max(0,Math.round(mono()-origin));
   const item={seq:++seq,ms,event,...clean(fields)};
   ring.push(item);while(ring.length>preLimit||ring[0]?.ms<ms-preMs)ring.shift();
   if(capture){if(capture.events.length<max&&at-capture.startedAt<=maxMs)capture.events.push(item);else dropped++;}
  }catch{/* diagnostics must never interrupt trading */}
 }
 function start(){if(capture)return;dropped=0;capture={startedAt:wall(),events:ring.slice()};frozen=null;record('recording-start');notifyRecording();}
 function stop(){if(stopTimer!==null){clearTimer(stopTimer);stopTimer=null;}if(!capture)return;record('recording-stop');frozen={...capture,endedAt:wall(),dropped};capture=null;notifyRecording();}
 // Only the current capture is extended; a late callback cannot stop a
 // newer recording. Manual Stop remains available throughout the tail.
 function deferStop(ms){
  const owned=capture;if(!owned)return ()=>{};
  if(stopTimer!==null)clearTimer(stopTimer);
  const finish=()=>{if(capture===owned)stop();};
  stopTimer=setTimer(finish,Math.max(0,Math.min(60000,Number.isFinite(ms)?ms:0)));
  stopTimer?.unref?.();
  return finish;
 }
 // `recent` ignores an earlier recording: what just happened is always the
 // rolling history, never an old capture.
 function report({recent=false}={}){const src=recent?capture:capture??frozen;return {schema:'rr-trading-trace-v1',clockOriginUtc:new Date(startedAt).toISOString(),recording:!!capture,startedAt:src?.startedAt??null,endedAt:src?.endedAt??null,dropped:capture?dropped:frozen?.dropped??0,scope:'browser document; aliases local to this report; no provider payloads or credentials',events:(src?.events??ring).map(e=>({...e}))};}
 return {record,start,stop,deferStop,report,isRecording,subscribeRecording,status:()=>({recording:!!capture,recorded:!!frozen,count:(capture??frozen)?.events.length??ring.length,dropped:capture?dropped:frozen?.dropped??0}),nextOperation:()=>++op,nextRequest:()=>++request};
}
// The relay uses envelopes, not bare orders/positions. Explicit terminal
// removals have no working object; never inherit stale details.
function recordUserBatchRows(trace,batch){
 for(const o of (Array.isArray(batch?.orders)?batch.orders:[]).slice(0,100)){
  if(!o||typeof o!=='object')continue;
  const f=o.order??o.terminalDetails;
  trace.record('order-event',{order:o.id,parent:f?.parentOrderId,linked:f?.linkedOrderId,statusCode:o.status,type:f?.type,side:f?.side,size:f?.size,fillVolume:f?.fillVolume,limitPrice:f?.limitPrice,stopPrice:f?.stopPrice,filledPrice:f?.filledPrice,sourceMs:o.updatedAt,terminal:o.order===null,detailPresent:!!f});
 }
 for(const p of (Array.isArray(batch?.positions)?batch.positions:[]).slice(0,100)){
  if(!p||typeof p!=='object')continue;
  trace.record('position-event',{position:p.id,side:p.position?.side,size:p.position===null?0:p.position?.size,averagePrice:p.position?.averagePrice,sourceMs:p.createdAt,terminal:p.position===null,detailPresent:!!p.position});
 }
}
const recorder=createTradingRecorder();
// Numeric response headers only; absent or malformed instrumentation is optional.
function localTimingFields(response){
 const out={};for(const [key,name] of [['serverMs','X-RR-Server-Ms'],['handlerMs','X-RR-Handler-Ms']]){
  const raw=response?.headers?.get?.(name);
  if(typeof raw==='string'&&/^\d{1,8}(?:\.\d{1,3})?$/.test(raw)&&Number(raw)<=86400000)out[key]=Number(raw);
 }
 return out;
}
module.exports={localTimingFields,createTradingRecorder,recordUserBatchRows,...recorder};
