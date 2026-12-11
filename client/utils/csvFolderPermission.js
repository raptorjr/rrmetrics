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
const restoreCsvFolder=profile=>folderStore('readonly',store=>store.get('topstep:'+profile));
const rememberCsvFolder=(handle,profile)=>folderStore('readwrite',store=>store.put(handle,'topstep:'+profile));
module.exports={restoreCsvFolder,rememberCsvFolder};
