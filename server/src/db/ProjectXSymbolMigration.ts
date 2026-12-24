import type {Db} from './connection';
import {internalProjectXRoots,learnProjectXSymbol,projectXSymbol} from '../services/ProjectXSymbols';
// Journal trades from TopstepX were saved under its internal code (EP) instead
// of the common symbol (ES), so they did not match the same trades from a CSV
// file. Only the symbol of TopstepX trades changes; nothing else is touched.
// Runs at every start: a no-op when there is nothing left to rename.
export function migrateProjectXSymbols(db:Db){
 for(const c of db.prepare('SELECT contract_id,name FROM projectx_market_contracts ORDER BY last_seen_ms').all() as {contract_id:string;name:string}[])learnProjectXSymbol(c.contract_id,c.name);
 const rename=db.prepare("UPDATE trades SET ticker=? WHERE projectx_source='projectx' AND ticker=?");
 return db.transaction(()=>internalProjectXRoots().reduce((n,root)=>n+rename.run(projectXSymbol(root),root).changes,0))();
}
