// Topstep-specific, bounded, read-only inspection shared by the two import entry paths.
const {MAX_BYTES,MAX_STAGED_BYTES,MAX_STAGED_FILES,readCsvFile,parseCsv,recognize}=require('./csvImportSandbox');
const {adapters}=require('./topstepCsvAdapter');
async function inspectTopstepFiles(files){
 if(!files.length||files.length>MAX_STAGED_FILES||files.reduce((n,f)=>n+f.size,0)>MAX_STAGED_BYTES)throw Error('Choose a smaller CSV batch (maximum 100 files and 16 MB total).');
 const result=[];
 for(const file of files){
  try{
   if(!file.name.toLowerCase().endsWith('.csv')||file.size>MAX_BYTES)throw Error('Choose a CSV file of at most 8 MB.');
   const raw=await readCsvFile(file),{header}=parseCsv(raw.text);
   const matches=adapters.filter(a=>a.detect(header));
   if(matches.length!==1)throw Error('Unrecognized or ambiguous TopstepX CSV format.');
   const format=matches[0].id;
   // Trades never proves an account. Orders contain an authoritative name.
   const accounts=format==='TopstepX Orders'?[...new Set(recognize(raw.text,adapters).records.map(r=>r.account))]:[];
   result.push({name:file.name,raw,format,accounts});
  }catch(e){throw Error(file.name+': '+e.message);}
 }
 return result;
}


// Routing uses only recognized CSV evidence, never the selected card, file
// name, a previously remembered account, or a single known Trades account.
function dropDestinations(inspection,savedNames){
 const detected=[...new Set(inspection.flatMap(f=>f.accounts))].sort();
 const hasTrades=inspection.some(f=>f.format==='TopstepX Trades');
 const saved=new Set(savedNames);
 const options=(detected.length?detected:[...saved].sort()).map(name=>({key:'account:'+name,name,saved:saved.has(name)}));
 if(!detected.length)options.push({key:'new',name:null,saved:false});
 const automatic=detected.length===1&&!hasTrades?options[0]:!detected.length&&!saved.size?options[0]:null;
 return {detected,hasTrades,options,automatic};
}
function filesForDropDestination(files,inspection,name){
 if(files.length!==inspection.length)throw Error('Import files changed. Drop the batch again.');
 const detected=new Set(inspection.flatMap(f=>f.accounts));
 if(detected.size&&!detected.has(name))throw Error('Choose an account identified in the dropped Orders files.');
 return files.filter((_,i)=>!inspection[i].accounts.length||inspection[i].accounts.includes(name));
}
module.exports={inspectTopstepFiles,dropDestinations,filesForDropDestination};
