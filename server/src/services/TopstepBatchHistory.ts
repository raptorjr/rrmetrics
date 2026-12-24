import {joinMovedTradeZella} from './TradeZellaMove';
import {createHash} from 'node:crypto';
import type {Db} from '../db/connection';
import {provider} from './TopstepFileProvenance';
import {planTopstepBatchEvidence} from './TopstepBatchEvidence';
import {planTopstepBatchJournalChange,TopstepBatchBlocked} from './TopstepJournal';

type Action='exclude'|'restore';
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Compose the evidence and journal proofs within the same DB snapshot. */
export function changeTopstepBatch(db:Db,user:string,id:string,body:any,apply=false){
 const name=body?.sourceAccount;
 const action=body?.action as Action;
 if(!['exclude','restore'].includes(action))throw Error('Select a valid CSV file action.');
 if(body.retainCosts!==undefined&&typeof body.retainCosts!=='boolean')throw Error('Select a valid trading cost retention option.');
 const transaction=db.transaction(()=>{
  const evidence=planTopstepBatchEvidence(db,user,name,id,action);
  const scope={batch:evidence.batch,action,sourceAccount:name,
   sourceRecordsAdded:evidence.added,sourceRecordsRemoved:evidence.removed,sourceRecordsChanged:evidence.changed};
  let journal;
  try{
   journal=planTopstepBatchJournalChange(db,user,name,evidence.beforeRecords,evidence.afterRecords,action,body.costs,id,body.retainCosts!==false);
  }catch(e){
   if(apply||!(e instanceof TopstepBatchBlocked))throw e;
   return {...scope,blocked:{message:e.message,report:e.report??null,position:e.position??null},token:null,confirmation:null,retention:e.retention??null,
    effects:[],removed:0,restored:0,updated:0,keptApi:0,retained:0,issues:[],warnings:[]};
  }
  const token=hash([evidence.evidenceToken,journal.token]);
  const summary={...scope,token,blocked:null,
   removed:journal.removed,restored:journal.restored,updated:journal.updated,keptApi:journal.keptApi,retained:journal.retained,
   confirmation:journal.confirmation,retention:journal.retention,effects:journal.effects,issues:journal.issues,warnings:journal.warnings};
  if(!apply)return summary;
  if(body.token!==token)throw Error('File history preview changed. Review the new preview and confirm again.');
  if(journal.retention.enabled&&body.retainCosts!==true)throw Error('Confirm retention of the existing trading costs before changing this file.');
  if(journal.confirmation&&body.confirmedFeeMode!==journal.confirmation)
   throw Error('Confirm the remembered fee interpretation before changing this file.');
  journal.write();
  const status=action==='exclude'?'excluded':'active';
  const excludedAt=action==='exclude'?new Date().toISOString():null;
  if(db.prepare('UPDATE csv_import_batches SET status=?,excluded_at=? WHERE id=? AND user_id=? AND provider=? AND source_account_key=? AND status=?')
   .run(status,excludedAt,id,user,provider,name,evidence.batch.status).changes!==1)
   throw Error('CSV file status changed. Journal unchanged.');
  if(status==='active')joinMovedTradeZella(db,user);
  return {...summary,batch:{...evidence.batch,status,excludedAt},applied:true};
 });
 return apply?transaction.immediate():transaction();
}
