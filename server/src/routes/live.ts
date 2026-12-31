import type {AccountSource} from '../services/position-monitor';
import type {Observation} from '../services/position-monitor-rules';
import { Hono } from 'hono';
import {SharedRefresh} from '../services/shared-refresh';
import {createUserRelayTiming} from '../services/UserRelayTiming';
import {runRelayProbe} from '../services/RelayProbe';
import {createRequire} from 'node:module';
import {AccountReadPlan,type PlanRow} from '../services/AccountReadPlan';
const {STREAM_POLL_MS,STREAM_GRACE_MS,streamPollMs}=createRequire(import.meta.url)('../../../client/utils/accountFreshness.js') as {STREAM_POLL_MS:number;STREAM_GRACE_MS:number;streamPollMs:(snapshot:unknown)=>number|null};
import {practiceReservation,releaseVerifiedFlat,type FlatEvidence} from '../db/practice-reservation';
import {localTiming} from '../middleware/local-timing';
import {getCookie,setCookie,deleteCookie} from 'hono/cookie';
import {streamSSE} from 'hono/streaming';
import {liveStreamFailure,liveHubTerminal} from '../services/LiveStreamDiagnostics';
import type { Env, AuthContext } from '../bindings';
import * as brokerDb from '../db/broker-connections';
import * as pxConnDb from '../db/projectx-connections';
import { decrypt } from '../utils/crypto';
import { ProjectXAPI } from '../services/ProjectXAPI';
import {projectXGeneralBudget,ProjectXBudgetError,mirrorProjectXFetch,foregroundProjectXFetch,backgroundProjectXFetch} from '../services/ProjectXRequestBudget';
import {mayTradeAccount,parseTradingChoice,readTradingChoices,saveTradingChoice,tradingType} from '../services/live-trading-accounts';
import {checkProjectXAccounts} from '../services/ProjectXAccountCheck';
import { MirrorError, readProjectXMirror, validMirrorTokenExpiry, MIRROR_REQUEST_TIMEOUT_MS } from '../services/ProjectXAccountMirror';
import {refreshManagementAnchors,publicManagementAnchor,MANAGEMENT_MAX_AGE,type ManagementAnchor} from '../services/ProjectXManagementAnchors';
import {validateManagementObservation,saveLiveManagementObservation} from '../db/live-management-evidence';
import {validateLiveEntryStrategy,saveLiveEntryStrategy} from '../db/live-strategy-evidence';
import {validateLiveEntryDrawing,saveLiveEntryDrawing} from '../db/live-drawing-evidence';
import {localJournalAccountAllowed} from '../services/ProjectXLocalJournalScope';
import {readProjectXJournalStatistics,readProjectXJournalHistory,readProjectXJournalChartExecutions,readProjectXJournalDrawingEvidence,accessProjectXJournalReview,projectXJournalReviewSummaries} from '../services/ProjectXJournalStatistics';
import {projectXUserSessions} from '../services/ProjectXUserSessions';
import { normalizeMonitorIds,connectUserMirror,createUserMirrorEvents,createUserRelayWake } from '../services/ProjectXUserMirror';
import {createProjectXNoticeBuffer} from '../services/ProjectXSharedMarketAdapter';
import {MarketQuietChecks} from '../services/MarketQuietChecks';
import {ChartCatalogues} from '../services/ChartCatalogues';
import {ChartRequestSlots,CHART_SLOT_WAIT_MS} from '../services/ChartRequestSlots';
import {AccountMirrorSchedule,type MirrorTrigger} from '../services/AccountMirrorSchedule';
import {StreamShadowTracker} from '../services/StreamShadowCheck';
import {recordStreamShadow,readStreamShadow} from '../db/stream-shadow';
import {runMarketRelayLoop} from '../services/MarketRelayLoop';
import {projectXMarketSessions,marketConnectionKey,expireLiveProviderToken,liveStoredTokenState,liveStoredTokenCurrent,type ProjectXMarketSnapshotLease} from '../services/ProjectXMarketSessions';
import {liveProviderEnabled,readLiveSelection,saveLiveSelection} from '../db/live-preferences';
import {recordImportWake} from '../services/ProjectXImportWake';
import {createLiveChartRequestBudget} from '../services/LiveChartRequestBudget';
import {projectXMarketKey,observeProjectXContracts,inspectMgcRegistry,registerSampleVerifiedMgcMap,inspectMnqRegistry,registerSampleVerifiedMnqMap,readVerifiedProjectXLiveMap} from '../db/projectx-market-registry';
import {validMgcHistoricalProbe,readMgcHistoricalProbe,validMnqHistoricalProbe,readMnqHistoricalProbe,validIntradayHistoricalProbe,readIntradayHistoricalProbe} from '../services/ProjectXHistoricalProbe';
import {readContinuousHistoryPage,continuousHistoryPlan,verifiedNativeIntradayScope} from '../services/ProjectXContinuousHistory';
import { readLatestPrice,readMinuteTail,readChartContracts,readExactChartContract,readArchiveIntradayBatch,readChartBars,readChartHistoryPage,validChartHistoryPage } from '../services/ProjectXChartMirror';
import type { Db } from '../db/connection';
import {getProjectXArchive,existingProjectXArchive,selectArchiveDelivery,recordArchiveBatch,archiveCollectionEnabled,setArchiveCollectionEnabled,archiveCollectionStatus,readArchiveProgressSummary,type ArchiveTarget,type NativeArchiveBatch} from '../db/projectx-candle-archive';
import {createPersistentArchiveCollector,type ArchivePermit} from '../services/ProjectXArchiveCollector';
import {discoverSelectedArchiveRoots,followSelectedArchiveRoots} from '../services/ProjectXArchiveDiscovery';
import {collectArchiveRollEvidence} from '../services/ProjectXArchiveRollEvidence';
import {collectInitialArchiveHistory} from '../services/ProjectXInitialHistory';
import {collectArchiveHourlyHistory,collectArchiveCandidateMinutes} from '../services/ProjectXArchiveHourly';
import {readArchiveDailyValidation} from '../services/ProjectXArchiveDailyValidation';
import {readRepresentativeDailyPreview,readRepresentativeHourlyPreview,readRepresentativeIntradayCoverage,readRepresentativeIntradayMap,readRepresentativeIntradayPage,type RepresentativeIntradayMap} from '../services/ProjectXRepresentativeHistory';
import {createHash,createHmac} from 'node:crypto';
import {readHybridArchivedCandles,readHybridArchiveRange,validArchiveRangeQuery,PROJECTX_PARQUET_DIR} from '../services/ProjectXArchiveParquet';
import {readArchiveWithAggregation,type NativeArchiveRead} from '../services/ProjectXArchiveChartHistory';
import { readLiveAccessDigest, validLiveOrigin, verifyLiveAccess,issueTrustedLiveSession,LIVE_TRUST_SECONDS,issueTradingLiveSession,tradingLiveExpiry,LIVE_TRADING_SECONDS } from '../services/live-access';
import { passkeyLiveEnabled,liveRequestAuthorized,liveTradingExpiresAt,revokePasskeyLiveSession } from '../services/device-live-access';
import { DEVICE_COOKIE,readDeviceSession,configuredDeviceSite,deviceStore } from '../middleware/device-auth';
import {liveAccountDemandStore,type StoredAccountDemand} from '../services/live-account-demand-store';
import {chartViewLeases,validChartView} from '../services/chart-view-leases';
import {LiveAccountDemand,currentAccountObservation,accountObservationFault,AccountBaselineWaiters} from '../services/live-account-demand';
import {LiveAccountReadModel} from '../services/live-account-read-model';
import {WarmChartBaselines} from '../services/warm-chart-baselines';
import {recentLiveHistory} from '../services/recent-live-history';
const warmChartBaselines=new WarmChartBaselines(recentLiveHistory);
const recentCheckpoints=new Map<string,number>();let lastRecentPrune=0;

const live = new Hono<{ Bindings: Env; Variables: AuthContext }>();
const TRUST_COOKIE='rr_live_trusted';
const TRADING_COOKIE='rr_live_trading_v1';
const cookiePath='/api/live';
const accountDemand=new LiveAccountDemand(),accountBaselineWaiters=new AccountBaselineWaiters();
// Internal non-bearer device-session reference; never returned to a client.
function accountDevice(c:Parameters<typeof liveRequestAuthorized>[0]){
 const cookie=passkeyLiveEnabled(c)?getCookie(c,DEVICE_COOKIE):getCookie(c,TRUST_COOKIE);
 return cookie?createHash('sha256').update(passkeyLiveEnabled(c)?cookie:JSON.stringify(['live-account-demand',cookie])).digest('hex'):null;
}
// Bound authorized issuance requests without blocking the journal importer.
const recent: number[] = [];
let issuing = false;
live.use('/api/live/*', async (c, next) => {
  c.header('Cache-Control', 'no-store, private, max-age=0');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  const digest = readLiveAccessDigest();
  if (!digest) return c.json({ error: 'Stored Live access is disabled. Configure it from the server terminal.' }, 403);
  if (!validLiveOrigin(c.req.header('Origin'), c.req.header('Host'), c.req.header('Sec-Fetch-Site'))) {
    return c.json({ error: 'Same-origin HTTPS or localhost access required.' }, 403);
  }
  if (!liveRequestAuthorized(c)) return c.json({ error: 'Invalid or expired RR Live access.' }, 403);
  await next();
});

// Explicit diagnostics only. Same existing Live origin/device gate, no broker data.
let relayProbeActive=false,relayProbeNext=0;
live.post('/api/live/relay-probe-authorize',c=>c.body(null,204));
live.post('/api/live/relay-probe-echo',c=>c.json({ok:true}));
live.post('/api/live/relay-probe',c=>relayProbeStream(c,false));
live.post('/api/live/relay-probe-balanced',c=>relayProbeStream(c,true));
function relayProbeStream(c:Parameters<typeof liveRequestAuthorized>[0],balanced:boolean){
 if(relayProbeActive||Date.now()<relayProbeNext)return c.json({error:'Communication probe busy.'},429);
 relayProbeActive=true;
 c.header('X-Accel-Buffering','no');
 return streamSSE(c,async stream=>{
  let ended=false;stream.onAbort(()=>{ended=true;});
  const timer=setTimeout(()=>{ended=true;stream.abort();},20000);
  try{
   await runRelayProbe({balanced,active:()=>!ended&&liveRequestAuthorized(c),write:frame=>stream.writeSSE({data:JSON.stringify(frame)}).then(()=>{}),sleep:async ms=>{await stream.sleep(ms);}});
  }finally{clearTimeout(timer);relayProbeActive=false;relayProbeNext=Date.now()+3000;}
 });
}
live.post('/api/live/connections', async c => {
  try {
    const db = c.get('db'), user = c.get('user');
    const connections = await brokerDb.findByOwnerAndBroker(db, user.id, 'projectx');
    const result = [];
    for (const connection of connections) {
      const px = await pxConnDb.findByBrokerConnectionId(db, connection.id);
      if (px?.username && px.api_key && liveProviderEnabled(db,connection.id)) {
        const sessionAvailable=!!px.access_token&&validMirrorTokenExpiry(px.token_expires_at);
        // A non-authorizing revision lets the browser wait for genuinely new
        // stored session evidence, not repeatedly try a rejected token.
        const sessionVersion=sessionAvailable?createHmac('sha256',c.env.ENCRYPTION_KEY).update(JSON.stringify(['rr-live-provider-revision',connection.id,px.access_token])).digest('hex'):null;
        result.push({id:connection.id,label:connection.label||'TopstepX',provider:'projectx',sessionAvailable,sessionVersion});
      }
    }
    const digest=readLiveAccessDigest();
    const https=c.req.header('Origin')?.startsWith('https:')===true&&c.req.header('Sec-Fetch-Site')==='same-origin';
    let tradingExpiresAt=https?liveTradingExpiresAt(c):null;
    const deviceAuthenticated=passkeyLiveEnabled(c);
    if(!deviceAuthenticated&&verifyLiveAccess(c.req.header('X-RR-Live-Key'),digest)&&digest){
      setCookie(c,TRUST_COOKIE,issueTrustedLiveSession(digest,user.id),{httpOnly:true,secure:c.req.header('Origin')?.startsWith('https:')===true,sameSite:'Strict',path:cookiePath,maxAge:LIVE_TRUST_SECONDS});
      if(https){
        const grant=issueTradingLiveSession(digest,user.id);
        setCookie(c,TRADING_COOKIE,grant,{httpOnly:true,secure:true,sameSite:'Strict',path:cookiePath,maxAge:LIVE_TRADING_SECONDS});
        tradingExpiresAt=tradingLiveExpiry(grant,digest,user.id);
      }
    }
    // Stable non-authorizing UI preference namespace for this credential.
    // No cookie, provider token or credential ID is returned or persisted by JS.
    const device=deviceAuthenticated?readDeviceSession(db,user.id,getCookie(c,DEVICE_COOKIE),c.req.header('Host')):null;
    const resumeScope=device?createHash('sha256').update(JSON.stringify(['rr-live-intent-v1',user.id,device.credentialId])).digest('hex'):null;
    return c.json({ connections: result,selection:readLiveSelection(db,user.id),tradingExpiresAt,deviceAuthenticated,resumeScope });
  } catch { return c.json({ error: 'Could not list configured TopstepX connections.' }, 500); }
});

