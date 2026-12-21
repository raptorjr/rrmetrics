import type { Db } from './connection';
import { DEFAULT_DISPLAY, validateDisplayPreferences, validDisplayField } from '../../../shared/displayPreferences.js';
export type DisplayPreferences={dateFormat:string;timeFormat:'12h'|'24h';timeZone:string;developerTools:boolean;streamVerifiedSince:number|null};
export function readDisplayPreferences(db:Db,owner:string):DisplayPreferences|null{
 const row=db.prepare('SELECT settings_json FROM display_preferences WHERE user_id=?').get(owner) as {settings_json:string}|undefined;
 if(!row)return null;
 const settings=validateDisplayPreferences(JSON.parse(row.settings_json)) as DisplayPreferences|null;
 if(!settings)throw Error('Invalid stored display preferences');
 return settings;
}
export function initializeDisplayPreferences(db:Db,owner:string,input:unknown):DisplayPreferences|null{
 const settings=validateDisplayPreferences(input);
 if(!settings)return null;
 return db.transaction(()=>{
  db.prepare('INSERT OR IGNORE INTO display_preferences(user_id,settings_json,updated_at) VALUES(?,?,?)').run(owner,JSON.stringify(settings),new Date().toISOString());
  return readDisplayPreferences(db,owner)!;
 })();
}
export function updateDisplayPreference(db:Db,owner:string,key:unknown,value:unknown):DisplayPreferences|null{
 if(typeof key!=='string'||!validDisplayField(key,value))return null;
 // Stream verification start is stamped with the server clock, the same
 // clock as the stream reliability findings that can step it back.
 if(key==='streamVerifiedSince'&&value!==null)value=Date.now();
 return db.transaction(()=>{
  const next={...(readDisplayPreferences(db,owner)||DEFAULT_DISPLAY),[key]:value};
  db.prepare('INSERT INTO display_preferences(user_id,settings_json,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET settings_json=excluded.settings_json,updated_at=excluded.updated_at').run(owner,JSON.stringify(next),new Date().toISOString());
  return readDisplayPreferences(db,owner)!;
 })();
}
