// Direct CSV files only. The browser owns permission; no writes or recursion.
// Do not upload CSVs unrelated to TopstepX. Wait for unchanged file metadata,
// then submit only bounded batches and mark observations done after server ack.
const Papa=require('papaparse');
const {adapters}=require('./topstepCsvAdapter');
const {MAX_BYTES,MAX_STAGED_BYTES,MAX_STAGED_FILES,readCsvFile}=require('./csvImportSandbox');
const MAX_ENTRIES=5000;
const csvName=name=>typeof name==='string'&&name.length<=255&&!/[\\/\x00-\x1f\x7f]/.test(name)&&/\.csv$/i.test(name)&&!name.startsWith('.')&&!name.startsWith('~');
const supported=text=>{
 const header=Papa.parse(text.replace(/^\uFEFF/,''),{delimiter:',',preview:1,skipEmptyLines:'greedy'}).data[0];
 return Array.isArray(header)&&adapters.filter(a=>a.detect(header)).length===1;
};
function createBrowserCsvScan(provider='topstep'){
 let seen=new Map(),done=new Map();
 return {async scan(directory,valid,send){
  const next=new Map(),files=[],completed=[],skipped=[];
  let bytes=0,count=0,warning='';
  for await(const [name,handle] of directory.entries()){
   if(!valid())return '';
   if(++count>MAX_ENTRIES)throw Error('Folder contains too many entries. Choose a smaller folder.');
   if(handle.kind!=='file'||!csvName(name))continue;
   try{
    const file=await handle.getFile(),signature=file.size+':'+file.lastModified;
    if(!valid())return '';
    next.set(name,signature);
    if(seen.get(name)!==signature||done.get(name)===signature)continue;
    if(!file.size||file.size>MAX_BYTES){warning='A CSV file is empty or exceeds 8 MB.';continue;}
    if(bytes+file.size>MAX_STAGED_BYTES||files.length>=MAX_STAGED_FILES)continue;
    bytes+=file.size;
    const raw=await readCsvFile(file),after=await handle.getFile();
    if(!valid())return '';
    if(after.size+':'+after.lastModified!==signature){next.delete(name);continue;}
    if(provider==='generic'?supported(raw.text):!supported(raw.text)){skipped.push([name,signature]);continue;}
    files.push({name,base64:raw.base64});completed.push([name,signature]);
   }catch{warning='A CSV file could not be read. RR will retry.';}
  }
  if(!valid())return '';
  seen=next;
  for(const name of done.keys())if(!next.has(name))done.delete(name);
  for(const [name,signature] of skipped)done.set(name,signature);
  if(files.length){
   await send(files);
   if(valid())for(const [name,signature] of completed)done.set(name,signature);
  }
  return warning;
 }};
}
module.exports={createBrowserCsvScan};
