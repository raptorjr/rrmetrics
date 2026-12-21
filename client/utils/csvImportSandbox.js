// Shared browser-side CSV ingestion. No server or journal write capability.
const Papa=require('papaparse');
const MAX_BYTES=8*1024*1024,MAX_ROWS=50000;
const MAX_STAGED_BYTES=16*1024*1024,MAX_STAGED_FILES=100,MAX_STAGED_SOURCE_ROWS=200000;
// Preserve original bytes, including BOM/line endings, for server-side hashing.
async function readCsvFile(file){
 if(file.size>MAX_BYTES)throw Error('File exceeds 8 MB.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(bytes.length>MAX_BYTES)throw Error('File exceeds 8 MB.');
 let binary='';
 for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
 return {text:new TextDecoder().decode(bytes),base64:btoa(binary),byteCount:bytes.length};
}
function parseCsv(text){
 if(typeof text!=='string'||text.length>MAX_BYTES||text.includes('\0'))throw Error('Unsupported or oversized text file (maximum 8 MB).');
 const parsed=Papa.parse(text.replace(/^\uFEFF/,''),{skipEmptyLines:'greedy',delimiter:','});
 if(parsed.errors.length)throw Error('Invalid CSV structure.');
 const [header,...rows]=parsed.data;
 if(!header?.length||header.some(x=>!x.trim())||new Set(header).size!==header.length||!rows.length||rows.length>MAX_ROWS)throw Error('Invalid headers or row count.');
 if(rows.some(r=>r.length!==header.length))throw Error('A CSV row has the wrong number of columns.');
 return {header,rows:rows.map(r=>Object.fromEntries(header.map((h,i)=>[h,r[i]])))};
}
function recognize(text,adapters,config={}){
 const table=parseCsv(text),matches=adapters.filter(a=>a.detect(table.header));
 if(matches.length!==1)throw Error(matches.length?'Ambiguous CSV format.':'Unrecognized CSV format.');
 const adapter=matches[0];
 adapter.validateConfig?.(config);
 const records=table.rows.map((r,i)=>{
  try{return adapter.normalize(r,config);}catch(e){throw Error('Row '+(i+2)+': '+e.message);}
 });
 return {format:adapter.id,records};
}
function recordKey(record){return JSON.stringify([record.provider,record.format,record.account,record.id]);}
function createStaging(seed){
 const data=new Map(seed?.data),history=[...(seed?.history??[])],files=[...(seed?.files??[])];
 let stagedBytes=seed?.stagedBytes??0,stagedRows=seed?.stagedRows??0;
 return {
  import(text,name,adapters,config,raw){
   const at=Date.now();
   try{
    const {format,records}=recognize(text,adapters,config),incoming=new Map();let duplicates=0;
    for(const record of records){
     const key=recordKey(record),old=incoming.get(key)??data.get(key);
     if(old){
      const resolved=JSON.stringify(old)===JSON.stringify(record)?old:adapters.find(a=>a.id===format)?.resolveUpdate?.(old,record);
      if(!resolved)throw Error('Conflicting record identity; no rows imported from this file.');
      if(resolved===old){duplicates++;continue;}
     }
     incoming.set(key,record);
    }
    if(data.size+[...incoming.keys()].filter(key=>!data.has(key)).length>MAX_ROWS)throw Error('Row limit reached. Clear the preview before staging more files.');
    // Keep every accepted file version, even when all of its rows overlap.
    // Bound the original-byte staging separately from the unique record limit.
    if(raw){
     const accounts=[...new Set(records.map(r=>r.account))];
     const known=files.some(f=>f.base64===raw.base64&&f.format===format&&JSON.stringify(f.accounts)===JSON.stringify(accounts));
     if(!known){
      if(files.length>=MAX_STAGED_FILES||stagedBytes+raw.byteCount>MAX_STAGED_BYTES||stagedRows+records.length>MAX_STAGED_SOURCE_ROWS)
       throw Error('File staging limit reached. Save or clear the preview before staging more files.');
      files.push({name,base64:raw.base64,format,accounts});
      stagedBytes+=raw.byteCount;stagedRows+=records.length;
     }
    }
    for(const [key,r] of incoming)data.set(key,r);
    const entry={name,at,format,added:incoming.size,duplicates,status:'Imported'};history.unshift(entry);return entry;
   }catch(e){const waiting=e.code==='account-required';const entry={name,at,status:waiting?'Awaiting account':'Needs review',code:waiting?e.code:undefined,error:e.message,added:0,duplicates:0};history.unshift(entry);return entry;}
   finally{if(history.length>100)history.length=100;}
  },
  reject(name,error){const entry={name,at:Date.now(),status:'Needs review',error,added:0,duplicates:0};history.unshift(entry);if(history.length>100)history.length=100;return entry;},
  // Isolated candidate for a combined read-only preview. Accepted records,
  // file metadata and history are immutable entries; only the new containers
  // are mutated. A rejected candidate cannot change the original staging.
  fork:()=>createStaging({data,history,files,stagedBytes,stagedRows}),
  snapshot:()=>({records:[...data.values()],history:[...history],files:[...files]}),
  clear:()=>{data.clear();history.length=0;files.length=0;stagedBytes=0;stagedRows=0;}
 };
}
// A file is eligible only after unchanged metadata on two separate scans.
// No recursive traversal, writes, moves, or deletes. Failed files are
// recorded once per version; explicit retry clears the observation cache.
function createFolderScanner({read,accept,maxBytes=MAX_BYTES}){
 let observed=new Map(),done=new Map(),busy=false,generation=0;
 return {
  reset(){generation++;observed.clear();done.clear();},
  retryWaiting(code){for(const [name,result] of done)if(result.code===code)done.delete(name);},
  async scan(directory){
   if(busy)return;busy=true;const epoch=generation;
   try{
    const next=new Map();
    for await(const [name,handle] of directory.entries()){
     if(epoch!==generation)return;
     if(handle.kind!=='file'||!name.toLowerCase().endsWith('.csv')||name.startsWith('.')||name.startsWith('~'))continue;
     const file=await handle.getFile(),signature=file.size+':'+file.lastModified;
     if(epoch!==generation)return;
     next.set(name,signature);
     if(observed.get(name)!==signature||done.get(name)?.signature===signature)continue;
     if(file.size>maxBytes){accept(name,null,'File exceeds 8 MB.');done.set(name,{signature});continue;}
     const content=await read(file),after=await handle.getFile();
     if(epoch!==generation)return;
     if(after.size+':'+after.lastModified!==signature){next.delete(name);continue;}
     const result=accept(name,content);done.set(name,{signature,code:result?.code});
    }
    if(epoch===generation){observed=next;for(const name of done.keys())if(!next.has(name))done.delete(name);}
   }finally{busy=false;}
  }
 };
}
module.exports={MAX_BYTES,MAX_STAGED_BYTES,MAX_STAGED_FILES,MAX_STAGED_SOURCE_ROWS,readCsvFile,parseCsv,recognize,createStaging,createFolderScanner};
