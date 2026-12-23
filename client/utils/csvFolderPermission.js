// Directory handles are device-specific, not server-side paths.
function folderStore(mode,operation){
 return new Promise((resolve,reject)=>{
  if(typeof indexedDB==='undefined'){reject(Error('Folder storage unavailable.'));return;}
  const open=indexedDB.open('rrmetrics-csv-folder',1);
  open.onupgradeneeded=()=>open.result.createObjectStore('folders');
  open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{
   const db=open.result;
   try{
    const tx=db.transaction('folders',mode),request=operation(tx.objectStore('folders'));
    tx.oncomplete=()=>{db.close();resolve(request.result);};
    tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||Error('Folder storage failed.'));};
   }catch(e){db.close();reject(e);}
  };
 });
}
// The old unscoped profile key is deliberately not reused: a directory
// picked for one account must never silently become another's Trades source.
const folderKey=(profile,account,provider='topstep')=>provider+'-account:'+JSON.stringify([profile,account]);
const restoreCsvFolder=(profile,account,provider)=>folderStore('readonly',store=>store.get(folderKey(profile,account,provider)));
const rememberCsvFolder=(handle,profile,account,provider)=>folderStore('readwrite',store=>store.put(handle,folderKey(profile,account,provider)));
const forgetCsvFolder=(profile,account)=>folderStore('readwrite',store=>store.delete(folderKey(profile,account)));
module.exports={restoreCsvFolder,rememberCsvFolder,forgetCsvFolder};
