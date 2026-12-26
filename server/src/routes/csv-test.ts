import {listGenericFolderWatches,setGenericFolderMode,startGenericBrowserWatch,checkGenericBrowserWatch,ingestGenericBrowserFiles,readGenericPendingFile,ignoreGenericPendingFile} from '../services/GenericCsvFolderMonitor';
import {getGenericAccount,listGenericAccounts,importGenericFile,saveGenericFixedValues,saveGenericMarketRates,saveReportTimeZone,changeGenericAccountRevision} from '../services/GenericCsvImport';
import {listGenericBatches,changeGenericOverlap,changeGenericBatch,changeGenericAccount} from '../services/GenericCsvBatchHistory';
import {listGenericFormats,changeGenericFormat} from '../services/GenericCsvFormats';
import {topstepPreferences} from '../services/TopstepJournal';
import {topstepAvailability,saveTopstepAvailability,genericAvailability,saveGenericAvailability,listCsvProviders,saveCsvProvider} from '../services/CsvImportAvailability';
import {listTopstepBatches} from '../services/TopstepBatchEvidence';
import {changeTopstepBatch} from '../services/TopstepBatchHistory';
import {importTopstepFiles} from '../services/TopstepFileProvenance';
import {listTopstepFolderWatches,readTopstepPendingFiles,ignoreTopstepPendingFile,startTopstepBrowserWatch,checkTopstepBrowserWatch,setTopstepBrowserImportMode,ingestTopstepBrowserFiles} from '../services/CsvFolderMonitor';
import {Hono} from 'hono';
import type {Env,AuthContext} from '../bindings';
import {requiresLogin} from '../middleware/auth';
import {listCsvTestAccounts,saveCsvTestAccount,deleteCsvTestAccount,csvTestAudit} from '../services/CsvTestJournal';
const csv=new Hono<{Bindings:Env;Variables:AuthContext}>();
csv.get('/api/csv-test/accounts',requiresLogin,c=>c.json({accounts:listCsvTestAccounts(c.get('db'),c.get('user').id)}));
csv.post('/api/csv-test/save',requiresLogin,async c=>{
 try{
  const contentLength=Number(c.req.header('Content-Length')??0);
  if(contentLength>32*1024*1024)return c.json({error:'Test batch too large.'},413);
  const raw=await c.req.text();if(raw.length>32*1024*1024)return c.json({error:'Test batch too large.'},413);
  return c.json(saveCsvTestAccount(c.get('db'),c.get('user').id,JSON.parse(raw)));
 }catch(e:any){return c.json({error:e?.message??'Could not save test account.'},400);}
});
csv.delete('/api/csv-test/accounts/:id',requiresLogin,c=>{
 try{return c.json(deleteCsvTestAccount(c.get('db'),c.get('user').id,c.req.param('id')));}
 catch(e:any){return c.json({error:e?.message??'Could not delete test account.'},400);}
});
csv.get('/api/csv-test/accounts/:id/audit',requiresLogin,c=>{
 try{c.header('Cache-Control','no-store');return c.json(csvTestAudit(c.get('db'),c.get('user').id,c.req.param('id')));}
 catch(e:any){return c.json({error:e?.message??'Could not export test account.'},400);}
});
csv.get('/api/csv/topstep/availability',requiresLogin,c=>{
 c.header('Cache-Control','no-store');
 return c.json(topstepAvailability(c.get('db'),c.get('user').id));
});
csv.post('/api/csv/topstep/availability',requiresLogin,async c=>{
 c.header('Cache-Control','no-store');
 try{
  if(Number(c.req.header('Content-Length'))>1024)return c.json({error:'Invalid CSV import setting.'},400);
  const raw=await c.req.text();
  if(raw.length>1024)return c.json({error:'Invalid CSV import setting.'},400);
  return c.json(saveTopstepAvailability(c.get('db'),c.get('user').id,JSON.parse(raw)));
 }catch{return c.json({error:'Could not save CSV import setting.'},400);}
});
csv.get('/api/csv/generic/availability',requiresLogin,c=>{
 c.header('Cache-Control','no-store');
 return c.json(genericAvailability(c.get('db'),c.get('user').id));
});
csv.post('/api/csv/generic/availability',requiresLogin,async c=>{
 c.header('Cache-Control','no-store');
 try{
  if(Number(c.req.header('Content-Length'))>1024)return c.json({error:'Invalid CSV import setting.'},400);
  const raw=await c.req.text();
  if(raw.length>1024)return c.json({error:'Invalid CSV import setting.'},400);
  return c.json(saveGenericAvailability(c.get('db'),c.get('user').id,JSON.parse(raw)));
 }catch{return c.json({error:'Could not save CSV import setting.'},400);}
});
csv.get('/api/csv/providers',requiresLogin,c=>{
 c.header('Cache-Control','no-store');
 return c.json(listCsvProviders(c.get('db'),c.get('user').id));
});
csv.post('/api/csv/providers',requiresLogin,async c=>{
 c.header('Cache-Control','no-store');
 try{
  if(Number(c.req.header('Content-Length'))>1024)return c.json({error:'Invalid CSV import setting.'},400);
  const raw=await c.req.text();
  if(raw.length>1024)return c.json({error:'Invalid CSV import setting.'},400);
  return c.json(saveCsvProvider(c.get('db'),c.get('user').id,JSON.parse(raw)));
 }catch{return c.json({error:'Could not save CSV import setting.'},400);}
});
csv.get('/api/csv/generic/formats',requiresLogin,c=>{
 c.header('Cache-Control','no-store');
 return c.json(listGenericFormats(c.get('db'),c.get('user').id));
});
csv.post('/api/csv/generic/formats',requiresLogin,async c=>{
 c.header('Cache-Control','no-store');
 try{
  if(Number(c.req.header('Content-Length')??0)>65536)return c.json({error:'CSV format is too large.'},413);
  const raw=await c.req.text();if(raw.length>65536)return c.json({error:'CSV format is too large.'},413);
  const user=c.get('user').id,format=changeGenericFormat(c.get('db'),user,JSON.parse(raw));
  return c.json({profile:user,format});
 }catch(e:any){return c.json({error:e?.code?'Could not save CSV format.':e?.message??'Could not save CSV format.'},400);}
});
csv.get('/api/csv/generic/accounts',requiresLogin,c=>{
 c.header('Cache-Control','no-store');
 return c.json(listGenericAccounts(c.get('db'),c.get('user').id));
});
csv.get('/api/csv/generic/accounts/:id',requiresLogin,c=>{
 c.header('Cache-Control','no-store');
 try{return c.json(getGenericAccount(c.get('db'),c.get('user').id,c.req.param('id')));}
 catch(e:any){return c.json({error:e?.code?'Could not load account.':e?.message??'Could not load account.'},400);}
});
csv.post('/api/csv/generic/accounts/:id/fixed-values',requiresLogin,async c=>{
 c.header('Cache-Control','no-store');
 try{
  const limit=192*1024;
  if(Number(c.req.header('Content-Length')??0)>limit)return c.json({error:'Fixed value settings are too large.'},413);
  const raw=await c.req.text();if(raw.length>limit)return c.json({error:'Fixed value settings are too large.'},413);
  return c.json(saveGenericFixedValues(c.get('db'),c.get('user').id,c.req.param('id'),JSON.parse(raw)));
 }catch(e:any){return c.json({error:e?.code?'Could not save fixed values.':e?.message??'Could not save fixed values.'},400);}
});
csv.post('/api/csv/generic/accounts/:id/market-rates',requiresLogin,async c=>{
 c.header('Cache-Control','no-store');
 try{
  const limit=192*1024;
  if(Number(c.req.header('Content-Length')??0)>limit)return c.json({error:'Market rate settings are too large.'},413);
  const raw=await c.req.text();if(raw.length>limit)return c.json({error:'Market rate settings are too large.'},413);
  return c.json(saveGenericMarketRates(c.get('db'),c.get('user').id,c.req.param('id'),JSON.parse(raw)));
 }catch(e:any){return c.json({error:e?.code?'Could not save market rates.':e?.message??'Could not save market rates.'},400);}
});
csv.post('/api/csv/generic/accounts/:id/time-zone',requiresLogin,async c=>{
 c.header('Cache-Control','no-store');
 try{
  const raw=await c.req.text();if(raw.length>4096)return c.json({error:'Time zone request is too large.'},413);
  return c.json(saveReportTimeZone(c.get('db'),c.get('user').id,c.req.param('id'),JSON.parse(raw)));
 }catch(e:any){return c.json({error:e?.code?'Could not save the time zone.':e?.message??'Could not save the time zone.'},400);}
});
csv.get('/api/csv/generic/accounts/:id/overlaps',requiresLogin,c=>{
 c.header('Cache-Control','no-store');
 try{return c.json(changeGenericOverlap(c.get('db'),c.get('user').id,c.req.param('id')));}
 catch(e:any){return c.json({error:e?.code?'Could not compare accounts.':e?.message??'Could not compare accounts.'},400);}
});
csv.post('/api/csv/generic/accounts/:id/overlaps',requiresLogin,async c=>{
 c.header('Cache-Control','no-store');
 try{
  const raw=await c.req.text();if(raw.length>4096)return c.json({error:'The request is too large.'},413);
  return c.json(changeGenericOverlap(c.get('db'),c.get('user').id,c.req.param('id'),JSON.parse(raw)));
 }catch(e:any){return c.json({error:e?.code?'Could not save the choice. Nothing changed.':e?.message??'Could not save the choice.'},400);}
});
for(const action of ['preview','apply']){
 csv.post('/api/csv/generic/accounts/:id/revision/'+action,requiresLogin,async c=>{
  c.header('Cache-Control','no-store');
  try{
   if(Number(c.req.header('Content-Length')??0)>65536)return c.json({error:'Format revision request is too large.'},413);
   const raw=await c.req.text();if(raw.length>65536)return c.json({error:'Format revision request is too large.'},413);
   return c.json(changeGenericAccountRevision(c.get('db'),c.get('user').id,c.req.param('id')??'',JSON.parse(raw),action==='apply'));
  }catch(e:any){return c.json({error:e?.code?'Could not update account format.':e?.message??'Could not update account format.'},400);}
 });
}
for(const action of ['preview','apply']){
 csv.post('/api/csv/generic/accounts/:id/manage/'+action,requiresLogin,async c=>{
  c.header('Cache-Control','no-store');
  try{
   if(Number(c.req.header('Content-Length')??0)>65536)return c.json({error:'Account action request is too large.'},413);
   const raw=await c.req.text();if(raw.length>65536)return c.json({error:'Account action request is too large.'},413);
   return c.json(changeGenericAccount(c.get('db'),c.get('user').id,c.req.param('id')??'',JSON.parse(raw),action==='apply'));
  }catch(e:any){return c.json({error:e?.code?'Could not change Generic CSV account.':e?.message??'Could not change Generic CSV account.'},400);}
 });
}
for(const action of ['preview','import']){
 csv.post('/api/csv/generic/'+action,requiresLogin,async c=>{
  c.header('Cache-Control','no-store');
  try{
   if(Number(c.req.header('Content-Length')??0)>16*1024*1024)return c.json({error:'CSV request exceeds the limit.'},413);
   const raw=await c.req.text();if(raw.length>16*1024*1024)return c.json({error:'CSV request exceeds the limit.'},413);
   return c.json(importGenericFile(c.get('db'),c.get('user').id,JSON.parse(raw),action==='import'));
  }catch(e:any){return c.json({error:e?.code?'Could not process Generic CSV.':e?.message??'Could not process Generic CSV.'},400);}
 });
}
csv.get('/api/csv/generic/batches',requiresLogin,c=>{
 c.header('Cache-Control','no-store');
 try{return c.json(listGenericBatches(c.get('db'),c.get('user').id,c.req.query('accountId')));}
 catch(e:any){return c.json({error:e?.code?'Could not load file history.':e?.message??'Could not load file history.'},400);}
});
for(const action of ['preview','apply']){
 csv.post('/api/csv/generic/batches/:id/'+action,requiresLogin,async c=>{
  c.header('Cache-Control','no-store');
  try{
   if(Number(c.req.header('Content-Length')??0)>65536)return c.json({error:'File history request exceeds the limit.'},413);
   const raw=await c.req.text();if(raw.length>65536)return c.json({error:'File history request exceeds the limit.'},413);
   return c.json(changeGenericBatch(c.get('db'),c.get('user').id,c.req.param('id')??'',JSON.parse(raw),action==='apply'));
  }catch(e:any){return c.json({error:e?.code?'Could not change file history.':e?.message??'Could not change file history.'},400);}
 });
}
csv.get('/api/csv/generic/folders',requiresLogin,c=>{
 c.header('Cache-Control','no-store');
 return c.json(listGenericFolderWatches(c.get('db'),c.get('user').id));
});
for(const action of ['pending','ignore','browser-start','browser-check','browser-ingest','mode']){
 csv.post('/api/csv/generic/folders/'+action,requiresLogin,async c=>{
  c.header('Cache-Control','no-store');
  try{
   const limit=action==='browser-ingest'?32*1024*1024:64*1024;
   if(Number(c.req.header('Content-Length')??0)>limit)return c.json({error:'Folder request too large.'},413);
   const raw=await c.req.text();if(raw.length>limit)return c.json({error:'Folder request too large.'},413);
   const body=JSON.parse(raw),db=c.get('db'),user=c.get('user').id;
   if(action==='pending')return c.json(readGenericPendingFile(db,user,body));
   if(action==='ignore')return c.json(ignoreGenericPendingFile(db,user,body));
   if(action==='browser-start')return c.json(startGenericBrowserWatch(db,user,body));
   if(action==='browser-check')return c.json(checkGenericBrowserWatch(db,user,body));
   if(action==='browser-ingest')return c.json(ingestGenericBrowserFiles(db,user,body));
   return c.json(setGenericFolderMode(db,user,body));
  }catch(e:any){return c.json({error:e?.code?'Could not process Generic CSV folder.':e?.message??'Folder request failed.'},400);}
 });
}
csv.get('/api/csv/topstep',requiresLogin,c=>{
 c.header('Cache-Control','no-store');
 return c.json(topstepPreferences(c.get('db'),c.get('user').id));
});
csv.post('/api/csv/topstep/help',requiresLogin,c=>{
 c.get('db').prepare("INSERT OR IGNORE INTO csv_provider_help(user_id,provider) VALUES(?,'topstepx')").run(c.get('user').id);
 return c.json({ok:true});
});
for(const action of ['preview','import']){
 csv.post('/api/csv/topstep/'+action,requiresLogin,async c=>{
  try{
   if(Number(c.req.header('Content-Length'))>32*1024*1024)return c.json({error:'Use a smaller CSV batch.'},413);
   const raw=await c.req.text();
   if(raw.length>32*1024*1024)return c.json({error:'Use a smaller CSV batch.'},413);
   const body=JSON.parse(raw);
   if(body.profile!==c.get('user').id)return c.json({error:'Profile changed. Reload before importing.'},409);
   return c.json(importTopstepFiles(c.get('db'),c.get('user').id,body,action==='import'));
  }catch(e:any){return c.json({error:e.code?'Journal import failed. Check account identity and retry.':e.message},400);}
 });
}
csv.get('/api/csv/topstep/folders',requiresLogin,c=>{
 c.header('Cache-Control','no-store');
 return c.json(listTopstepFolderWatches(c.get('db'),c.get('user').id));
});
for(const action of ['pending','ignore','browser-start','browser-check','browser-ingest','mode']){
 csv.post('/api/csv/topstep/folders/'+action,requiresLogin,async c=>{
  c.header('Cache-Control','no-store');
  try{
   const limit=action==='browser-ingest'?32*1024*1024:64*1024;
   if(Number(c.req.header('Content-Length')??0)>limit)return c.json({error:'Folder request too large.'},413);
   const raw=await c.req.text();if(raw.length>limit)return c.json({error:'Folder request too large.'},413);
   const body=JSON.parse(raw),db=c.get('db'),user=c.get('user').id;
   if(action==='pending')return c.json(readTopstepPendingFiles(db,user,body));
   if(action==='browser-start')return c.json(startTopstepBrowserWatch(db,user,body));
   if(action==='browser-check')return c.json(checkTopstepBrowserWatch(db,user,body));
   if(action==='browser-ingest')return c.json(ingestTopstepBrowserFiles(db,user,body));
   if(action==='mode')return c.json(setTopstepBrowserImportMode(db,user,body));
   return c.json(ignoreTopstepPendingFile(db,user,body));
  }catch(e:any){return c.json({error:e?.code?'Could not process CSV import. Retry when RR is reachable.':e?.message??'Folder request failed.'},400);}
 });
}
csv.get('/api/csv/topstep/batches',requiresLogin,c=>{
 try{
  c.header('Cache-Control','no-store');
  const name=c.req.query('sourceAccount')??'';
  return c.json({batches:listTopstepBatches(c.get('db'),c.get('user').id,name)});
 }catch(e:any){return c.json({error:e.code?'Could not read file history.':e.message},400);}
});
for(const step of ['preview','apply']){
 csv.post('/api/csv/topstep/batches/:id/'+step,requiresLogin,async c=>{
  try{
   c.header('Cache-Control','no-store');
   if(Number(c.req.header('Content-Length'))>64*1024)return c.json({error:'File history request too large.'},413);
   const raw=await c.req.text();
   if(raw.length>64*1024)return c.json({error:'File history request too large.'},413);
   const body=JSON.parse(raw);
   if(body?.profile!==c.get('user').id)return c.json({error:'Profile changed. Reload before changing file history.'},409);
   return c.json(changeTopstepBatch(c.get('db'),c.get('user').id,c.req.param('id')??'',body,step==='apply'));
  }catch(e:any){return c.json({error:e.code?'Could not change CSV history. Review the account and retry.':e.message},400);}
 });
}
export default csv;
