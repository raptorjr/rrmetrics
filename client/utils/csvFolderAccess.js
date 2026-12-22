// Read-only device-side diagnosis. Directory handles are not server paths.
// Do not stage, parse, write or request extra permissions from a folder test.
const {MAX_BYTES}=require('./csvImportSandbox');
const MAX_ENTRIES=5000,MAX_SAMPLES=3;
const notReady=(state,message)=>({state,message});
async function testDeviceCsvFolder(directory,pickerAvailable){
 if(!directory)return notReady(pickerAvailable?'not-configured':'unsupported',pickerAvailable?'No browser folder selected.':'This browser does not support folder selection.');
 try{
  if(directory.queryPermission&&await directory.queryPermission({mode:'read'})!=='granted')
   return notReady('unavailable','Read permission is not granted. Resume monitoring or select the folder again.');
  let entries=0,csvCount=0,excluded=0;const candidates=[];
  for await(const [name,handle] of directory.entries()){
   if(++entries>MAX_ENTRIES)return notReady('unavailable','Folder contains too many entries. Move older files elsewhere.');
   if(handle.kind!=='file'||!name.toLowerCase().endsWith('.csv')||name.startsWith('.')||name.startsWith('~'))continue;
   csvCount++;
   try{
    const file=await handle.getFile();
    if(file.size<1||file.size>MAX_BYTES){excluded++;continue;}
    candidates.push({name,handle,size:file.size,modified:file.lastModified});
   }catch{excluded++;}
  }
  const samples=[];
  for(const entry of candidates.sort((a,b)=>b.modified-a.modified||a.name.localeCompare(b.name)).slice(0,MAX_SAMPLES)){
   let readable=false;
   try{
    const file=await entry.handle.getFile();
    if(file.size===entry.size&&file.lastModified===entry.modified){
     const bytes=await file.slice(0,1).arrayBuffer(),after=await entry.handle.getFile();
     readable=bytes.byteLength===1&&after.size===entry.size&&after.lastModified===entry.modified;
    }
   }catch{}
   samples.push({name:entry.name,readable});
  }
  return {state:'reachable',csvCount,excluded,samples};
 }catch{return notReady('unavailable','Browser folder could not be read. Check the location and permissions.');}
}
module.exports={testDeviceCsvFolder};