live.post('/api/live/lock',c=>{
 const device=accountDevice(c);if(device){accountDemand.releaseDevice(c.get('user').id,device);liveAccountDemandStore(c.get('db')).removeDevice(c.get('user').id,device);}
 deleteCookie(c,TRUST_COOKIE,{path:cookiePath,httpOnly:true,sameSite:'Strict',secure:c.req.header('Origin')?.startsWith('https:')===true});
 deleteCookie(c,TRADING_COOKIE,{path:cookiePath,httpOnly:true,sameSite:'Strict',secure:true});
 const signedOut=revokePasskeyLiveSession(c);
 if(signedOut)deleteCookie(c,DEVICE_COOKIE,{httpOnly:true,secure:true,sameSite:'Lax',path:'/'});
 return c.json({locked:true,signedOut});
});
live.post('/api/live/selection',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId,accountId=body?.accountId;
 if(typeof id!=='string'||!id||id.length>128||!Number.isSafeInteger(accountId)||accountId<=0)return c.json({error:'Invalid Live account selection.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'Live connection unavailable.'},404);
 const known=mirrorAccounts.get(id);
 if(!known||known.owner!==user.id||!known.monitored.includes(accountId))return c.json({error:'Account not available in Live.'},409);
 saveLiveSelection(db,user.id,id,accountId);
 return c.json({selection:{connectionId:id,accountId}});
});

// Share the existing journal token inside the server only. Explicitly refuse
// expiry/rejection rather than calling Auth/loginKey or Auth/validate.
const mirrorActive=new Set<string>(),mirrorNext=new Map<string,{until:number;source:'local'|'provider';endpoint?:string;backoff?:boolean}>();
const mirrorSchedule=new AccountMirrorSchedule();
// Read-only stream reliability measurement per owner and connection (StreamShadowCheck).
const streamShadows=new Map<string,StreamShadowTracker>();
function streamShadow(db:Db,owner:string,id:string){
 const key=owner+'\n'+id;let tracker=streamShadows.get(key);
 if(!tracker){tracker=new StreamShadowTracker((counts,resolved)=>{try{recordStreamShadow(db,owner,id,counts,resolved);}catch{}});streamShadows.set(key,tracker);}
 return tracker;
}
// Pull the next account read forward (fresher, never staler); see AccountMirrorSchedule.
// Move the next full read forward within the scheduler's limits. The demand
// poll then starts it; wantMirror also starts it at once.
function pullMirror(id:string,reason:MirrorTrigger){
 const until=mirrorSchedule.request(id,reason,mirrorNext.get(id),mirrorActive.has(id));
 if(until!==null)mirrorNext.set(id,{...(mirrorNext.get(id)??{source:'local' as const}),until,backoff:false});
 return until;
}
function wantMirror(db:Db,encryptionKey:string,owner:string,id:string,reason:MirrorTrigger){
 const until=pullMirror(id,reason);
 if(until===null)return;
 const run=()=>void refreshManagedAccount(db,encryptionKey,owner,id).catch(()=>{});
 // Do not wait for the 1 s demand tick; refreshManagedAccount re-checks every gate.
 if(until<=Date.now())run();else setTimeout(run,until-Date.now()).unref();
}
// Short-lived authoritative successful snapshots, reusable by authorized
// browsers during the same provider refresh interval. Never renew their age.
type MirrorOutcome={status:200;response:Record<string,unknown>}|{status:401|403|409|502;error:string}|{status:429;code:'mirror_cooldown'|'provider_rate_limited';retryAfterMs:number;endpoint?:string};
const mirrorFlights=new SharedRefresh<MirrorOutcome>();
const mirrorResponses=new Map<string,{owner:string;token:string;monitorKey:string;at:number;until:number;revision:number;startedAt:number;startedWall?:number;response:Record<string,unknown>}>();
// Which quiet accounts a full read may skip (owner decision 2026-12-28).
const accountReadPlan=new AccountReadPlan();
const retainedUserHubs=new Map<string,{owner:string;version:string;monitorKey:string;accounts:number[];readyAt:number|null;lease:NonNullable<ReturnType<typeof projectXUserSessions.acquire>>;authorized:()=>boolean;ready:boolean;model:LiveAccountReadModel;terminal?:()=>import('../services/ProjectXServerHub').HubTerminal|null;reject:()=>void}>();
const mirrorRejectedTokens=new Map<string,string>();
const accountHubRetry=new Map<string,number>();
function sweepAccountHubs(){
 for(const [id,h] of retainedUserHubs)if(!h.authorized()||h.ready&&!h.lease.current()){
  if(h.authorized()&&h.ready){const terminal=h.terminal?.();accountHubRetry.set(id,Date.now()+Math.max(60000,terminal?.retryAfterMs??0));if(terminal?.code==='session-revoked')h.reject();}
  accountDemand.invalidate({owner:h.owner,sourceId:id});h.lease.release();retainedUserHubs.delete(id);
  // Changes may have been missed while it was closing: read soon, but only
  // for a browser that is still looking (a closed tab also ends the stream).
  if(h.authorized()&&mirrorSchedule.present(id))pullMirror(id,'stream-unsafe');
 }
 for(const [id,until] of accountHubRetry)if(until<=Date.now())accountHubRetry.delete(id);
}
// The server's own User stream is open and has applied every event since the
// last full read. Only then are full reads spaced out to 30 s and allowed to
// be that old (owner decision 2026-12-28, client/utils/accountFreshness.js).
function streamHealthy(id:string,owner:string,token:string,monitorKey:string){
 const h=retainedUserHubs.get(id);
 return !!h&&h.ready&&h.owner===owner&&h.version===token&&h.monitorKey===monitorKey&&h.lease.current()&&h.model.safe();
}
function observationStream(id:string,saved:{owner:string;token:string;monitorKey:string;response:Record<string,unknown>}){
 return streamHealthy(id,saved.owner,saved.token,saved.monitorKey)?streamPollMs(saved.response):null;
}
// The rows of the latest read for this connection, if it is still the scope.
function latestRows(id:string,owner:string,token:string,monitorKey:string):PlanRow[]{
 const s=mirrorResponses.get(id);
 return s&&s.owner===owner&&s.token===token&&s.monitorKey===monitorKey&&Array.isArray(s.response.snapshots)?s.response.snapshots as PlanRow[]:[];
}
function keptInLatestRead(id:string,accountId:number){
 const rows=mirrorResponses.get(id)?.response.snapshots;
 return Array.isArray(rows)&&rows.some((r:PlanRow)=>r.accountId===accountId&&r.carried===true);
}
// A stream event makes its account active; if the latest read kept its old
// result, read it now rather than at the next turn.
function streamTouched(db:Db,encryptionKey:string,owner:string,id:string,target:string,args:unknown){
 if(!Array.isArray(args)||!args[0]||typeof args[0]!=='object')return;
 const outer=args[0] as Record<string,unknown>,row=outer.data&&typeof outer.data==='object'?outer.data as Record<string,unknown>:outer;
 const accountId=Number(target==='GatewayUserAccount'?row.id:row.accountId);
 if(!Number.isSafeInteger(accountId)||accountId<=0)return;
 accountReadPlan.event(id,accountId);
 if(keptInLatestRead(id,accountId))wantMirror(db,encryptionKey,owner,id,'account-active');
}
const accountAccessRevision=()=>{const digest=readLiveAccessDigest();return digest?createHash('sha256').update(JSON.stringify(['live-account-demand-v1',digest])).digest('hex'):null;};
function validStoredAccountDemand(db:Db,d:StoredAccountDemand){
 const site=configuredDeviceSite(),store=liveAccountDemandStore(db);
 if(!site||d.accessRevision!==accountAccessRevision()||!store.matches(d)||!store.sessionValid(d,site,Date.now())||!liveProviderEnabled(db,d.sourceId))return false;
 const row=db.prepare("SELECT b.owner,p.username FROM broker_connections b JOIN projectx_connections p ON p.broker_connection_id=b.id WHERE b.id=? AND b.broker='projectx'").get(d.sourceId) as {owner:string;username:string}|undefined;
 return row?.owner===d.owner&&typeof row.username==='string'&&marketConnectionKey(row.username)===d.identity;
}
function retainStoredAccountDemand(db:Db,encryptionKey:string,d:StoredAccountDemand){
 return accountDemand.retain(d,d.device,d.expiresAt,()=>validStoredAccountDemand(db,d),d.websocket,()=>refreshManagedAccount(db,encryptionKey,d.owner,d.sourceId));
}
export async function pollLiveAccountDemand(db:Db,env:Env){
 deviceStore(db);const store=liveAccountDemandStore(db);
 for(const d of store.list()){if(validStoredAccountDemand(db,d))retainStoredAccountDemand(db,env.ENCRYPTION_KEY,d);else store.remove(d,d.device);}
 sweepAccountHubs();await accountDemand.poll();
}
const mirrorAccounts=new Map<string,{owner:string;ids:number[];monitored:number[];practiceEvidenceAccountIds:number[];managementAnchors:ManagementAnchor[];at:number;historyAfter:number|null}>();
// Local database only; deliberately independent of provider rate limits.
live.post('/api/live/journal-statistics',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId,accountId=body?.accountId;
 if(typeof id!=='string'||!id||id.length>128||!Number.isSafeInteger(accountId)||accountId<=0)return c.json({error:'Invalid Live account selection.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'Live connection unavailable.'},404);
 const known=mirrorAccounts.get(id);
 try{
  if(!localJournalAccountAllowed(known,user.id,accountId,monitorIds(db,id)))return c.json({error:'Account not available in Live.'},409);
  const px=await pxConnDb.findByBrokerConnectionId(db,id);
  if(!px)return c.json({error:'Journal connection unavailable.'},404);
  const stats=readProjectXJournalStatistics(db,user.id,id,accountId,px.reinstated_order_keys??[]);
  return c.json({...stats,connectionId:id,journalSelected:!!px.selected_accounts?.includes(accountId),autoSyncEnabled:!!px.auto_sync_enabled});
 }catch{return c.json({error:'Imported statistics unavailable.'},500);}
});
live.post('/api/live/journal-history',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId,accountId=body?.accountId,scope=body?.scope,page=body?.page,otherPage=body?.otherPage;
 if(typeof id!=='string'||!id||id.length>128||!Number.isSafeInteger(accountId)||accountId<=0||(scope!=='today'&&scope!=='month'&&scope!=='account')||!Number.isSafeInteger(page)||page<0||page>100000||!Number.isSafeInteger(otherPage)||otherPage<0||otherPage>100000)return c.json({error:'Invalid Live history selection.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'Live connection unavailable.'},404);
 const known=mirrorAccounts.get(id);
 try{
  if(!localJournalAccountAllowed(known,user.id,accountId,monitorIds(db,id)))return c.json({error:'Account not available in Live.'},409);
  const px=await pxConnDb.findByBrokerConnectionId(db,id);
  if(!px)return c.json({error:'Journal connection unavailable.'},404);
  const history=readProjectXJournalHistory(db,user.id,id,accountId,scope,page,otherPage,px.reinstated_order_keys??[]);
   return c.json({...history,reviewSummaries:projectXJournalReviewSummaries(db,user.id,id,accountId,history),connectionId:id});
 }catch{return c.json({error:'Imported trade history unavailable.'},500);}
});
// Optional chart evidence is local metadata, never authority for execution.
live.post('/api/live/entry-drawing-evidence',async c=>{
 if(!liveTradingExpiresAt(c))return c.json({error:'Trading authorization expired.'},403);
 if(!c.req.header('Content-Type')?.toLowerCase().startsWith('application/json'))return c.json({error:'JSON required.'},400);
 const raw=await c.req.text();if(Buffer.byteLength(raw,'utf8')>32768)return c.json({error:'Drawing observation too large.'},400);
 let body;try{body=JSON.parse(raw);}catch{return c.json({error:'Invalid drawing observation.'},400);}
 const value=validateLiveEntryDrawing(body);if(!value)return c.json({error:'Invalid drawing observation.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,value.connectionId);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,value.connectionId))return c.json({error:'Live connection unavailable.'},404);
 const known=mirrorAccounts.get(value.connectionId);
 if(!known||known.owner!==user.id||Date.now()-known.at>120000||!known.monitored.includes(value.accountId)||!known.practiceEvidenceAccountIds.includes(value.accountId))return c.json({error:'Practice account not available in Live.'},409);
 if(!liveTradingExpiresAt(c))return c.json({error:'Trading authorization expired.'},403);
 try{return saveLiveEntryDrawing(db,user.id,value)?c.json({saved:true}):c.json({error:'Original observation already exists.'},409);}
 catch{return c.json({error:'Could not save original drawing evidence.'},500);}
});
live.post('/api/live/entry-strategy-evidence',async c=>{
 if(!liveTradingExpiresAt(c))return c.json({error:'Trading authorization expired.'},403);
 if(!c.req.header('Content-Type')?.toLowerCase().startsWith('application/json'))return c.json({error:'JSON required.'},400);
 const raw=await c.req.text();if(Buffer.byteLength(raw,'utf8')>16384)return c.json({error:'Strategy observation too large.'},400);
 let body;try{body=JSON.parse(raw);}catch{return c.json({error:'Invalid strategy observation.'},400);}
 const value=validateLiveEntryStrategy(body);if(!value)return c.json({error:'Invalid strategy observation.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,value.connectionId);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,value.connectionId))return c.json({error:'Live connection unavailable.'},404);
 const known=mirrorAccounts.get(value.connectionId);
 if(!known||known.owner!==user.id||Date.now()-known.at>120000||!known.monitored.includes(value.accountId)||!known.practiceEvidenceAccountIds.includes(value.accountId))return c.json({error:'Practice account not available in Live.'},409);
 if(!liveTradingExpiresAt(c))return c.json({error:'Trading authorization expired.'},403);
 try{
  const result=saveLiveEntryStrategy(db,user.id,value);
  return result==='saved'?c.json({saved:true}):result==='invalid'?c.json({error:'Published strategy or answers unavailable.'},400):result==='conflict'?c.json({error:'Original observation already exists.'},409):c.json({error:'Live connection unavailable.'},404);
 }catch{return c.json({error:'Could not save original strategy evidence.'},500);}
});
// Local manual observation only; never submits or attributes an exit order.
live.post('/api/live/management-observation',async c=>{
 if(!c.req.header('Content-Type')?.toLowerCase().startsWith('application/json'))return c.json({error:'JSON required.'},400);
 const raw=await c.req.text();if(Buffer.byteLength(raw,'utf8')>4096)return c.json({error:'Observation too large.'},400);
 let body;try{body=JSON.parse(raw);}catch{return c.json({error:'Invalid observation.'},400);}
 const id=body?.connectionId,accountId=body?.accountId,anchorKey=body?.anchorKey,value=validateManagementObservation(body?.observation);
 if(typeof id!=='string'||!id||id.length>128||!Number.isSafeInteger(accountId)||accountId<=0||typeof anchorKey!=='string'||!/^[a-f0-9]{64}$/.test(anchorKey)||!value)return c.json({error:'Invalid observation.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'Live connection unavailable.'},404);
 const known=mirrorAccounts.get(id),now=Date.now();
 const anchor=known?.managementAnchors.find(a=>a.accountId===accountId&&a.key===anchorKey);
 if(!known||known.owner!==user.id||now-known.at>MANAGEMENT_MAX_AGE||!known.monitored.includes(accountId)||!known.practiceEvidenceAccountIds.includes(accountId)||!anchor||now-anchor.historyAt>MANAGEMENT_MAX_AGE)return c.json({error:'Fresh matching Practice position and execution history required.'},409);
 if(!liveRequestAuthorized(c))return c.json({error:'Live access revoked.'},403);
 try{
  const observation=saveLiveManagementObservation(db,user.id,id,anchor,value,now);
  return observation?c.json({observation}):c.json({error:'Observation could not be saved. Check strategy version and evidence limits.'},409);
 }catch{return c.json({error:'Management observation unavailable.'},500);}
});
live.post('/api/live/journal-drawing-evidence',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId,accountId=body?.accountId,positionKey=body?.positionKey,fingerprint=body?.fingerprint;
 if(typeof id!=='string'||!id||id.length>128||!Number.isSafeInteger(accountId)||accountId<=0||typeof positionKey!=='string'||!positionKey||positionKey.length>300||typeof fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(fingerprint))return c.json({error:'Invalid Live trade selection.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'Live connection unavailable.'},404);
 const known=mirrorAccounts.get(id);
 if(!known||known.owner!==user.id||Date.now()-known.at>120000||!known.monitored.includes(accountId))return c.json({error:'Account not available in Live.'},409);
 try{
  const px=await pxConnDb.findByBrokerConnectionId(db,id);if(!px)return c.json({error:'Journal connection unavailable.'},404);
  if(!liveRequestAuthorized(c))return c.json({error:'Live access revoked.'},403);
  const evidence=readProjectXJournalDrawingEvidence(db,user.id,id,accountId,positionKey,px.reinstated_order_keys??[],Date.now(),fingerprint);
  return evidence?c.json(evidence):c.json({error:'Imported trade unavailable.'},404);
 }catch{return c.json({error:'Original drawing evidence unavailable.'},500);}
});
// Retrospective notes only; use the read-only Live trust gate, never
// trading credentials or a provider request.
live.post('/api/live/journal-review',async c=>{
 const raw=await c.req.text();if(Buffer.byteLength(raw,'utf8')>65536)return c.json({error:'Review too large.'},400);
 let body;try{body=JSON.parse(raw);}catch{return c.json({error:'Invalid review.'},400);}
 const id=body?.connectionId,accountId=body?.accountId,positionKey=body?.positionKey,fingerprint=body?.fingerprint,action=body?.action;
 if(typeof id!=='string'||!id||id.length>128||!Number.isSafeInteger(accountId)||accountId<=0||typeof positionKey!=='string'||!positionKey||positionKey.length>300||typeof fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(fingerprint)||!['read','save'].includes(action)||!c.req.header('Content-Type')?.toLowerCase().startsWith('application/json'))return c.json({error:'Invalid Live review selection.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'Live connection unavailable.'},404);
 const known=mirrorAccounts.get(id);
 if(!known||known.owner!==user.id||Date.now()-known.at>120000||!known.monitored.includes(accountId))return c.json({error:'Account not available in Live.'},409);
 try{
  const px=await pxConnDb.findByBrokerConnectionId(db,id);if(!px)return c.json({error:'Journal connection unavailable.'},404);
  if(!liveRequestAuthorized(c))return c.json({error:'Live access revoked.'},403);
  const result=accessProjectXJournalReview(db,user.id,id,accountId,positionKey,fingerprint,action,body.review,px.reinstated_order_keys??[]);
  return 'error' in result?c.json({error:result.error},result.status):c.json(result);
 }catch{return c.json({error:'Live trade review unavailable.'},500);}
});
// Local-only canonical execution evidence, independent of table pages.
live.post('/api/live/journal-chart-executions',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId,accountId=body?.accountId;
 if(typeof id!=='string'||!id||id.length>128||!Number.isSafeInteger(accountId)||accountId<=0)return c.json({error:'Invalid Live account selection.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'Live connection unavailable.'},404);
 const known=mirrorAccounts.get(id);
 try{
  if(!localJournalAccountAllowed(known,user.id,accountId,monitorIds(db,id)))return c.json({error:'Account not available in Live.'},409);
  const px=await pxConnDb.findByBrokerConnectionId(db,id);
  if(!px)return c.json({error:'Journal connection unavailable.'},404);
  return c.json({...readProjectXJournalChartExecutions(db,user.id,id,accountId,px.reinstated_order_keys??[]),connectionId:id});
 }catch{return c.json({error:'Imported chart executions unavailable.'},500);}
});
function monitorIds(db:Db,id:string):number[]|null{
 const row=db.prepare('SELECT account_ids_json FROM projectx_monitor_settings WHERE broker_connection_id=?').get(id) as {account_ids_json:string}|undefined;
 if(!row)return null;
 const value=normalizeMonitorIds(JSON.parse(row.account_ids_json));
 if(value===undefined)throw Error('Invalid monitor preferences.');
 return value;
}
live.post('/api/live/mirror-settings',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId;
 if(typeof id!=='string'||!id||id.length>128)return c.json({error:'Select a TopstepX connection.'},400);
 const ids=normalizeMonitorIds(body?.accountIds);
 if(ids===undefined)return c.json({error:'Invalid monitored accounts.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'TopstepX connection not found.'},404);
 const known=mirrorAccounts.get(id);
 if(!known||known.owner!==user.id||Date.now()-known.at>120_000||(ids!==null&&ids.some(a=>!known.ids.includes(a))))return c.json({error:'Refresh the account list before changing monitoring.'},409);
 db.prepare('INSERT INTO projectx_monitor_settings(broker_connection_id,account_ids_json) VALUES(?,?) ON CONFLICT(broker_connection_id) DO UPDATE SET account_ids_json=excluded.account_ids_json').run(id,JSON.stringify(ids));
 return c.json({accountIds:ids});
});
// The trader's own switch per Combine or XFA (docs/LIVE-COMBINE-XFA.md). It
// sends nothing to TopstepX; orders still leave only the trader's device.
live.post('/api/live/trading-accounts',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId;
 if(typeof id!=='string'||!id||id.length>128)return c.json({error:'Select a TopstepX connection.'},400);
 const choice=parseTradingChoice(body);
 if(!choice)return c.json({error:'Choose the account size, or enter your own limit from 0.1 to 150 minis.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'TopstepX connection not found.'},404);
 const known=mirrorAccounts.get(id),account=(mirrorResponses.get(id)?.response.accounts as {id:number;tradingType:string|null}[]|undefined)?.find(a=>a.id===choice.accountId);
 if(!known||known.owner!==user.id||Date.now()-known.at>120_000||!known.ids.includes(choice.accountId)||!account)return c.json({error:'Refresh the account list first.'},409);
 if(choice.enabled&&account.tradingType===null)return c.json({error:'Only Combine and XFA accounts can be turned on.'},409);
 saveTradingChoice(db,id,choice);
 // Off counts at once; on needs a new, complete account read.
 if(!choice.enabled)known.practiceEvidenceAccountIds=known.practiceEvidenceAccountIds.filter(a=>a!==choice.accountId);
 wantMirror(db,c.env.ENCRYPTION_KEY,user.id,id,'trading-changed');
 return c.json({accountId:choice.accountId,enabled:choice.enabled,maxMinis:choice.maxTenths===null?null:choice.maxTenths/10,accountSize:choice.accountSize});
});
// WebSockets are an explicit read-only test mode. Never open either hub
// for REST connections or silently re-authenticate on a stream failure.
live.post('/api/live/mirror-events',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId;
 if(body?.transport!=='websocket'||typeof id!=='string'||!id||id.length>128)return c.json({error:'Explicit WebSocket mode required.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'Live connection unavailable.'},404);
 const known=mirrorAccounts.get(id);
 if(!known||known.owner!==user.id||Date.now()-known.at>120000)return c.json({error:'Read an account snapshot before streaming.'},409);
 const px=await pxConnDb.findByBrokerConnectionId(db,id);
 if(!px?.access_token||!validMirrorTokenExpiry(px.token_expires_at))return c.json({error:'Stored journal session expired.'},401);
 const token=await decrypt(px.access_token,c.env.ENCRYPTION_KEY);
 if(typeof px.username!=='string'||!px.username.trim())return c.json({error:'Stored provider identity unavailable.'},401);
 const userHubKey=marketConnectionKey(px.username),ownerId=user.id,encryptedToken=px.access_token,accountsKey=JSON.stringify([...known.monitored].sort((a,b)=>a-b));
 const providerAuthorized=()=>{const owner=db.prepare('SELECT owner FROM broker_connections WHERE id=? AND broker=\'projectx\'').get(id) as {owner:string}|undefined;const p=db.prepare('SELECT username FROM projectx_connections WHERE broker_connection_id=?').get(id) as {username:string}|undefined;const current=mirrorAccounts.get(id);return owner?.owner===ownerId&&typeof p?.username==='string'&&marketConnectionKey(p.username)===userHubKey&&liveProviderEnabled(db,id)&&liveStoredTokenCurrent(db,id,encryptedToken)&&!!current&&JSON.stringify([...current.monitored].sort((a,b)=>a-b))===accountsKey;};
 const accessAuthorized=()=>liveRequestAuthorized(c)&&liveProviderEnabled(db,id);
 const authorized=()=>accessAuthorized()&&liveStoredTokenCurrent(db,id,px.access_token!);
 if(!accessAuthorized())return c.json({error:'Live access unavailable.'},403);
 const tokenState=liveStoredTokenState(db,id,px.access_token!);
 if(tokenState==='renewed')return c.json({error:'Stored provider session renewed.'},409);
 if(tokenState==='expired')return c.json({error:'Stored journal session expired.'},401);
 c.header('X-Accel-Buffering','no');
 // An open user relay marks a connected browser for the account scheduler.
 if(mirrorSchedule.streamOpened(id)&&accountDemand.active({owner:ownerId,sourceId:id}))wantMirror(db,c.env.ENCRYPTION_KEY,ownerId,id,'viewer-returned');
 let viewerClosed=false;const closeViewer=()=>{if(!viewerClosed){viewerClosed=true;mirrorSchedule.streamClosed(id);}};
 return streamSSE(c,async stream=>{
  const controller=new AbortController(),events=createUserMirrorEvents(known.monitored),wake=createUserRelayWake(controller.signal),timing=createUserRelayTiming();
  let hub:Awaited<ReturnType<typeof connectUserMirror>>|undefined,lease:ReturnType<typeof projectXUserSessions.acquire>=null;
  const send=async(status:string,reason?:string)=>{const batch=events.drain();await timing.write(relayTiming=>stream.writeSSE({data:JSON.stringify({status,...batch,relayTiming,...(reason==='Stored provider session renewed'?{revoked:false}:{}),...(reason?{reason}:{})})}));};
  const event=(target:string,args:unknown,observed:Parameters<typeof timing.observe>[0])=>{timing.observe(observed);events.event(target,args);if(target==='GatewayLogout')expireLiveProviderToken(db,id,px.access_token!);wake.notify();};
  stream.onAbort(()=>{controller.abort();lease?.release();closeViewer();});
  try{
   await send('connecting');
   lease=projectXUserSessions.acquire({key:userHubKey,owner:user.id,sourceId:id,version:px.access_token!,token,accounts:known.monitored,providerAuthorized,observe:(target,args)=>recordImportWake(db,ownerId,id,encryptedToken,known.monitored,target,args)},()=>!controller.signal.aborted&&authorized()&&providerAuthorized(),event);
   if(!lease){await send('disconnected','User subscription unavailable');return;}
   hub=await lease.ready;
   // Adopt the already shared provider hub. The scheduler also maintains
   // this read-only consumer when there are no browser relays.
   void ensureManagedUserHub(db,c.env.ENCRYPTION_KEY,ownerId,id,px,token).catch(()=>{});
   if(!events.revoked()&&authorized()&&hub.isOpen())await send('connected');let last=Date.now(),lastUnknown=0;
   while(!controller.signal.aborted&&hub.isOpen()&&authorized()&&providerAuthorized()&&!events.revoked()){
    await wake.wait(250);
    // Keep idle authorization checks; coalesce a burst to at most 40 frames/s.
    const spacing=25-(Date.now()-last);if(spacing>0)await stream.sleep(spacing);
    if(controller.signal.aborted||!hub.isOpen()||!authorized()||!providerAuthorized()||events.revoked())break;
    const batch=events.drain();
    if(batch.dirty||batch.revoked||batch.diagnostics.unrecognizedCount!==lastUnknown||Date.now()-last>=10000){await timing.write(relayTiming=>stream.writeSSE({data:JSON.stringify({status:batch.revoked?'revoked':'connected',...batch,relayTiming})}));last=Date.now();lastUnknown=batch.diagnostics.unrecognizedCount;}
   }
   if(!controller.signal.aborted){
    const renewed=accessAuthorized()&&liveStoredTokenState(db,id,px.access_token!)==='renewed';
    await send(renewed?'disconnected':events.revoked()||!authorized()?'revoked':'disconnected',renewed?'Stored provider session renewed':hub.failureReason?.()??'Provider stream ended');
   }
  }catch(error){
   const terminal=liveHubTerminal(error);
   if(terminal?.code==='session-revoked')expireLiveProviderToken(db,id,px.access_token!);
   if(!controller.signal.aborted){
    const renewed=accessAuthorized()&&liveStoredTokenState(db,id,px.access_token!)==='renewed';
    await send(renewed?'disconnected':events.revoked()||terminal?.code==='session-revoked'||!authorized()?'revoked':'disconnected',renewed?'Stored provider session renewed':liveStreamFailure(error)).catch(()=>{});
   }
  }
  finally{controller.abort();lease?.release();closeViewer();}
 });
});

// Both interactive and scheduled reads share the exact same flight, token
// scope, provider budget, monitor preferences and reconciliation code.
function refreshAccountMirror(db:Db,encryptionKey:string,id:string,owner:string,px:NonNullable<Awaited<ReturnType<typeof pxConnDb.findByBrokerConnectionId>>>,encryptedToken:string,monitored:number[]|null,monitorKey:string,allowed:()=>boolean){
 // Every browser with the identical owner, token and monitored account
 // scope joins this promise. Individual disconnects cannot cancel it.
 const scope=JSON.stringify([owner,encryptedToken,monitorKey]),demandScope={owner,sourceId:id};
 return mirrorFlights.run(id,scope,async():Promise<MirrorOutcome>=>{
  const revision=accountDemand.revision(demandScope),startedAt=performance.now(),startedWall=Date.now();
  const retained=retainedUserHubs.get(id),model=retained?.owner===owner&&retained.version===encryptedToken&&retained.monitorKey===monitorKey?retained.model:null;
  const barrier=model?.barrier()??null;
  // Only a stream that was already open when the read started covers the
  // changes after it; one that reconnected during the read missed some.
  const hubAtStart=model&&retained!.ready?retained:null;
  if(!allowed())return {status:403,error:'Live account demand revoked.'};
  mirrorActive.add(id);mirrorSchedule.started(id);
  let delay=10_000,source:'local'|'provider'='local',endpoint:string|undefined,backoff=true;
  try{
   const token=await decrypt(encryptedToken,encryptionKey);
   if(!allowed())return {status:403,error:'Live account demand revoked.'};
   const authorizedFetch:typeof fetch=async(input,init)=>{if(!allowed())throw new MirrorError(502,'Live account demand revoked.');return mirrorProjectXFetch(input,init);};
   // Decided once the account list is in, against the latest rows and what
   // the stream has shown since. Only a stream open since before this read
   // started covers the accounts it skips; it must also be subscribed to them.
   const carry=(ids:number[])=>{
    const healthy=!!hubAtStart&&retainedUserHubs.get(id)===hubAtStart&&streamHealthy(id,owner,encryptedToken,monitorKey);
    // A kept result must have been read after this stream was ready: its
    // requests started at most MIRROR_REQUEST_TIMEOUT_MS before it arrived.
    const since=(hubAtStart?.readyAt??Infinity)+MIRROR_REQUEST_TIMEOUT_MS;
    const rows=latestRows(id,owner,encryptedToken,monitorKey).filter(r=>typeof r.receivedAt==='number'&&r.receivedAt>=since),projected=(hubAtStart?.model.project()?.snapshots??rows) as PlanRow[];
    return accountReadPlan.carry(id,ids.filter(a=>hubAtStart?.accounts.includes(a)),rows,projected,healthy,mirrorSchedule.cadence(id,STREAM_POLL_MS)) as Map<number,Record<string,unknown>>;
   };
   // Read when the accounts arrive, so a switch turned off meanwhile counts.
   const mayTrade=(accountId:number,name:string)=>mayTradeAccount(readTradingChoices(db,id),px.account_settings,accountId,name);
   const result=await readProjectXMirror(token,AbortSignal.timeout(60_000),authorizedFetch,Date.now,monitored,mirrorAccounts.get(id)?.historyAfter??null,carry,mayTrade);
   // Same cadence while a browser is connected; slower only when none is.
   delay=mirrorSchedule.cadence(id,result.minPollMs);
   const current=await brokerDb.findById(db,id);
   if(!allowed()||!current||current.owner!==owner||current.broker!=='projectx'||!liveProviderEnabled(db,id))return {status:403,error:'Live access has been revoked.'};
   if(liveStoredTokenState(db,id,encryptedToken)!=='current'||JSON.stringify(monitorIds(db,id))!==monitorKey)return {status:409,error:'Provider account scope changed; refresh again.'};
   const managementAnchors=refreshManagementAnchors(mirrorAccounts.get(id)?.managementAnchors??[],result.history,result.snapshots,result.practiceEvidenceAccountIds,Date.now());
   mirrorAccounts.set(id,{owner,ids:result.accounts.map(a=>a.id),monitored:result.accounts.filter(a=>a.monitored).map(a=>a.id),practiceEvidenceAccountIds:result.practiceEvidenceAccountIds,managementAnchors,at:Date.now(),historyAfter:result.history?.accountId??null});
   const choices=readTradingChoices(db,id),accounts=result.accounts.map(a=>{
    const setting=px.account_settings?.[String(a.id)],type=tradingType(a.name,px.account_settings,a.id),choice=choices.get(a.id);
    return {...a,tradingType:type,tradingEnabled:type!==null&&choice?.enabled===true,maxMinis:choice?.maxMinis??null,accountSize:choice?.accountSize??null,practiceEligible:result.practiceEvidenceAccountIds.includes(a.id),displayName:setting?.displayName?.trim()||a.name,configuredType:setting?.type??null,currencyCode:setting?.currencyCode??'USD',journalSelected:!!px.selected_accounts?.includes(a.id)};
   });
   const {practiceEvidenceAccountIds:_practiceEvidenceAccountIds,...publicResult}=result;
   const previous=mirrorResponses.get(id),allowedAccounts=new Set(result.accounts.filter(a=>a.monitored).map(a=>a.id));
   type History=NonNullable<typeof result.history>;
   const histories=new Map<number,History>();
   if(previous?.owner===owner&&previous.token===encryptedToken&&previous.monitorKey===monitorKey&&Array.isArray(previous.response.histories))for(const h of previous.response.histories as History[])if(allowedAccounts.has(h.accountId))histories.set(h.accountId,h);
   if(result.history&&allowedAccounts.has(result.history.accountId))histories.set(result.history.accountId,result.history);
   const streamed=!!hubAtStart&&retainedUserHubs.get(id)===hubAtStart&&streamHealthy(id,owner,encryptedToken,monitorKey);
   const response={...publicResult,accounts,histories:[...histories.values()],managementAnchors:managementAnchors.map(publicManagementAnchor),...(streamed?{streamPollMs:STREAM_POLL_MS}:{})};
   if(mirrorResponses.size>=128&&!mirrorResponses.has(id))mirrorResponses.delete(mirrorResponses.keys().next().value!);
   const currentHub=retainedUserHubs.get(id);
   if(currentHub?.owner===owner&&currentHub.version===encryptedToken&&currentHub.monitorKey===monitorKey)currentHub.model.publish(response,currentHub.model===model?barrier:null,startedWall);
   // Still healthy once this read is applied: the next one can wait longer.
   // Otherwise the read loses its mark and the ordinary limits apply.
   if(streamed&&!streamHealthy(id,owner,encryptedToken,monitorKey))delete (response as Record<string,unknown>).streamPollMs;
   if(streamed&&streamHealthy(id,owner,encryptedToken,monitorKey))delay=mirrorSchedule.cadence(id,Math.max(result.minPollMs,STREAM_POLL_MS));
   mirrorResponses.set(id,{owner,token:encryptedToken,monitorKey,at:Date.now(),until:Date.now()+delay,revision,startedAt,startedWall,response});
   mirrorRejectedTokens.delete(id);accountBaselineWaiters.notify(demandScope);
   backoff=false;
   return {status:200,response};
  }catch(e){
   accountDemand.invalidate(demandScope);
   if(e instanceof ProjectXBudgetError){delay=e.retryAfterMs;source=e.source;endpoint=e.source==='provider'?e.route:undefined;return {status:429,code:source==='provider'?'provider_rate_limited':'mirror_cooldown',retryAfterMs:delay,endpoint};}
   if(e instanceof MirrorError){
    if(e.status===429){delay=e.retryAfterMs??60_000;source='provider';endpoint=e.endpoint;return {status:429,code:'provider_rate_limited',retryAfterMs:delay,endpoint};}
    if(e.status===401){
     if(liveStoredTokenState(db,id,encryptedToken)==='renewed')return {status:409,error:'Stored provider session renewed; refresh again.'};
     if(e.providerStatus===401)expireLiveProviderToken(db,id,encryptedToken);
     if(mirrorRejectedTokens.size>=128&&!mirrorRejectedTokens.has(id))mirrorRejectedTokens.delete(mirrorRejectedTokens.keys().next().value!);
     mirrorRejectedTokens.set(id,encryptedToken);
     return {status:401,error:'Stored journal session rejected.'};
    }
   }
   delay=30_000;return {status:502,error:'Could not read the Topstep account snapshot.'};
  }finally{mirrorActive.delete(id);mirrorNext.set(id,{until:mirrorSchedule.finished(id,Date.now()+delay,backoff),source,endpoint,backoff});}
 });

}
// Maintain a read-only User Hub using the current journal token, never login.
async function ensureManagedUserHub(db:Db,encryptionKey:string,owner:string,id:string,px:NonNullable<Awaited<ReturnType<typeof pxConnDb.findByBrokerConnectionId>>>,providedToken?:string){
 const scope={owner,sourceId:id},version=px.access_token;
 sweepAccountHubs();
 if(!version||typeof px.username!=='string'||!px.username.trim()||!accountDemand.active(scope,true)||retainedUserHubs.has(id)||accountHubRetry.has(id)||mirrorRejectedTokens.get(id)===version||!liveStoredTokenCurrent(db,id,version))return;
 const known=mirrorAccounts.get(id),seed=mirrorResponses.get(id),monitorKey=JSON.stringify(monitorIds(db,id)),identity=marketConnectionKey(px.username);
 if(!known||known.owner!==owner||!seed||seed.owner!==owner||seed.token!==version||seed.monitorKey!==monitorKey||Date.now()-seed.at>120000)return;
 const accounts=[...known.monitored],accountsKey=JSON.stringify([...accounts].sort((a,b)=>a-b));
 const providerAuthorized=()=>{
  const row=db.prepare("SELECT b.owner,p.username FROM broker_connections b JOIN projectx_connections p ON p.broker_connection_id=b.id WHERE b.id=? AND b.broker='projectx'").get(id) as {owner:string;username:string}|undefined;
  const current=mirrorAccounts.get(id);
  return row?.owner===owner&&typeof row.username==='string'&&marketConnectionKey(row.username)===identity&&liveProviderEnabled(db,id)&&liveStoredTokenCurrent(db,id,version)&&JSON.stringify(monitorIds(db,id))===monitorKey&&!!current&&JSON.stringify([...current.monitored].sort((a,b)=>a-b))===accountsKey;
 };
 const keep=()=>accountDemand.active(scope,true)&&providerAuthorized(),reject=()=>expireLiveProviderToken(db,id,version);
 if(!keep())return;
 try{
  const token=providedToken??await decrypt(version,encryptionKey);
  if(!keep()||retainedUserHubs.has(id)||accountHubRetry.has(id))return;
  const shadow=streamShadow(db,owner,id);shadow.hubReady(null);
  const model=new LiveAccountReadModel(seed.response,shadow);
  const lease=projectXUserSessions.acquire({key:identity,owner,sourceId:id,version,token,accounts,providerAuthorized,observe:(target,args)=>recordImportWake(db,owner,id,version,accounts,target,args)},keep,(target,args)=>{
   if(target==='GatewayLogout')reject();
   // A compatible shared background subscription can cover a superset.
   if(['GatewayUserOrder','GatewayUserPosition','GatewayUserTrade'].includes(target)&&Array.isArray(args)&&args.length===1&&args[0]&&typeof args[0]==='object'){
    const outer=args[0] as Record<string,unknown>,row=outer.data&&typeof outer.data==='object'?outer.data as Record<string,unknown>:outer;
    if(Number.isSafeInteger(row.accountId)&&!accounts.includes(Number(row.accountId)))return;
   }
   streamTouched(db,encryptionKey,owner,id,target,args);
   if(!model.event(target,args)){accountDemand.invalidate(scope);wantMirror(db,encryptionKey,owner,id,'stream-unsafe');}
  },true);
  if(!lease){accountHubRetry.set(id,Date.now()+60000);return;}
  const entry={owner,version,monitorKey,accounts,readyAt:null as number|null,lease,authorized:keep,ready:false,model,reject,terminal:undefined as (()=>import('../services/ProjectXServerHub').HubTerminal|null)|undefined};
  retainedUserHubs.set(id,entry);
  void lease.ready.then(hub=>{entry.ready=true;entry.readyAt=Date.now();entry.terminal=()=>hub.terminal?.()??null;if(retainedUserHubs.get(id)===entry)shadow.hubReady(Date.now());
   if(retainedUserHubs.get(id)===entry&&!providedToken){accountDemand.invalidate(scope);wantMirror(db,encryptionKey,owner,id,'hub-ready');}sweepAccountHubs();
  }).catch(error=>{
   if(retainedUserHubs.get(id)!==entry)return;
   const terminal=liveHubTerminal(error);if(terminal?.code==='session-revoked')reject();
   accountHubRetry.set(id,Date.now()+Math.max(60000,terminal?.retryAfterMs??0));
   lease.release();retainedUserHubs.delete(id);accountDemand.invalidate(scope);
  });
 }catch{accountHubRetry.set(id,Date.now()+60000);}
}

async function refreshManagedAccount(db:Db,encryptionKey:string,owner:string,id:string){
 // A stream that closed must not keep reads spaced out.
 sweepAccountHubs();
 const scope={owner,sourceId:id};
 if(!accountDemand.active(scope)||mirrorActive.has(id)||(mirrorNext.get(id)?.until??0)>Date.now())return;
 const connection=await brokerDb.findById(db,id),px=await pxConnDb.findByBrokerConnectionId(db,id);
 if(!connection||connection.owner!==owner||connection.broker!=='projectx'||!px?.access_token||mirrorRejectedTokens.get(id)===px.access_token||!liveProviderEnabled(db,id)||!liveStoredTokenCurrent(db,id,px.access_token)||!accountDemand.active(scope))return;
 const encryptedToken=px.access_token,monitored=monitorIds(db,id),monitorKey=JSON.stringify(monitored);
 const allowed=()=>accountDemand.active(scope)&&liveProviderEnabled(db,id)&&liveStoredTokenCurrent(db,id,encryptedToken)&&JSON.stringify(monitorIds(db,id))===monitorKey;
 if(!allowed()||mirrorActive.has(id)||(mirrorNext.get(id)?.until??0)>Date.now())return;
 const flight=refreshAccountMirror(db,encryptionKey,id,owner,px,encryptedToken,monitored,monitorKey,allowed);
 if(flight){const result=await flight.promise;if(result.status===200)await ensureManagedUserHub(db,encryptionKey,owner,id,px);}
}
// The Position & Order Monitor's only access: keep the shared account reads
// going, see the latest one and ask for a fresh one. No trading function.
export function positionMonitorSource(db:Db,encryptionKey:string):AccountSource{
 const device='position-monitor';
 return {
  retain:(s,until,authorized)=>{accountDemand.retain(s,device,until,authorized,true,()=>refreshManagedAccount(db,encryptionKey,s.owner,s.sourceId));},
  release:s=>accountDemand.release(s,device),
  check:s=>wantMirror(db,encryptionKey,s.owner,s.sourceId,'monitor-check'),
  // The shared candle budget decides; a refused read is tried again later.
  price:async(s,contractId)=>{
   const scope={owner:s.owner,sourceId:s.sourceId},px=await pxConnDb.findByBrokerConnectionId(db,s.sourceId),version=px?.access_token;
   if(!version||!accountDemand.active(scope)||!liveProviderEnabled(db,s.sourceId)||!liveStoredTokenCurrent(db,s.sourceId,version)||!chartHistoryBudget.reserve().allowed)return null;
   try{return await readLatestPrice(await decrypt(version,encryptionKey),contractId,AbortSignal.timeout(12000));}
   catch(e){if(e instanceof MirrorError&&e.status===429)chartHistoryBudget.backoff(e.retryAfterMs??60000);return null;}
  },
  observe:s=>{
   const saved=mirrorResponses.get(s.sourceId);if(saved?.owner!==s.owner)return null;
   const hub=retainedUserHubs.get(s.sourceId),model=hub?.owner===s.owner&&hub.model.matches(saved.response)&&hub.model.safe()?hub.model:null;
   const view=(model?.project()??saved.response) as unknown as Observation;
   return {accounts:view.accounts.map(a=>({id:a.id,name:(a as {displayName?:string}).displayName??a.name,balance:a.balance,currencyCode:a.currencyCode})),snapshots:view.snapshots,histories:view.histories??[]};
  }};
}
// Stream reliability measurement for Trading Diagnostics (own data, read-only).
live.post('/api/live/stream-shadow',c=>c.json(readStreamShadow(c.get('db'),c.get('user').id)));
// Asked for by the trader in Trading Diagnostics: what TopstepX reports about
// each account. Read-only, nothing is stored and it grants no permission.
const accountChecks=new Map<string,number>();
live.post('/api/live/account-check',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId;
 if(typeof id!=='string'||!id||id.length>128)return c.json({error:'Select a TopstepX connection.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'TopstepX connection not found.'},404);
 const px=await pxConnDb.findByBrokerConnectionId(db,id);
 if(!px?.access_token||!validMirrorTokenExpiry(px.token_expires_at))return c.json({error:'Stored journal session expired or unavailable.'},401);
 const limited=(ms:number)=>{c.header('Retry-After',String(Math.ceil(ms/1000)));return c.json({error:'Wait a moment before checking again.'},429);};
 const wait=(accountChecks.get(id)??0)-Date.now();
 if(wait>0)return limited(wait);
 accountChecks.set(id,Date.now()+15000);
 try{
  const accounts=await checkProjectXAccounts(await decrypt(px.access_token,c.env.ENCRYPTION_KEY),px.account_settings??{},AbortSignal.any([c.req.raw.signal,AbortSignal.timeout(60_000)]));
  if(!liveRequestAuthorized(c)||!liveProviderEnabled(db,id))return c.json({error:'Live access has been revoked.'},403);
  return c.json({checkedAt:Date.now(),accounts:accounts.map(a=>({...a,displayName:px.account_settings?.[String(a.id)]?.displayName?.trim()||a.name}))});
 }catch(e){
  if(e instanceof ProjectXBudgetError)return limited(e.retryAfterMs);
  if(e instanceof MirrorError&&e.status===429)return limited(e.retryAfterMs??60_000);
  if(e instanceof MirrorError&&e.status===401)return c.json({error:'Stored journal session rejected.'},401);
  return c.json({error:'Could not read TopstepX accounts.'},502);
 }
});
live.post('/api/live/mirror-disconnect',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId,owner=c.get('user').id,device=accountDevice(c);
 if(typeof id!=='string'||!id||id.length>128||!device)return c.json({error:'Invalid account demand.'},400);
 liveAccountDemandStore(c.get('db')).remove({owner,sourceId:id},device);accountDemand.release({owner,sourceId:id},device);sweepAccountHubs();return c.json({released:true});
});

live.post('/api/live/mirror',async c=>{
 const requestedAt=performance.now();
 const body=await c.req.json().catch(()=>null),id=body?.connectionId;
 if(typeof id!=='string'||!id||id.length>128)return c.json({error:'Select a TopstepX connection.'},400);
 const db=c.get('db'),user=c.get('user'),owner=user.id;
 const connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==owner||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'TopstepX connection not found.'},404);
 const px=await pxConnDb.findByBrokerConnectionId(db,id);
 if(!px?.access_token||!validMirrorTokenExpiry(px.token_expires_at))return c.json({error:'Stored journal session expired or unavailable.'},401);
 const encryptedToken=px.access_token,monitored=monitorIds(db,id),monitorKey=JSON.stringify(monitored);
 const authorized=()=>liveRequestAuthorized(c)&&liveProviderEnabled(db,id)&&liveStoredTokenCurrent(db,id,encryptedToken)&&JSON.stringify(monitorIds(db,id))===monitorKey;
 if(!authorized())return c.json({error:'Live account scope changed; refresh again.'},409);
 const now=Date.now();
 for(const [key,entry] of mirrorNext)if(entry.until<=now&&!mirrorActive.has(key))mirrorNext.delete(key);
 for(const [key,value] of mirrorAccounts)if(now-value.at>120_000)mirrorAccounts.delete(key);
 for(const [key,value] of mirrorResponses)if(now-value.at>120000)mirrorResponses.delete(key);
 const limited=(code:'mirror_busy'|'mirror_cooldown'|'provider_rate_limited',retryAfterMs:number,endpoint?:string)=>{
  c.header('Retry-After',String(Math.ceil(retryAfterMs/1000)));
  return c.json({error:code==='provider_rate_limited'?'Topstep rate limit reached.':'Mirror refresh waiting.',code,retryAfterMs,...(endpoint?{endpoint}:{})},429);
 };
 const demandScope={owner,sourceId:id},device=body.managed===true?accountDevice(c):null,expiresAt=device?liveTradingExpiresAt(c):null;
 // The device's selected account is read every time (AccountReadPlan); one
 // that the latest read skipped is read now.
 const focus=Array.isArray(body.focusAccountIds)?body.focusAccountIds.filter((v:unknown)=>Number.isSafeInteger(v)&&(v as number)>0).slice(0,8) as number[]:[];
 if(body.managed===true)for(const a of focus)if(accountReadPlan.focus(id,a)&&keptInLatestRead(id,a))wantMirror(db,c.env.ENCRYPTION_KEY,owner,id,'account-active');
 const identity=typeof px.username==='string'&&px.username.trim()?marketConnectionKey(px.username):null;
 const retainAuthorized=()=>{const current=db.prepare("SELECT b.owner,p.username FROM broker_connections b JOIN projectx_connections p ON p.broker_connection_id=b.id WHERE b.id=? AND b.broker='projectx'").get(id) as {owner:string;username:string}|undefined;return !!identity&&current?.owner===owner&&typeof current.username==='string'&&marketConnectionKey(current.username)===identity&&liveRequestAuthorized(c)&&liveProviderEnabled(db,id)&&(liveTradingExpiresAt(c)??0)>Date.now();};
 let managed=false;
 if(device&&expiresAt!==null&&identity&&retainAuthorized()){
  if(passkeyLiveEnabled(c)){
   const accessRevision=accountAccessRevision(),site=configuredDeviceSite(),store=liveAccountDemandStore(db);
   if(accessRevision&&site){const d:StoredAccountDemand={...demandScope,device,identity,accessRevision,expiresAt,websocket:body.transport==='websocket'};
    if(store.sessionValid(d,site,now)&&(store.matches(d)||(body.enroll===true&&body.baseline!==true&&store.save(d))))managed=retainStoredAccountDemand(db,c.env.ENCRYPTION_KEY,d);
   }
  }else if(accountDemand.has(demandScope,device)||(body.enroll===true&&body.baseline!==true))managed=accountDemand.retain(demandScope,device,expiresAt,retainAuthorized,body.transport==='websocket',()=>refreshManagedAccount(db,c.env.ENCRYPTION_KEY,owner,id));
 }
 if(body.managed===true&&!managed&&body.enroll!==true)return c.json({error:'Account monitoring authorization unavailable.'},409);
 if(mirrorSchedule.seen(id)&&managed)wantMirror(db,c.env.ENCRYPTION_KEY,owner,id,'viewer-returned');
 const cooldown=mirrorNext.get(id),cached=mirrorResponses.get(id);
 const matching=!!cached&&cached.owner===owner&&cached.token===encryptedToken&&cached.monitorKey===monitorKey;
 const managedResponse=(response:Record<string,unknown>,current:boolean,independent=false,baselineTiming?:{baselineWaitMs:number;baselineCooldownMs:number})=>{
  const retained=retainedUserHubs.get(id),model=retained?.owner===owner&&retained.version===encryptedToken&&retained.monitorKey===monitorKey&&retained.model.matches(response)?retained.model:null;
  const fresh=current&&(!model||model.safe()),sharedSnapshot=!independent||!fresh;
  const saved=mirrorResponses.get(id),revision=accountDemand.revision(demandScope),managedVersion=JSON.stringify([saved?.at??0,saved?.startedAt??0,revision,model?.version()??-1]);
  // Diagnostic only. Do not change the current/fresh predicate, independent
  // barrier or scheduler. Report fixed categories instead of an unexplained
  // false flag; never expose revision numbers, scope or provider errors.
  const managedFault=fresh?null:model?.fault()??(!current?(!independent&&body.baseline!==true&&cooldown?.source==='provider'?'managed-provider-cooldown':saved?accountObservationFault(saved,revision,Date.now(),observationStream(id,saved))??'managed-not-current':'managed-no-observation'):'managed-not-current');
  if(!independent&&body.baseline!==true&&body.knownVersion===managedVersion)return c.json({managedSnapshot:true,managedCurrent:fresh,managedFault,managedVersion,unchanged:true,sharedSnapshot:true,nextPollMs:1000,accountReceivedAt:response.accountReceivedAt});
  return c.json({...response,managedSnapshot:true,managedCurrent:fresh,managedFault,managedVersion,managedView:model?.project()??null,sharedSnapshot,nextPollMs:sharedSnapshot?1000:response.nextPollMs,...(baselineTiming??{})});
 };
 if(managed&&mirrorRejectedTokens.get(id)===encryptedToken)return c.json({error:'Stored journal session rejected.'},401);
 if(body.baseline===true){
  if(!managed||body.transport!=='websocket')return c.json({error:'Authorized managed User stream required.'},409);
  const find=()=>{const s=mirrorResponses.get(id);return s&&s.owner===owner&&s.token===encryptedToken&&s.monitorKey===monitorKey&&s.startedAt>requestedAt?s:null;};
  // First baseline after open, wake or reconnect: read now instead of waiting
  // for the next scheduled read. The snapshot must still start after this request.
  if(body.initial===true)wantMirror(db,c.env.ENCRYPTION_KEY,owner,id,'baseline');
  const waitStarted=performance.now(),baselineCooldownMs=Math.max(0,(cooldown?.until??now)-now);
  // Long enough for the next read when the stream spaces them 30 s apart.
  const next=await accountBaselineWaiters.wait(demandScope,c.req.raw.signal,find,STREAM_POLL_MS+STREAM_GRACE_MS);
  const baselineWaitMs=Math.max(0,performance.now()-waitStarted);
  if(!authorized()||!retainAuthorized())return c.json({error:'Live account scope changed; refresh again.'},409);
  if(mirrorRejectedTokens.get(id)===encryptedToken)return c.json({error:'Stored journal session rejected.'},401);
  const saved=next??mirrorResponses.get(id);
  if(!saved||saved.owner!==owner||saved.token!==encryptedToken||saved.monitorKey!==monitorKey)return c.json({error:'Account baseline unavailable.'},409);
  return managedResponse(saved.response,currentAccountObservation(saved,accountDemand.revision(demandScope),Date.now(),observationStream(id,saved)),!!next,{baselineWaitMs,baselineCooldownMs});
 }
 // A warm managed reader never waits for the provider or starts a parallel
 // refresh. The scheduler owns subsequent provider requests.
 if(managed&&matching&&cached){return managedResponse(cached.response,cooldown?.source!=='provider'&&currentAccountObservation(cached,accountDemand.revision(demandScope),now,observationStream(id,cached)));}
 const reuse=(response:Record<string,unknown>,until:number)=>c.json({...response,sharedSnapshot:true,nextPollMs:Math.max(1000,until-Date.now()),minPollMs:Math.max(1000,until-Date.now())});
 if(cached&&cached.owner===owner&&cached.token===encryptedToken&&cached.until>now&&cooldown?.source!=='provider'&&cached.monitorKey===monitorKey)return reuse(cached.response,cached.until);
 if(cooldown&&cooldown.until>now&&!mirrorActive.has(id))return limited(cooldown.source==='provider'?'provider_rate_limited':'mirror_cooldown',cooldown.until-now,cooldown.endpoint);
 const flight=refreshAccountMirror(db,c.env.ENCRYPTION_KEY,id,owner,px,encryptedToken,monitored,monitorKey,()=>authorized()||accountDemand.active(demandScope)&&liveProviderEnabled(db,id)&&liveStoredTokenCurrent(db,id,encryptedToken)&&JSON.stringify(monitorIds(db,id))===monitorKey);
 if(!flight)return limited('mirror_busy',2000);
 const result=await flight.promise;
 if(!liveRequestAuthorized(c)||!liveProviderEnabled(db,id))return c.json({error:'Live access has been revoked.'},403);
 const current=await brokerDb.findById(db,id);
 if(!current||current.owner!==owner||current.broker!=='projectx')return c.json({error:'Live access has been revoked.'},403);
 if(result.status===401){
  if(liveStoredTokenState(db,id,encryptedToken)==='renewed')return c.json({error:'Stored provider session renewed; refresh again.'},409);
  return c.json({error:result.error},401);
 }
 if(!authorized())return c.json({error:'Live account scope changed; refresh again.'},409);
 if(result.status===429)return limited(result.code,result.retryAfterMs,result.endpoint);
 if(result.status!==200)return c.json({error:result.error},result.status);
 // A joining browser cannot use a pre-existing request as its own fresh
 // execution barrier. The original initiating reader retains that ability.
 if(managed){const saved=mirrorResponses.get(id);return managedResponse(result.response,!!saved&&currentAccountObservation(saved,accountDemand.revision(demandScope),Date.now(),observationStream(id,saved)));}
 return flight.joined?reuse(result.response,mirrorResponses.get(id)?.until??Date.now()):c.json(result.response);
});

// Market history has a distinct documented rate limit. Serialize requests
// per provider, cache discovery, and never authenticate or expose a bearer.
const chartSlots=new ChartRequestSlots(),chartNext=new Map<string,number>(),chartCatalogues=new ChartCatalogues();
// Reads the contract list for a request that found none (quiet period or
// server restart). Shared by simultaneous requests, so one closing reader
// must not cancel it for the others: it has its own time limit.
function ensureChartCatalogue(db:Db,owner:string,id:string,storedToken:string,token:string){
 return chartCatalogues.ensure(id,storedToken,async()=>{
  const at=Date.now(),contracts=await readChartContracts(token,AbortSignal.timeout(12000));
  try{observeProjectXContracts(db,owner,id,contracts,'catalogue',at);}catch{/* chart contracts remain usable */}
  return contracts;
 });
}
const chartHistoryBudget=createLiveChartRequestBudget();
const quietChecks=new MarketQuietChecks();
const archiveRejectedTokens=new Map<string,string>();
// No new login: only a still-authorized stored journal token for an
// enrolled market, with the same Live history gate.
let persistentArchiveRunning=false,archivePreferResearch=true;
export async function pollPersistentProjectXArchive(db:Db,env:Env){
 if(persistentArchiveRunning||!readLiveAccessDigest())return;
 const archive=existingProjectXArchive();if(!archive)return;
 persistentArchiveRunning=true;
 let admitted=false;
 try{
  const acquire=async(target:ArchiveTarget):Promise<ArchivePermit|null>=>{
    const {ownerId,connectionId:id}=target,at=Date.now(),digest=readLiveAccessDigest();
    const free=()=>!chartSlots.busy(id)&&(chartNext.get(id)??0)<=Date.now()&&!(mirrorNext.get(id)?.source==='provider'&&mirrorNext.get(id)!.until>Date.now());
    if(admitted||!digest||!free()||projectXGeneralBudget.backgroundWaitMs()>0||!archiveCollectionEnabled(archive,ownerId,id))return null;
    const connection=await brokerDb.findById(db,id),px=await pxConnDb.findByBrokerConnectionId(db,id);
    if(!connection||connection.owner!==ownerId||connection.broker!=='projectx'||!liveProviderEnabled(db,id)||!px?.access_token||!validMirrorTokenExpiry(px.token_expires_at,at))return null;
    const fingerprint=createHash('sha256').update(px.access_token).digest('hex');
    if(archiveRejectedTokens.get(id)===fingerprint)return null;
    const token=await decrypt(px.access_token,env.ENCRYPTION_KEY);
    if(!free()||!archiveCollectionEnabled(archive,ownerId,id)||readLiveAccessDigest()!==digest)return null;
    const admission=chartHistoryBudget.reserve(true);
    if(!admission.allowed)return null;
    if(!chartSlots.tryAcquire(id,true))return null;
    admitted=true;
    return {token,authorized:async()=>{
      const current=await brokerDb.findById(db,id),stored=await pxConnDb.findByBrokerConnectionId(db,id);
      return readLiveAccessDigest()===digest&&!!current&&current.owner===ownerId&&current.broker==='projectx'&&liveProviderEnabled(db,id)&&stored?.access_token===px.access_token&&validMirrorTokenExpiry(stored.token_expires_at);
     },release:()=>{chartSlots.release(id,true);},
     backoff:ms=>{chartHistoryBudget.backoff(ms);chartNext.set(id,Date.now()+ms);},
     rejectToken:()=>{archiveRejectedTokens.set(id,fingerprint);}};
   };
  // Chart continuity maintenance is scoped to existing authorized views,
  // including detached ones. It shares this poll's single provider admission.
  const at=Date.now();
  for(const [key,until] of recentCheckpoints)if(until<=at)recentCheckpoints.delete(key);
  if(at-lastRecentPrune>=3600000){try{recentLiveHistory().prune(at);lastRecentPrune=at;}catch{/* retry local maintenance next poll */}}
  for(const chart of chartViewLeases.activeCharts()){
   const {owner,sourceId:id,contractId}=chart,key=JSON.stringify([owner,id,contractId]);
   if(recentCheckpoints.has(key))continue;
   recentCheckpoints.set(key,at+60000);
   const px=await pxConnDb.findByBrokerConnectionId(db,id);
   if(!chart.authorized()||!px?.access_token||typeof px.username!=='string'||!liveStoredTokenCurrent(db,id,px.access_token))continue;
   const identity=marketConnectionKey(px.username),scope={owner,sourceId:id,contractId,version:px.access_token,identity},snapshot=chart.snapshot();
   if(!snapshot||snapshot.invalid)continue;
   try{recentLiveHistory().checkpoint({owner,sourceId:id,contractId,identity},snapshot,Date.now());}catch{/* never block provider delivery */}
   const plan=warmChartBaselines.planRepair(scope,snapshot,Date.now(),true);
   if(!plan)continue;
   const permit=await acquire({ownerId:owner,connectionId:id,contractId});if(!permit)continue;
   try{
    if(!chart.authorized()||!await permit.authorized())continue;
    const signal=AbortSignal.timeout(15000),batch=await readArchiveIntradayBatch(permit.token,contractId,'1m',plan.start,plan.end,signal,backgroundProjectXFetch);
    if(!signal.aborted&&chart.authorized()&&await permit.authorized()&&warmChartBaselines.commitRepair(scope,plan,batch,Date.now())){
     try{recordArchiveBatch(archive,owner,id,contractId,batch);}catch{/* recent prefix is independently durable */}
    }
   }catch(error){if(error instanceof MirrorError&&error.status===429)permit.backoff(Math.max(60000,error.retryAfterMs??60000));else if(error instanceof MirrorError&&error.status===401)permit.rejectToken();}
   finally{permit.release();}
   if(admitted)return;
  }
  if(admitted||projectXGeneralBudget.backgroundWaitMs()>0)return;
  // A metadata refresh consumes this poll's single provider step. Only
  // enrolled roots can be followed; unrelated catalogue entries are ignored.
  if(await discoverSelectedArchiveRoots(archive,acquire,(token,signal)=>readChartContracts(token,signal,backgroundProjectXFetch)))return;
  if(await collectArchiveRollEvidence(archive,acquire,async(token,contractId,start,end,signal)=>{
    const native:NativeArchiveBatch[]=[];
    await readChartHistoryPage(token,contractId,{timeframe:'1d',before:end,dailyMode:'older'},signal,fetch,Date.now,undefined,start,b=>native.push(b));
    if(native.length!==1)throw Error('Invalid roll evidence response.');return native[0];
  }))return;
  const collector=createPersistentArchiveCollector({acquire,
   read:(token,target,window,signal)=>readArchiveIntradayBatch(token,target.contractId,'1m',window.start,window.end,signal)
  });
  const preferResearch=archivePreferResearch;
  if(!preferResearch){
   await collector.step(archive);
   if(admitted){archivePreferResearch=true;return;}
  }
  // Alternate ordinary collection with research when both queues have
  // work, so a long research backfill cannot starve selected deliveries.
  if(await collectInitialArchiveHistory(archive,acquire,(token,id,signal)=>readExactChartContract(token,id,signal,backgroundProjectXFetch),async(token,contractId,start,end,signal)=>{
   const native:NativeArchiveBatch[]=[];
   await readChartHistoryPage(token,contractId,{timeframe:'1d',before:end,dailyMode:'older'},signal,fetch,Date.now,undefined,start,b=>native.push(b));
   if(native.length!==1)throw Error('Invalid initial daily response.');return native[0];
  })||await collectArchiveHourlyHistory(archive,acquire,(token,contractId,start,end,signal)=>
   readArchiveIntradayBatch(token,contractId,'1h',start,end,signal)
  )||await collectArchiveCandidateMinutes(archive,acquire,(token,contractId,start,end,signal)=>
   readArchiveIntradayBatch(token,contractId,'1m',start,end,signal)
  )){
   archivePreferResearch=false;
   return;
  }
  if(preferResearch)await collector.step(archive);
 }finally{persistentArchiveRunning=false;}
}
// Browser status polling and an explicit advanced pause control are local
// only. Retain the original step URL for cached clients; it no longer
// issues provider requests now that the server owns collection.
live.post('/api/live/market-archive-step',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId,contractId=body?.contractId;
 if(typeof id!=='string'||!id||id.length>128||contractId!==undefined&&(typeof contractId!=='string'||!contractId||contractId.length>128)||body.enabled!==undefined&&typeof body.enabled!=='boolean'||body.coverage!==undefined&&typeof body.coverage!=='boolean'||body.coverage===true&&contractId!==undefined||body.progressOnly!==undefined&&typeof body.progressOnly!=='boolean'||body.progressOnly===true&&(contractId!==undefined||body.coverage===true))return c.json({error:'Invalid archive settings.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'Live connection unavailable.'},404);
 if(!liveRequestAuthorized(c))return c.json({error:'Live access revoked.'},403);
 try{
  const archive=body.enabled!==undefined?getProjectXArchive():existingProjectXArchive();
  if(!archive)return c.json(body.progressOnly?{asOf:Date.now(),collectionEnabled:true,marketCount:0,markets:[],truncated:false}:{collectionEnabled:true,enrolled:0,...(contractId?{contractId,status:'not-selected'}:{})});
  if(body.enabled!==undefined)setArchiveCollectionEnabled(archive,user.id,id,body.enabled);
  if(body.progressOnly)return c.json(readArchiveProgressSummary(archive,user.id,id));
  const status=archiveCollectionStatus(archive,user.id,id,contractId,body.coverage===true);
  if(body.coverage===true){
   const dailyValidation=await readArchiveDailyValidation(archive,PROJECTX_PARQUET_DIR,user.id,id);
   if(!liveRequestAuthorized(c))return c.json({error:'Live access revoked.'},403);
   return c.json({...status,dailyValidation});
  }
  return c.json(status);
 }catch{return c.json({error:'Local history archive unavailable.'},502);}
});

// Local historical reads intentionally do not require the broker connection
// to exist or its token to be valid. Keep the existing Live trust gate and
// implicit local owner's scope; never accept a caller-supplied owner/path.
live.post('/api/live/market-archive-range',async c=>{
 const body=await c.req.json().catch(()=>null),user=c.get('user');
 if(!validArchiveRangeQuery(body))return c.json({error:'Invalid archive range.'},400);
 try{
  const archive=existingProjectXArchive();
  if(!archive)return c.json({error:'No local history archive.'},404);
  const result=await readHybridArchiveRange(archive,PROJECTX_PARQUET_DIR,user.id,body);
  if(!liveRequestAuthorized(c))return c.json({error:'Live access revoked.'},403);
  return c.json(result);
 }catch{return c.json({error:'Local archive range unavailable.'},502);}
});

// Explicit local-only preview. Never pass this result into market-bars or
// register a live map. Limit concurrent expensive cold-archive reads.
const representativePreviewActive=new Set<string>();
const representativeMaps=new Map<string,{at:number;map:RepresentativeIntradayMap|null}>();
async function currentRepresentativeMap(owner:string,connectionId:string,anchor:string){
 const key=JSON.stringify([owner,connectionId,anchor]),cached=representativeMaps.get(key);
 if(cached&&Date.now()-cached.at<60000)return cached.map;
 const archive=existingProjectXArchive();
 const map=archive?await readRepresentativeIntradayMap(archive,PROJECTX_PARQUET_DIR,owner,connectionId,anchor):null;
 representativeMaps.delete(key);representativeMaps.set(key,{at:Date.now(),map});
 while(representativeMaps.size>32)representativeMaps.delete(representativeMaps.keys().next().value!);
 return map;
}
live.post('/api/live/market-continuous-preview',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId,anchor=body?.contractId,user=c.get('user');
 const timeframe=body?.timeframe??'1d';
 if(typeof id!=='string'||!id||id.length>128||!projectXMarketKey(anchor)||!['1d','1h','2h','4h'].includes(timeframe))return c.json({error:'Invalid preview selection.'},400);
 const key=JSON.stringify([user.id,id]);
 if(representativePreviewActive.has(key))return c.json({error:'A preview is already loading.'},409);
 representativePreviewActive.add(key);
 try{
  const archive=existingProjectXArchive();
  if(!archive)return c.json({error:'No local history archive.'},404);
  const result=timeframe==='1d'?await readRepresentativeDailyPreview(archive,PROJECTX_PARQUET_DIR,user.id,id,anchor):await readRepresentativeHourlyPreview(archive,PROJECTX_PARQUET_DIR,user.id,id,anchor,timeframe);
  if(!liveRequestAuthorized(c))return c.json({error:'Live access revoked.'},403);
  if(!result)return c.json({error:'No completed local candidate.'},404);
  return c.json(result);
 }catch{return c.json({error:'Local continuous preview unavailable.'},502);}
 finally{representativePreviewActive.delete(key);}
});

// Explicit local coverage inventory. Shares the preview's bounded scope
// and admission guard; no provider requests, scheduler changes or chart approval.
live.post('/api/live/market-intraday-coverage',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId,user=c.get('user');
 if(typeof id!=='string'||!id||id.length>128)return c.json({error:'Invalid coverage selection.'},400);
 const key=JSON.stringify([user.id,id]);
 if(representativePreviewActive.has(key))return c.json({error:'A local history report is already loading.'},409);
 representativePreviewActive.add(key);
 try{
  const archive=existingProjectXArchive();
  if(!archive)return c.json({error:'No local history archive.'},404);
  const result=await readRepresentativeIntradayCoverage(archive,PROJECTX_PARQUET_DIR,user.id,id);
  if(!liveRequestAuthorized(c))return c.json({error:'Live access revoked.'},403);
  return c.json(result);
 }catch{return c.json({error:'Local intraday coverage unavailable.'},502);}
 finally{representativePreviewActive.delete(key);}
});

// Explicit local verified-map registration; no provider session or history fetch.
live.post('/api/live/market-registry',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId,action=body?.action;
 if(typeof id!=='string'||!id||id.length>128||!['inspect','register-mgc','inspect-mnq','register-mnq'].includes(action))return c.json({error:'Invalid market registry request.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'Live connection unavailable.'},404);
 if(!liveRequestAuthorized(c))return c.json({error:'Live access revoked.'},403);
 try{return c.json(action==='register-mgc'?registerSampleVerifiedMgcMap(db,user.id,id):action==='register-mnq'?registerSampleVerifiedMnqMap(db,user.id,id):{status:'inspected',...(action==='inspect-mnq'?inspectMnqRegistry(db,user.id,id):inspectMgcRegistry(db,user.id,id))});}
 catch{return c.json({error:'Market registry unavailable.'},500);}
});
for(const kind of ['market-catalogue','market-bars','market-history-probe'] as const)live.post('/api/live/'+kind,async c=>{
 const started=performance.now();let providerMs=0;
 const captureProvider=(ms:number)=>{providerMs=ms;};
 const timing=(source:'provider'|'cache',readAt:number)=>({source,serverMs:Math.max(0,Math.round(performance.now()-started)),providerMs,normalizeMs:Math.max(0,Math.round(performance.now()-readAt-providerMs))});
 const body=await c.req.json().catch(()=>null),id=body?.connectionId;
 if(typeof id!=='string'||!id||id.length>128)return c.json({error:'Select a TopstepX connection.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'TopstepX connection not found.'},404);
 const now=Date.now();
 chartCatalogues.prune(key=>chartSlots.busy(key)||(chartNext.get(key)??0)>=now-60000);
 for(const [key,until] of chartNext)if(until<=now&&!chartSlots.busy(key))chartNext.delete(key);
 const throttle=(ms:number,code:string)=>{c.header('Retry-After',String(Math.ceil(ms/1000)));return c.json({error:'Market data refresh waiting.',code,retryAfterMs:ms},429);};
 // A warm initial snapshot is local-only and does not consume a provider budget.
 if(kind==='market-bars'&&body.warm===true&&body.initial===true&&body.history===undefined&&body.completedMinute===undefined&&typeof body.contractId==='string'&&chartCatalogues.get(id)?.contracts.some(x=>x.id===body.contractId)){
  const px=await pxConnDb.findByBrokerConnectionId(db,id);
  if(px?.access_token&&typeof px.username==='string'&&liveRequestAuthorized(c)&&liveProviderEnabled(db,id)&&liveStoredTokenCurrent(db,id,px.access_token)){
   const scope={owner:user.id,sourceId:id,contractId:body.contractId,version:px.access_token,identity:marketConnectionKey(px.username)};
   const snapshot=projectXMarketSessions.snapshot({db,owner:user.id,sourceId:id,username:px.username,encryptedToken:px.access_token},body.contractId);
   const ready=warmChartBaselines.read(scope,snapshot)??warmChartBaselines.readCompleted(scope,Date.now());
   if(ready)return c.json({...ready,timing:timing('cache',performance.now())});
  }
 }
 const accountCooldown=mirrorNext.get(id);
 if(accountCooldown?.source==='provider'&&accountCooldown.until>now)return throttle(accountCooldown.until-now,'provider_rate_limited');
 // Candle loads share a small number of slots; catalogue and probes run alone.
 // A request without a free slot waits briefly in line instead of failing.
 const exclusive=kind!=='market-bars';
 if(chartSlots.busy(id))chartHistoryBudget.deferBackground(5_000);
 if(!await chartSlots.acquire(id,exclusive,CHART_SLOT_WAIT_MS,c.req.raw.signal)){
  // Leave a foreground retry a clear turn after the current requests.
  chartHistoryBudget.deferBackground(5_000);
  return throttle(1500,'mirror_busy');
 }
 const next=chartNext.get(id)??0;
 if(next>Date.now()){chartSlots.release(id,exclusive);return throttle(next-Date.now(),'mirror_cooldown');}
 let delay=0,attemptedToken:string|null=null;
 try{
  const px=await pxConnDb.findByBrokerConnectionId(db,id);
  if(!px?.access_token||!validMirrorTokenExpiry(px.token_expires_at))return c.json({error:'Stored journal session expired or unavailable.'},401);
  attemptedToken=px.access_token;
  let cached=chartCatalogues.get(id);
  const token=await decrypt(px.access_token,c.env.ENCRYPTION_KEY);
  const signal=AbortSignal.any([c.req.raw.signal,AbortSignal.timeout(15000)]);
  if(kind==='market-history-probe'){
   if(!validMgcHistoricalProbe(body.probe)&&!validMnqHistoricalProbe(body.probe)&&!validIntradayHistoricalProbe(body.probe))return c.json({error:'Invalid fixed historical diagnostic step.'},400);
   if(body.probe.step!=='contract'){
    const admission=chartHistoryBudget.reserve();
    if(!admission.allowed)return throttle(admission.retryAfterMs,admission.providerBackoff?'provider_rate_limited':'chart_budget');
   }else delay=1000;
   const report=validMgcHistoricalProbe(body.probe)?await readMgcHistoricalProbe(token,body.probe,signal):validMnqHistoricalProbe(body.probe)?await readMnqHistoricalProbe(token,body.probe,signal):await readIntradayHistoricalProbe(token,body.probe,signal);
   if(!liveRequestAuthorized(c)||!liveProviderEnabled(db,id))return c.json({error:'Live access revoked.'},403);
   if(body.probe.step==='contract'&&report.status==='available'&&typeof report.name==='string'&&typeof report.activeContract==='boolean'){
    try{const saved=observeProjectXContracts(db,user.id,id,[{id:body.probe.contractId,name:report.name,activeContract:report.activeContract,tickSize:typeof report.tickSize==='number'?report.tickSize:null,tickValue:typeof report.tickValue==='number'?report.tickValue:null,symbolId:typeof report.symbolId==='string'?report.symbolId:null}],'exact-lookup',now);report.registryStatus=saved.recorded?'recorded':'not-updated';}catch{report.registryStatus='unavailable';}
   }
   return c.json(report);
  }
  const readAt=performance.now(),catalogueCached=!!cached&&now-cached.at<5*60_000;
  const result=kind==='market-catalogue'?{contracts:catalogueCached&&cached?cached.contracts:await readChartContracts(token,signal,foregroundProjectXFetch,captureProvider)}:null;
  if(!liveRequestAuthorized(c)||!liveProviderEnabled(db,id))return c.json({error:'Live access revoked.'},403);
  if(liveStoredTokenState(db,id,px.access_token)!=='current')return c.json({error:'Provider session changed; refresh chart.'},409);
  if(result){
   let registryStatus='not-refreshed';
   if(!catalogueCached){
    chartCatalogues.set(id,result.contracts);
    try{observeProjectXContracts(db,user.id,id,result.contracts,'catalogue',now);registryStatus='recorded';}catch{registryStatus='unavailable';}
    try{const archive=existingProjectXArchive();if(archive)followSelectedArchiveRoots(archive,user.id,id,result.contracts,now);}catch{/* chart catalogue remains usable */}
   }else delay=0;
   const continuousHistories=[];
   for(const contract of result.contracts){
    if(!contract.activeContract)continue;
    try{const map=readVerifiedProjectXLiveMap(db,user.id,id,contract);if(map){const native=verifiedNativeIntradayScope(map);continuousHistories.push({contractId:map.contractId,version:map.version,firstTradingDate:map.firstTradingDate,endTradingDateExclusive:map.endTradingDateExclusive,...(native?{nativeIntraday:{firstHourUtc:native.firstHourUtc,timeframes:native.timeframes}}:{})});}}catch{/* unavailable map: exact-contract source remains available */}
   }
   // Preserve the legacy single MGC field for clients from the earlier release.
   const continuousHistory=continuousHistories.find(m=>m.contractId==='CON.F.US.MGC.G27')??null;
   return c.json({...result,continuousHistory,continuousHistories,registryStatus,archiveSupported:true,timing:timing(catalogueCached?'cache':'provider',readAt)});
  }
  if(typeof body.contractId!=='string'||!body.contractId||body.contractId.length>128||typeof body.initial!=='boolean')return c.json({error:'Select an available provider contract.'},400);
  if(!cached){
   cached=await ensureChartCatalogue(db,user.id,id,px.access_token,token);
   if(!liveRequestAuthorized(c)||!liveProviderEnabled(db,id))return c.json({error:'Live access revoked.'},403);
  }
  if(!cached.contracts.some(x=>x.id===body.contractId))return c.json({error:'Select an available provider contract.'},400);
  if(body.completedMinute!==undefined&&(!Number.isSafeInteger(body.completedMinute)||body.initial||body.completedMinute%60000!==0||body.completedMinute<Date.now()-86400000||body.completedMinute+60000>Date.now()))return c.json({error:'Invalid completed candle request.'},400);
  if(body.history!==undefined&&(body.initial||body.completedMinute!==undefined||!validChartHistoryPage(body.history)))return c.json({error:'Invalid historical page request.'},400);
  const version=body.history?.continuousVersion,representative=body.history?.representative,representativeVersion=body.history?.representativeVersion;
  if(representative!==undefined&&representative!==true||representativeVersion!==undefined&&(!representative||typeof representativeVersion!=='string'||!/^(exact|[a-f0-9]{64})$/.test(representativeVersion))||representative&&(version!==undefined||body.history.timeframe==='1d'))return c.json({error:'Invalid representative history selection.'},400);
  let representativeMap:RepresentativeIntradayMap|null=null;
  if(representative&&representativeVersion!=='exact'&&cached?.contracts.find(c=>c.id===body.contractId)?.activeContract===true){
   try{representativeMap=await currentRepresentativeMap(user.id,id,body.contractId);}catch{/* No valid local candidate; exact history stays available. */}
  }
  const representativeKey=representativeMap?.version??'exact';
  if(representativeVersion!==undefined&&representativeVersion!==representativeKey)return c.json({error:'Representative history changed; toggle history mode to reload.'},409);
  let continuousMap=null;
  if(version!==undefined){
   if(!Number.isSafeInteger(version)||version<1)return c.json({error:'Invalid continuous history version.'},400);
   continuousMap=readVerifiedProjectXLiveMap(db,user.id,id,cached?.contracts.find(c=>c.id===body.contractId));
   if(!continuousMap||continuousMap.version!==version)return c.json({error:'Continuous history map unavailable; reconnect charts.'},409);
  }
  const nativeScope=verifiedNativeIntradayScope(continuousMap);
  if(continuousMap&&!['1d','1h'].includes(body.history.timeframe)&&!nativeScope?.timeframes.some(tf=>tf===body.history.timeframe))return c.json({error:'Continuous timeframe not verified for this map.'},400);
  // A local empty boundary consumes no provider allowance.
  if(!continuousMap||continuousHistoryPlan(continuousMap,body.history,nativeScope)){
   const admission=chartHistoryBudget.reserve();
   if(!admission.allowed)return throttle(admission.retryAfterMs,admission.providerBackoff?'provider_rate_limited':'chart_budget');
  }
  const barsReadAt=performance.now(),native:NativeArchiveBatch[]=[];
  const captureNative=(batch:NativeArchiveBatch)=>native.push(batch);
  const readNativeArchive:NativeArchiveRead=(contract,timeframe,before,limit)=>readHybridArchivedCandles(getProjectXArchive(),PROJECTX_PARQUET_DIR,user.id,id,contract,timeframe,before,limit);
  const readArchive:NativeArchiveRead=(...args)=>readArchiveWithAggregation(readNativeArchive,...args);
  // On a real gap/restart, reuse the durable native prefix and fetch only
  // its missing completed window. Keep the ordinary cold fallback when
  // coverage is absent or too old for a single bounded request.
  const recentScope=typeof px.username==='string'&&px.username.trim()?{owner:user.id,sourceId:id,contractId:body.contractId,version:px.access_token,identity:marketConnectionKey(px.username)}:null;
  const repair=body.warm===true&&body.initial===true&&body.history===undefined&&body.completedMinute===undefined&&recentScope?warmChartBaselines.planRepair(recentScope,null,Date.now()):null;
  if(repair&&recentScope){
   const batch=await readArchiveIntradayBatch(token,body.contractId,'1m',repair.start,repair.end,signal,foregroundProjectXFetch);
   if(!liveRequestAuthorized(c)||!liveProviderEnabled(db,id)||liveStoredTokenState(db,id,px.access_token)!=='current'||signal.aborted)return c.json({error:'Live access changed; refresh chart.'},409);
   if(!warmChartBaselines.commitRepair(recentScope,repair,batch,Date.now()))return c.json({error:'Chart gap repair incomplete; retry.'},409);
   try{const archive=getProjectXArchive();if(selectArchiveDelivery(archive,user.id,id,cached!.contracts.find(x=>x.id===body.contractId)!))recordArchiveBatch(archive,user.id,id,body.contractId,batch);}catch{/* local prefix remains available */}
   const snapshot=projectXMarketSessions.snapshot({db,owner:user.id,sourceId:id,username:px.username!,encryptedToken:px.access_token},body.contractId);
   const ready=warmChartBaselines.read(recentScope,snapshot)??warmChartBaselines.readCompleted(recentScope,repair.end);
   if(ready)return c.json({...ready,timing:timing('provider',barsReadAt)});
   return c.json({error:'Chart gap repair incomplete; retry.'},409);
  }
  const bars=representativeMap?await readRepresentativeIntradayPage(representativeMap,body.history,async(contract,page,start)=>{
   try{return await readChartHistoryPage(token,contract,page,signal,fetch,Date.now,captureProvider,start,captureNative,readArchive);}
   catch(error){
    // A rejected historical delivery may still have valid local data.
    // Never conceal authorization or rate-limit failures.
    if(!(error instanceof MirrorError)||error.status!==502)throw error;
    const local=(await readArchive(contract,page.timeframe,page.before/1000,1000)).filter(b=>b.time*1000>=start);
    if(!local.length)throw error;
    return {bars:local,searchedFrom:Math.max(start,local[0].time*1000),receivedAt:Date.now(),archiveRows:local.length,archiveReadStatus:'used',sourceLimitReached:local.length===1000};
   }
  }):continuousMap?await readContinuousHistoryPage(token,continuousMap,body.history,signal,fetch,Date.now,captureProvider,nativeScope,captureNative,readArchive):body.history!==undefined?await readChartHistoryPage(token,body.contractId,body.history,signal,fetch,Date.now,captureProvider,undefined,captureNative,readArchive):await readChartBars(token,body.contractId,body.initial,signal,fetch,Date.now,body.completedMinute,captureProvider,captureNative);
  if(cached)cached.at=Date.now();
  if(!liveRequestAuthorized(c)||!liveProviderEnabled(db,id))return c.json({error:'Live access revoked.'},403);
  if(liveStoredTokenState(db,id,px.access_token)!=='current')return c.json({error:'Provider session changed; refresh chart.'},409);
  // Storage failure must never prevent the selected chart from loading.
  // No archive write for catalogue, diagnostics, revoked sessions or adjusted output.
  let archiveStatus='unsupported';
  if(!signal.aborted)try{
   const archive=getProjectXArchive(),contract=cached!.contracts.find(x=>x.id===body.contractId)!;
   if(selectArchiveDelivery(archive,user.id,id,contract)){
    for(const batch of native)recordArchiveBatch(archive,user.id,id,body.contractId,batch);
    archiveStatus='saved';
   }
  }catch{archiveStatus='unavailable';}
  if(body.history===undefined&&'requestedEndAt' in bars&&recentScope)warmChartBaselines.remember(recentScope,bars,archiveStatus,body.initial,body.completedMinute);
  return c.json({...bars,...(representative&&!representativeMap?{representativeVersion:'exact',representativeStatus:'exact-only',nextBefore:null}:{}),archiveStatus,timing:timing('provider',barsReadAt)});
 }catch(e){
  if(e instanceof ProjectXBudgetError){delay=e.retryAfterMs;return throttle(delay,e.source==='provider'?'provider_rate_limited':'mirror_cooldown');}
  if(e instanceof MirrorError){
   if(e.status===401){
    if(attemptedToken&&liveStoredTokenState(db,id,attemptedToken)==='renewed')return c.json({error:'Stored provider session renewed; refresh chart.'},409);
    if(attemptedToken&&e.providerStatus===401)expireLiveProviderToken(db,id,attemptedToken);
    return c.json({error:'Stored journal session rejected.'},401);
   }
   if(e.status===429){delay=Math.max(60000,e.retryAfterMs??60000);if(kind==='market-bars'||kind==='market-history-probe')chartHistoryBudget.backoff(delay);return throttle(delay,'provider_rate_limited');}
  }
  delay=5000;return c.json({error:'Could not retrieve Topstep market data.'},502);
 }finally{chartSlots.release(id,exclusive);if(delay>0||!chartSlots.busy(id))chartNext.set(id,Math.max(chartNext.get(id)??0,Date.now()+delay));}
});

// The last daily change of each contract, for a chart opened while the
// exchange is closed. Saved prices only: no provider session or request.
live.post('/api/live/market-day-changes',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId;
 if(typeof id!=='string'||!id||id.length>128)return c.json({error:'Select a TopstepX connection.'},400);
 const db=c.get('db'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==c.get('user').id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'Live connection unavailable.'},404);
 if(!liveRequestAuthorized(c))return c.json({error:'Live access unavailable.'},403);
 return c.json({changes:projectXMarketSessions.dayChanges(db).read(id)});
});

// Explicit chart stop, scoped to the authenticated owner and opaque view.
live.post('/api/live/market-view-release',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId,view=body?.view;
 if(typeof id!=='string'||!id||id.length>128||!validChartView(view))return c.json({error:'Invalid chart view.'},400);
 const db=c.get('db'),owner=c.get('user').id,connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==owner||connection.broker!=='projectx')return c.json({error:'Live connection unavailable.'},404);
 if(!liveRequestAuthorized(c))return c.json({error:'Live access unavailable.'},403);
 chartViewLeases.release({owner,sourceId:id},view);
 return c.json({released:true});
});
live.post('/api/live/market-events',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId,ids=body?.contractIds;
 const continuity=body?.continuity===1,view=body?.view;
 const snapshotMinutes=body?.snapshotMinutes===1440?1440:120;
 if((body?.snapshotMinutes!==undefined&&(!continuity||body.snapshotMinutes!==1440))||(view!==undefined&&(!continuity||!validChartView(view)))||(body?.continuity!==undefined&&!continuity)||body?.transport!=='websocket'||typeof id!=='string'||!id||id.length>128||!Array.isArray(ids)||!ids.length||ids.length>12||!ids.every(x=>typeof x==='string'&&x.length>0&&x.length<=128)||new Set(ids).size!==ids.length)return c.json({error:'Invalid explicit market subscription.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'Live connection unavailable.'},404);
 const px=await pxConnDb.findByBrokerConnectionId(db,id);
 if(!px?.access_token||!validMirrorTokenExpiry(px.token_expires_at))return c.json({error:'Stored journal session expired.'},401);
 if(typeof px.username!=='string'||!px.username.trim())return c.json({error:'Stored provider identity unavailable.'},401);
 const username=px.username;
 const marketKey=marketConnectionKey(username);
 const limited=()=>{const retryAfterMs=projectXMarketSessions.cooldown(marketKey);c.header('Retry-After',String(Math.ceil(retryAfterMs/1000)));return c.json({error:'Market Hub connection limit reached.',retryAfterMs},429);};
 if(projectXMarketSessions.cooldown(marketKey)>0)return limited();
 const token=await decrypt(px.access_token,c.env.ENCRYPTION_KEY);
 if(projectXMarketSessions.cooldown(marketKey)>0)return limited();
 const accessAuthorized=()=>liveRequestAuthorized(c)&&liveProviderEnabled(db,id);
 const authorized=()=>accessAuthorized()&&liveStoredTokenCurrent(db,id,px.access_token!);
 if(!accessAuthorized())return c.json({error:'Live access unavailable.'},403);
 const tokenState=liveStoredTokenState(db,id,px.access_token!);
 if(tokenState==='renewed')return c.json({error:'Stored provider session renewed.'},409);
 if(tokenState==='expired')return c.json({error:'Stored journal session expired.'},401);
 let catalogue=chartCatalogues.get(id);
 if(!catalogue){
  const waiting=(retryAfterMs:number)=>{c.header('Retry-After',String(Math.ceil(retryAfterMs/1000)));return c.json({error:'Market data refresh waiting.',retryAfterMs},429);};
  const providerWait=mirrorNext.get(id);
  if(providerWait?.source==='provider'&&providerWait.until>Date.now())return waiting(providerWait.until-Date.now());
  try{catalogue=await ensureChartCatalogue(db,user.id,id,px.access_token,token);}
  catch(e){
   if(e instanceof ProjectXBudgetError)return waiting(e.retryAfterMs);
   if(e instanceof MirrorError&&e.status===429)return waiting(Math.max(60000,e.retryAfterMs??60000));
   if(e instanceof MirrorError&&e.status===401){
    if(liveStoredTokenState(db,id,px.access_token)==='renewed')return c.json({error:'Stored provider session renewed.'},409);
    if(e.providerStatus===401)expireLiveProviderToken(db,id,px.access_token);
    return c.json({error:'Stored journal session rejected.'},401);
   }
   return c.json({error:'Could not retrieve Topstep market data.'},502);
  }
  if(!accessAuthorized())return c.json({error:'Live access unavailable.'},403);
  if(!authorized())return c.json({error:'Stored provider session renewed.'},409);
 }
 if(!ids.every(x=>catalogue.contracts.some(contract=>contract.id===x)))return c.json({error:'Select an available provider contract.'},409);
 c.header('X-Accel-Buffering','no');
 return streamSSE(c,async stream=>{
  const controller=new AbortController(),events=createProjectXNoticeBuffer(10000,continuity);
  // Every provider notice (including gap/end) wakes the relay immediately.
  const wake=createUserRelayWake(controller.signal),notice=(n:Parameters<typeof events.notice>[0])=>{events.notice(n);wake.notify();};
  let reason='Provider stream ended';
  let lease:ProjectXMarketSnapshotLease|null=null,viewLease:ReturnType<typeof chartViewLeases.attach>=null;
  // A browser relay can fail or overflow while the source itself remains
  // healthy. Preserve the already-acknowledged chart lease, not its backlog.
  const detach=()=>{controller.abort();if(viewLease){viewLease.detach();events.drain();}else lease?.release();};
  const send=async(status:string,detail?:string,retryAfterMs?:number)=>{await stream.writeSSE({data:JSON.stringify({status,...events.drain(),...(detail?{reason:detail}:{}),...(retryAfterMs!==undefined?{retryAfterMs}:{})})});};
  stream.onAbort(detach);
  const finish=async()=>{
   if(controller.signal.aborted)return;
   const ending=lease?.end();
   const code=ending?.terminal?.code;
   if(accessAuthorized()&&liveStoredTokenState(db,id,px.access_token!)==='renewed')return send('disconnected','Stored provider session renewed');
   if(code==='session-revoked'||!authorized())return send('revoked','Provider session revoked');
   if(code==='market-replaced')return send('replaced','Market data replaced');
   if(code==='rate-limited')return send('rate-limited','Market Hub connection limit reached',projectXMarketSessions.cooldown(marketKey));
   return send('disconnected',events.failed()?'Market event buffer overflow or continuity lost':ending?.reason??reason);
  };
  try{
   await send('connecting');
   if(controller.signal.aborted||!authorized())return;
   const acquire=(allowed:()=>boolean,notice:Parameters<typeof projectXMarketSessions.acquire>[3])=>projectXMarketSessions.acquire({db,owner:user.id,sourceId:id,username,encryptedToken:px.access_token!,token},ids,allowed,notice);
   if(validChartView(view)){
    // Retain only the already-open lease of a revocable passkey session.
    // Legacy readers still work, but never outlive their transport.
    viewLease=chartViewLeases.attach({owner:user.id,sourceId:id},view,authorized,()=>passkeyLiveEnabled(c),acquire,notice,()=>controller.abort(),ids);
    lease=viewLease?.lease??null;
   }else lease=acquire(()=>!controller.signal.aborted&&authorized(),notice);
   if(!lease){reason='Market subscription unavailable';await finish();return;}
   if(await lease.ready&&!controller.signal.aborted&&!events.ended()&&authorized()&&!events.failed()){
    const snapshot=(contractId:string,_window?:number,minutes?:ReadonlySet<number>)=>lease!.snapshot(contractId,snapshotMinutes,minutes);
    const baseline=events.initial(ids,snapshot,contractId=>lease!.latest(contractId));
    await stream.writeSSE({data:JSON.stringify({status:'connected',...baseline})});
    // Whether silence means a slow market or broken prices. Only for charts
    // someone is watching: nothing is read for a detached or closed one.
    const readTail=async(contractId:string)=>{
     const wait=mirrorNext.get(id);
     if(wait?.source==='provider'&&wait.until>Date.now()||!chartHistoryBudget.reserve(true).allowed)throw Error('Check postponed');
     try{return await readMinuteTail(token,contractId,AbortSignal.any([controller.signal,AbortSignal.timeout(8000)]));}
     catch(e){if(e instanceof MirrorError&&e.status===429)chartHistoryBudget.backoff(e.retryAfterMs??60000);throw e;}
    };
    let sentStates='';
    const feed=(due:boolean)=>{
     let line:{silentMs:number;answers:boolean;pingMs:number|null}|null=null,stopped=false;
     const contracts=ids.flatMap(contractId=>{
      const a=lease!.activity(contractId);if(!a)return [];
      line=a.line;
      const last=a.quote&&(!a.trade||a.quote.ms>=a.trade.ms)?a.quote:a.trade;
      const state=quietChecks.state(JSON.stringify([marketKey,contractId]),{receivedAt:a.receivedAt,observedSinceMs:a.observedSinceMs,lastTrade:a.trade,lastPrice:last?.price??null,
       lineOk:!a.line||!a.line.answers||a.line.silentMs<20000,
       heardVolume:ms=>lease!.snapshot(contractId,undefined,new Set([ms]))?.bars.find(b=>b.time*1000===ms)?.volume??0},()=>readTail(contractId));
      if(state==='stopped')stopped=true;
      return [{contractId,state,...(state==='quiet'?{quote:a.quote,trade:a.trade}:{})}];
     });
     // Prices stopped on an open line: a new subscription usually helps.
     if(stopped&&quietChecks.mayRestart(marketKey)){lease!.fail('Prices from TopstepX have stopped');return undefined;}
     const states=JSON.stringify(contracts.map(x=>x.state));
     if(!due&&states===sentStates)return undefined;
     sentStates=states;return {line,contracts};
    };
    await runMarketRelayLoop({heartbeatMs:5000,wait:wake.wait,sleep:async ms=>{await stream.sleep(ms);},active:()=>!controller.signal.aborted&&authorized()&&!events.ended()&&!events.failed(),next:due=>{const state=feed(due);return {...events.continuation(snapshot),...(state?{feed:state}:{})};},write:batch=>stream.writeSSE({data:JSON.stringify({status:'connected',...batch})})});
   }
   await finish();
  }catch(error){reason=liveStreamFailure(error);await finish().catch(()=>{});}
  finally{detach();}
 });
});

// Explicit personal-device login bootstrap. Never authenticate to Topstep here,
// relay an order, return the journal bearer, or grant access via cookie alone.
const credentialRequests:number[]=[];
let credentialIssuing=false;
// Advisory counts only, on the existing authorized device grant. No order
// forwarding, request payloads, credentials, or provider calls.
live.post('/api/live/provider-traffic',async c=>{
 if(!liveTradingExpiresAt(c)||!c.req.header('Content-Type')?.toLowerCase().startsWith('application/json'))return c.json({error:'Trading authorization required.'},403);
 const body=await c.req.json().catch(()=>null),id=body?.connectionId;
 if(typeof id!=='string'||!id||id.length>128)return c.json({error:'Invalid traffic report.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!liveTradingExpiresAt(c)||!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'Live connection unavailable.'},403);
 if(!projectXGeneralBudget.reportBrowser(body.counts,body.rateLimit??null))return c.json({error:'Invalid traffic report.'},400);
 return c.json({budget:projectXGeneralBudget.snapshot()});
});
live.use('/api/live/practice-reservation',localTiming('X-RR-Handler-Ms'));
live.use('/api/live/trading-authorization',localTiming('X-RR-Handler-Ms'));
// Cooperative cross-device execution coordination. This route never calls
// TopstepX or returns order authority, credentials or the reservation nonce.
live.post('/api/live/practice-reservation',async c=>{
 if(!liveTradingExpiresAt(c)||!c.req.header('Content-Type')?.toLowerCase().startsWith('application/json'))return c.json({error:'Trading authorization required.'},403);
 const body=await c.req.json().catch(()=>null),id=body?.connectionId;
 if(typeof id!=='string'||!id||id.length>128||!['reserve','release','status'].includes(body?.action)||!Number.isSafeInteger(body.accountId)||body.accountId<=0||typeof body.contractId!=='string'||!body.contractId||body.contractId.length>128||typeof body.nonce!=='string'||!body.nonce||body.nonce.length>128)return c.json({error:'Invalid reservation request.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id),px=await pxConnDb.findByBrokerConnectionId(db,id);
 if(!liveTradingExpiresAt(c)||!connection||connection.owner!==user.id||connection.broker!=='projectx'||typeof px?.username!=='string'||!px.username.trim())return c.json({error:'Live connection unavailable.'},403);
 const known=mirrorAccounts.get(id);
 const eligible=liveProviderEnabled(db,id)&&!!known&&known.owner===user.id&&Date.now()-known.at<=120000&&known.monitored.includes(body.accountId)&&known.practiceEvidenceAccountIds.includes(body.accountId);
 try{
  // A lock whose owning browser is gone is released only when the latest
  // complete server account read, taken well after the lock, shows the
  // locked contract flat with no working orders. Read-only; no provider call.
  if(body.action!=='release'){
   const saved=mirrorResponses.get(id),snapshots=saved?.response.snapshots;
   const evidence:FlatEvidence|null=saved&&saved.owner===user.id&&Number.isFinite(saved.startedWall)&&Array.isArray(snapshots)?{sourceId:id,startedAt:saved.startedWall!,receivedAt:saved.at,snapshots:snapshots as FlatEvidence['snapshots']}:null;
   releaseVerifiedFlat(db,{owner:user.id,identity:marketConnectionKey(px.username)},evidence);
  }
  const result=practiceReservation(db,{owner:user.id,identity:marketConnectionKey(px.username),sourceId:id,accountId:body.accountId,contractId:body.contractId,nonce:body.nonce},body.action,Date.now(),eligible);
  return c.json(result,result.ok?200:409);
 }catch{return c.json({error:'Shared execution reservation unavailable.'},503);}
});
// Read-only authorization check, no provider calls or order forwarding.
live.post('/api/live/trading-authorization',c=>{
 const tradingExpiresAt=liveTradingExpiresAt(c);
 if(!tradingExpiresAt)return c.json({error:'Trading authorization expired.'},403);
 return c.json({tradingExpiresAt});
});
live.post('/api/live/device-credentials',async c=>{
 const user=c.get('user'),db=c.get('db');
 const authorized=()=>liveTradingExpiresAt(c)!==null;
 if(!authorized())return c.json({error:'Unlock this trusted HTTPS browser for trading.'},403);
 if(!c.req.header('Content-Type')?.toLowerCase().startsWith('application/json'))return c.json({error:'JSON required.'},400);
 const body=await c.req.json().catch(()=>null),id=body?.connectionId;
 if(typeof id!=='string'||!id||id.length>128||body?.purpose!=='practice-device-login')return c.json({error:'Invalid device login request.'},400);
 const now=Date.now();
 while(credentialRequests.length&&credentialRequests[0]<=now-60000)credentialRequests.shift();
 if(credentialIssuing||credentialRequests.length>=3)return c.json({error:'Device login rate limited.'},429);
 credentialIssuing=true;credentialRequests.push(now);
 try{
  const connection=await brokerDb.findById(db,id);
  if(!connection||connection.owner!==user.id||connection.broker!=='projectx'||!liveProviderEnabled(db,id))return c.json({error:'Live connection unavailable.'},404);
  const px=await pxConnDb.findByBrokerConnectionId(db,id);
  if(!px?.username||!px.api_key)return c.json({error:'Stored Topstep credentials unavailable.'},404);
  const apiKey=await decrypt(px.api_key,c.env.ENCRYPTION_KEY);
  const current=await brokerDb.findById(db,id),latest=await pxConnDb.findByBrokerConnectionId(db,id);
  if(!authorized()||!current||current.owner!==user.id||current.broker!=='projectx'||!liveProviderEnabled(db,id)||latest?.api_key!==px.api_key||latest?.username!==px.username)return c.json({error:'Device login authorization changed.'},403);
  if(typeof apiKey!=='string'||!apiKey)return c.json({error:'Stored credentials unavailable.'},502);
  const tradingExpiresAt=liveTradingExpiresAt(c);
  if(!tradingExpiresAt)return c.json({error:'Trading authorization expired.'},403);
  return c.json({username:px.username,apiKey,tradingExpiresAt});
 }catch{return c.json({error:'Device login unavailable.'},502);}
 finally{credentialIssuing=false;}
});

live.post('/api/live/session', async c => {
  // Trusted browser cookies authorize read-only workspace access, not bearer issuance.
  if (!verifyLiveAccess(c.req.header('X-RR-Live-Key'),readLiveAccessDigest())) return c.json({ error: 'Explicit Live access key required for diagnostic session.' }, 403);
  const body = await c.req.json().catch(() => null);
  const id = body?.connectionId;
  if (typeof id !== 'string' || !id || id.length > 128) return c.json({ error: 'Select a TopstepX connection.' }, 400);
  const now = Date.now();
  while (recent.length && recent[0] <= now - 60_000) recent.shift();
  if (issuing || recent.length >= 5) return c.json({ error: 'Too many session requests. Retry in a minute.' }, 429);
  issuing = true;
  recent.push(now);
  try {
    const db = c.get('db'), user = c.get('user');
    const connection = await brokerDb.findById(db, id);
    if (!connection || connection.owner !== user.id || connection.broker !== 'projectx'||!liveProviderEnabled(db,id)) return c.json({ error: 'TopstepX connection not found.' }, 404);
    const px = await pxConnDb.findByBrokerConnectionId(db, id);
    if (!px?.username || !px.api_key) return c.json({ error: 'Stored Topstep credentials unavailable.' }, 400);
    // Issue a separate token, not the journal's stored bearer token.
    // No database update, no order endpoint, no raw provider errors.
    const key = await decrypt(px.api_key, c.env.ENCRYPTION_KEY);
    const token = await new ProjectXAPI().authenticate(px.username, key, AbortSignal.timeout(12_000));
    if (typeof token !== 'string' || !token) return c.json({ error: 'TopstepX authentication returned no token.' }, 502);
    // Re-check the admin key after asynchronous authentication in case it
    // was rotated/disabled while this request was running.
    if (!liveRequestAuthorized(c)||!verifyLiveAccess(c.req.header('X-RR-Live-Key'),readLiveAccessDigest())||!liveProviderEnabled(db,id)) return c.json({ error: 'Live access has been revoked.' }, 403);
    return c.json({ token, expiresAt: now + 24 * 60 * 60 * 1000 });
  } catch { return c.json({ error: 'Could not authenticate the stored TopstepX connection.' }, 502); }
  finally { issuing = false; }
});

export default live;
