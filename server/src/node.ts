import 'dotenv/config';
import { serve } from '@hono/node-server';
import type {Server} from 'node:http';
import {installRelayProbeSocket} from './services/RelayProbeSocket';
import {installUserRelaySocket,installMarketRelaySocket} from './services/UserRelaySocket';
import {warmStaticAssets} from './middleware/static-assets';
import app from './index';
import { ensureDataDirs, getEnv, getPort, getSecretKey } from './config';
import { getDb, initDb } from './db/connection';
import { ensureLocalUser } from './db/profiles';
import { refreshExpiringBrokerTokens } from './scheduled/broker-refresh';
import * as pxConnDb from './db/projectx-connections';
import {runProjectXArchiveCompaction} from './services/ProjectXArchiveParquet';
import {pollPersistentProjectXArchive,pollLiveAccountDemand,positionMonitorSource} from './routes/live';
import {scheduleProjectXArchivePoll} from './services/ProjectXArchivePolicy';
import {projectXGeneralBudget} from './services/ProjectXRequestBudget';
import { createScheduledProjectXSyncRequest } from './services/scheduled-projectx-request';
import {levelAlertRuntime} from './services/level-alert-runtime';
import {positionMonitor} from './services/position-monitor';
import {InactivityAlerts} from './services/account-inactivity';
import {readImportWake,decideImportWake,confirmImportWake,deferImportWake} from './services/ProjectXImportWake';
import {backgroundProjectXImports} from './services/ProjectXBackgroundImport';
import {establishStreamBaseline,hasUnverifiedStreamLegs} from './services/ProjectXStreamImport';
import {chartViewLeases} from './services/chart-view-leases';
import {pollEconomicCalendar} from './services/EconomicCalendar';
import {retireTopstepBackgroundWatches} from './services/CsvFolderMonitor';

const BROKER_REFRESH_INTERVAL_MS = 60 * 60 * 1000; // hourly
const PROJECTX_AUTO_SYNC_POLL_INTERVAL_MS = 15 * 1000;
const PROJECTX_AUTO_SYNC_TIMEOUT_MS = 2 * 60 * 1000;
const autoSyncInProgress = new Set<string>();

const runBrokerRefresh = (env: ReturnType<typeof getEnv>) => {
  refreshExpiringBrokerTokens(env).catch((err) => {
    console.error('[Broker Cron] refresh run failed:', err);
  });
};

