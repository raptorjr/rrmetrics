import type {Db} from './connection';
// Preserve existing configured Topstep availability; future unsupported
// providers are not added to the Live catalogue automatically.
export function liveProviderEnabled(db:Db,id:string){
 const row=db.prepare('SELECT enabled FROM live_provider_settings WHERE broker_connection_id=?').get(id) as {enabled:number}|undefined;
 return row?.enabled!==0;
}
export function setLiveProviderEnabled(db:Db,id:string,enabled:boolean){
 db.prepare('INSERT INTO live_provider_settings(broker_connection_id,enabled) VALUES(?,?) ON CONFLICT(broker_connection_id) DO UPDATE SET enabled=excluded.enabled').run(id,enabled?1:0);
}
export function readLiveSelection(db:Db,owner:string){
 const row=db.prepare('SELECT broker_connection_id,account_id FROM live_workspace_selection WHERE user_id=?').get(owner) as {broker_connection_id:string;account_id:number}|undefined;
 return row?{connectionId:row.broker_connection_id,accountId:row.account_id}:null;
}
export function saveLiveSelection(db:Db,owner:string,id:string,accountId:number){
 db.prepare('INSERT INTO live_workspace_selection(user_id,broker_connection_id,account_id) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET broker_connection_id=excluded.broker_connection_id,account_id=excluded.account_id').run(owner,id,accountId);
}
