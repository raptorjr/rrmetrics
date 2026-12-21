import type {Db} from '../db/connection';

// Keep existing CSV users' workspace visible on upgrade. Do not read/parse
// retained journal records or contact a provider to decide menu visibility.
export function topstepAvailability(db:Db,user:string){
 const enabled=!!(db.prepare('SELECT 1 FROM topstep_csv_journals WHERE user_id=? LIMIT 1').get(user)||
  db.prepare("SELECT 1 FROM csv_provider_help WHERE user_id=? AND provider='topstepx'").get(user));
 return {profile:user,enabled};
}