const main = async () => {
  ensureDataDirs();
  getSecretKey();
  initDb();
  await ensureLocalUser(getDb());

  // Retire old backend watches before serving requests. Pending evidence remains available.
  retireTopstepBackgroundWatches(getDb());

  const env = getEnv();
  const port = getPort();
  let calendarPolling=false;
  const pollCalendar=async()=>{if(calendarPolling)return;calendarPolling=true;try{await pollEconomicCalendar(getDb());}catch{console.error('[Economic calendar] Refresh check failed.');}finally{calendarPolling=false;}};
  void pollCalendar();setInterval(()=>void pollCalendar(),60000).unref();
  levelAlertRuntime(getDb(),env.ENCRYPTION_KEY).start();
  new InactivityAlerts(getDb(),env.ENCRYPTION_KEY).start();
  const monitor=positionMonitor(getDb(),env.ENCRYPTION_KEY);monitor.connect(positionMonitorSource(getDb(),env.ENCRYPTION_KEY));monitor.start();
  const importStreams=backgroundProjectXImports(getDb(),env.ENCRYPTION_KEY);
  const pollImportStreams=()=>void importStreams.poll().catch(()=>console.error('[ProjectX import] Background stream check failed.'));
  pollImportStreams();setInterval(pollImportStreams,15000);
  setInterval(()=>chartViewLeases.sweep(),5000).unref();
  setInterval(()=>void pollLiveAccountDemand(getDb(),env).catch(()=>console.error('[Live accounts] Background refresh failed.')),1000).unref();

  const server=serve({
    fetch: (request) => app.fetch(request, env),
    port,
  });

  installUserRelaySocket(server as Server,async request=>app.fetch(request,env));
  installMarketRelaySocket(server as Server,async request=>app.fetch(request,env));
  installRelayProbeSocket(server as Server,async(origin,headers)=>{
    const response=await app.fetch(new Request(origin+'/api/live/relay-probe-authorize',{method:'POST',headers}),env);
    return response.status===204;
  });

  console.log(`RR Metrics server listening on http://localhost:${port}`);
  // Compress app bundles in the background so the first phone load gets brotli.
  void warmStaticAssets().catch(()=>{});

  runBrokerRefresh(env);
  setInterval(() => runBrokerRefresh(env), BROKER_REFRESH_INTERVAL_MS);

  const runAutoSync = async () => {
    const db = getDb();
    const connections = await pxConnDb.findAutoSyncEnabled(db);
    for (const connection of connections) {
      const id = connection.broker_connection_id;
      const intervalMs = (connection.auto_sync_interval_minutes || 5) * 60_000;

      // Recover an in-progress marker left behind by a server restart.
      if (connection.auto_sync_started_at) {
        const startedAt = new Date(connection.auto_sync_started_at).getTime();
        if (Number.isFinite(startedAt) && Date.now() - startedAt > PROJECTX_AUTO_SYNC_TIMEOUT_MS) {
          await pxConnDb.updateByBrokerConnectionId(db, id, {
            auto_sync_started_at: null,
            auto_sync_next_at: new Date().toISOString(),
            auto_sync_last_error: 'Previous automatic sync did not finish (server restarted or request timed out). Retrying.',
          });
        } else {
          continue;
        }
      }

      if (autoSyncInProgress.has(id)) continue;
      const wake=decideImportWake(connection,readImportWake(db,id),Date.now(),importStreams.healthy(id));
      if(!wake.due)continue;

      // Retain the due time; resume naturally at the next quiet scheduler poll.
      if(projectXGeneralBudget.backgroundWaitMs()>0)continue;
      autoSyncInProgress.add(id);
      const attemptedAt = new Date().toISOString();
      const controller = new AbortController();
      let timeout: ReturnType<typeof setTimeout> | null = null;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          controller.abort();
          reject(new Error(`Automatic sync timed out after ${PROJECTX_AUTO_SYNC_TIMEOUT_MS / 1000} seconds.`));
        }, PROJECTX_AUTO_SYNC_TIMEOUT_MS);
      });

      try {
        // Persist the attempt and in-progress state before starting the API work.
        await pxConnDb.updateByBrokerConnectionId(db, id, {
          auto_sync_last_attempt_at: attemptedAt,
          auto_sync_started_at: attemptedAt,
          auto_sync_next_at: new Date(Date.now() + intervalMs).toISOString(),
          auto_sync_last_error: null,
        });

        const response = await Promise.race([
          app.fetch(createScheduledProjectXSyncRequest(id, controller.signal,{fullHistory:wake.fullHistory,eventTriggered:wake.trigger==='execution'}), env),
          timeoutPromise,
        ]);
        const result = await response.json() as Record<string, any>;
        if(response.status===429&&['projectx_budget_deferred','provider_rate_limited'].includes(result.code)&&Number.isFinite(result.retryAfterMs)){
          await pxConnDb.updateByBrokerConnectionId(db,id,{auto_sync_started_at:null,auto_sync_next_at:new Date(Date.now()+Math.max(15000,Math.min(86400000,result.retryAfterMs))).toISOString(),auto_sync_last_error:result.code==='provider_rate_limited'?'Topstep API rate limit; automatic sync deferred.':null});
          continue;
        }
        await pxConnDb.updateByBrokerConnectionId(db, id, {
          auto_sync_started_at: null,
          auto_sync_next_at: new Date(Date.now() + intervalMs).toISOString(),
          auto_sync_last_error: response.ok ? null : (result.error || `Sync failed (HTTP ${response.status})`),
          auto_sync_last_result: {...result,trigger:wake.trigger},
        });
        // Never acknowledge a newer execution or an unsuccessful attempt.
        if(wake.generation!==null){
          const confirmed=response.ok&&!result.partial&&confirmImportWake(db,id,wake.generation,result.fullReconciliationCompleted===true);
          if(!confirmed)deferImportWake(db,id,wake.generation,Date.now()+intervalMs,response.ok&&result.fullReconciliationCompleted===true);
        }else if(response.ok&&!readImportWake(db,id)?.pending&&!hasUnverifiedStreamLegs(db,id))establishStreamBaseline(db,id);
      } catch (error: any) {
        const errorMessage = error?.message || String(error);
        await pxConnDb.updateByBrokerConnectionId(db, id, {
          auto_sync_started_at: null,
          auto_sync_next_at: new Date(Date.now() + intervalMs).toISOString(),
          auto_sync_last_error: errorMessage,
          auto_sync_last_result: { error: errorMessage },
        });
      } finally {
        if (timeout) clearTimeout(timeout);
        autoSyncInProgress.delete(id);
      }
    }
  };

  let autoSyncPollRunning=false;
  const pollAutoSync = async()=>{
    if(autoSyncPollRunning)return;autoSyncPollRunning=true;
    try{await runAutoSync();}catch(err){console.error('[Topstep Auto Sync] scheduler run failed:',err);}
    finally{autoSyncPollRunning=false;}
  };
  pollAutoSync();
  setInterval(pollAutoSync, PROJECTX_AUTO_SYNC_POLL_INTERVAL_MS);

  // Local-only maintenance; compact at most one eligible monthly partition per run.
  const compactArchive=()=>runProjectXArchiveCompaction().catch(()=>console.error('[ProjectX Archive] Local partition maintenance failed; SQLite copies retained if verification did not complete.'));
  setInterval(compactArchive, 5*60*1000);
  // Reuse enrolled contracts and the existing token/Live history budget.
  scheduleProjectXArchivePoll(
    () => pollPersistentProjectXArchive(getDb(), env),
    () => console.error('[ProjectX Archive] Collection step failed.'),
  );

};

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
