import {createHash} from 'node:crypto';
import type {Db} from '../db/connection';
import {provider} from './TopstepFileProvenance';
import {planTopstepBatchEvidence} from './TopstepBatchEvidence';
import {planTopstepBatchJournalChange} from './TopstepJournal';

type Action='exclude'|'restore';
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Compose the evidence and journal proofs within the same DB snapshot. */
export function changeTopstepBatch(db:Db,user:string,id:string,body:any,apply=false){
 const name=body?.sourceAccount;
 const action=body?.action as Action;
 if(!['exclude','restore'].includes(action))throw Error('Select a valid CSV file action.');
 const transaction=db.transaction(()=>{
  const evidence=planTopstepBatchEvidence(db,user,name,id,action);
  const journal=planTopstepBatchJournalChange(db,user,name,evidence.beforeRecords,evidence.afterRecords,action);
  const token=hash([evidence.evidenceToken,journal.token]);
  const summary={batch:evidence.batch,action,sourceAccount:name,token,
   sourceRecordsAdded:evidence.added,sourceRecordsRemoved:evidence.removed,sourceRecordsChanged:evidence.changed,
   removed:journal.removed,restored:journal.restored,updated:journal.updated,keptApi:journal.keptApi,retained:journal.retained,
   confirmation:journal.confirmation,effects:journal.effects,issues:journal.issues,warnings:journal.warnings};
  if(!apply)return summary;
  if(body.token!==token)throw Error('File history preview changed. Review the new preview and confirm again.');
  if(journal.confirmation&&body.confirmedFeeMode!==journal.confirmation)
   throw Error('Confirm the remembered fee interpretation before changing this file.');
  journal.write();
  const status=action==='exclude'?'excluded':'active';
  const excludedAt=action==='exclude'?new Date().toISOString():null;
  if(db.prepare('UPDATE csv_import_batches SET status=?,excluded_at=? WHERE id=? AND user_id=? AND provider=? AND source_account_key=? AND status=?')
   .run(status,excludedAt,id,user,provider,name,evidence.batch.status).changes!==1)
   throw Error('CSV file status changed. Journal unchanged.');
  return {...summary,batch:{...evidence.batch,status,excludedAt},applied:true};
 });
 return apply?transaction.immediate():transaction();
}
