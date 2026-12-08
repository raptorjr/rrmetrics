// Server-managed collection of explicitly enrolled deliveries. One bounded
// step globally per poll. No catalogue scan, authentication or order APIs.
import type {Db} from '../db/connection';
import {archiveCollectionEnabled,listDueArchiveDeliveries,planArchiveWindow,commitArchiveWindow,markArchiveAttempt,type ArchiveTarget,type ArchiveWindow,type NativeArchiveBatch} from '../db/projectx-candle-archive';
import {MirrorError} from './ProjectXAccountMirror';
import {ARCHIVE_POLL_INTERVAL_MS} from './ProjectXArchivePolicy';

export type ArchivePermit={
 token:string; authorized:()=>Promise<boolean>; release:()=>void;
 backoff:(ms:number)=>void; rejectToken:()=>void;
};
type Dependencies={
 acquire:(target:ArchiveTarget)=>Promise<ArchivePermit|null>;
 read:(token:string,target:ArchiveTarget,window:ArchiveWindow,signal:AbortSignal)=>Promise<NativeArchiveBatch>;
 now?:()=>number;
};
export function createPersistentArchiveCollector({acquire,read,now=Date.now}:Dependencies){
 let running=false;
 async function step(db:Db){
  if(running)return;
  running=true;
  try{
   const at=now();
   for(const target of listDueArchiveDeliveries(db,at,100)){
    const {ownerId,connectionId,contractId}=target;
    if(!archiveCollectionEnabled(db,ownerId,connectionId))continue;
    const window=planArchiveWindow(db,ownerId,connectionId,contractId,at);
    if(!window){markArchiveAttempt(db,target,'idle',at+60000);continue;}
    let permit:ArchivePermit|null=null;
    try{
     permit=await acquire(target);
     if(!permit){markArchiveAttempt(db,target,'waiting',now()+ARCHIVE_POLL_INTERVAL_MS);continue;}
     if(!await permit.authorized()||!archiveCollectionEnabled(db,ownerId,connectionId)){
      markArchiveAttempt(db,target,'waiting',now()+60000);continue;
     }
     const signal=AbortSignal.timeout(15000);
     const batch=await read(permit.token,target,window,signal);
     if(!await permit.authorized()||signal.aborted||!archiveCollectionEnabled(db,ownerId,connectionId)){
      markArchiveAttempt(db,target,'waiting',now()+60000);return;
     }
     const result=commitArchiveWindow(db,ownerId,connectionId,contractId,window,batch);
     markArchiveAttempt(db,target,window.direction,now());
     return result;
    }catch(error){
     if(error instanceof MirrorError&&error.status===429){const delay=Math.max(60000,error.retryAfterMs??60000);permit?.backoff(delay);markArchiveAttempt(db,target,'rate-limited',now()+delay);}
     else if(error instanceof MirrorError&&error.status===401){permit?.rejectToken();markArchiveAttempt(db,target,'session-unavailable',now()+60000);}
     else markArchiveAttempt(db,target,'unavailable',now()+60000);
     return;
    }finally{permit?.release();}
   }
  }finally{running=false;}
 }
 return {step};
}
