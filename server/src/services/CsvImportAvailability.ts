import type {Db} from '../db/connection';

export function topstepAvailability(db:Db,user:string){
 const preference=db.prepare("SELECT enabled FROM csv_provider_settings WHERE user_id=? AND provider='topstepx'").get(user) as {enabled:number}|undefined;
 // Keep existing CSV users' workspace visible on upgrade without backfilling
 // records, parsing retained history or contacting a provider.
 const enabled=preference?preference.enabled===1:!!(db.prepare('SELECT 1 FROM topstep_csv_journals WHERE user_id=? LIMIT 1').get(user)||
  db.prepare("SELECT 1 FROM csv_provider_help WHERE user_id=? AND provider='topstepx'").get(user));
 return {profile:user,enabled};
}

export function saveTopstepAvailability(db:Db,user:string,body:unknown){
 const input=body as {profile?:unknown;enabled?:unknown}|null;
 if(!input||input.profile!==user||typeof input.enabled!=='boolean')throw Error('Invalid CSV import setting.');
 db.transaction(()=>{
  db.prepare(`INSERT INTO csv_provider_settings(user_id,provider,enabled) VALUES(?,'topstepx',?)
   ON CONFLICT(user_id,provider) DO UPDATE SET enabled=excluded.enabled`).run(user,input.enabled?1:0);
  // Provider disable revokes background folder opt-in. Re-enabling the
  // menu never silently restarts a previously paused watch.
  if(!input.enabled)db.prepare("UPDATE csv_folder_watches SET enabled=0,browser_owner=NULL WHERE user_id=? AND provider='topstepx'").run(user);
 }).immediate();
 return {profile:user,enabled:input.enabled};
}

// Generic CSV is an independent, explicit opt-in; a Topstep journal or help
// acknowledgement must not enable an unrelated importer.
export function genericAvailability(db:Db,user:string){
 const preference=db.prepare("SELECT enabled FROM csv_provider_settings WHERE user_id=? AND provider='generic'").get(user) as {enabled:number}|undefined;
 return {profile:user,enabled:preference?.enabled===1};
}

export function saveGenericAvailability(db:Db,user:string,body:unknown){
 const input=body as {profile?:unknown;enabled?:unknown}|null;
 if(!input||input.profile!==user||typeof input.enabled!=='boolean')throw Error('Invalid CSV import setting.');
 db.transaction(()=>{
  db.prepare(`INSERT INTO csv_provider_settings(user_id,provider,enabled) VALUES(?,'generic',?)
   ON CONFLICT(user_id,provider) DO UPDATE SET enabled=excluded.enabled`).run(user,input.enabled?1:0);
  if(!input.enabled)db.prepare("UPDATE csv_folder_watches SET mode='manual',enabled=0,browser_owner=NULL WHERE user_id=? AND provider='generic'").run(user);
 }).immediate();
 return {profile:user,enabled:input.enabled};
}
