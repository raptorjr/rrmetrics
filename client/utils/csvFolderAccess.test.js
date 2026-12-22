const {test}=require('node:test');
const assert=require('node:assert/strict');
const {testDeviceCsvFolder}=require('./csvFolderAccess');
const handle=(name,text,modified=1,readable=true)=>({kind:'file',async getFile(){
 const file=new File([text],name,{lastModified:modified});
 if(!readable)file.slice=()=>({arrayBuffer:async()=>{throw Error('access denied');}});
 return file;
}});
const directory=(entries=[],permission='granted')=>({async queryPermission(options){assert.deepEqual(options,{mode:'read'});return permission;},async *entries(){yield* entries;}});
test('device folder diagnostics distinguish missing, unsupported, permissions and empty readable folders',async()=>{
 assert.equal((await testDeviceCsvFolder(null,true)).state,'not-configured');
 assert.equal((await testDeviceCsvFolder(null,false)).state,'unsupported');
 assert.equal((await testDeviceCsvFolder(directory([],'prompt'),true)).state,'unavailable');
 assert.deepEqual(await testDeviceCsvFolder(directory(),true),{state:'reachable',csvCount:0,excluded:0,samples:[]});
 const unavailable={async *entries(){throw Error('unmounted');}};
 assert.equal((await testDeviceCsvFolder(unavailable,true)).state,'unavailable');
});
test('device folder test lists direct CSVs, samples recent readable bytes without staging, detects unreadable and empty files',async()=>{
 const entries=[
  ['.hidden.csv',handle('.hidden.csv','hidden')],['~partial.csv',handle('~partial.csv','tmp')],['subfolder',{kind:'directory'}],
  ['notes.txt',handle('notes.txt','notes')],['older.csv',handle('older.csv','csv',1)],['new.CSV',handle('new.CSV','csv',4)],
  ['blocked.csv',handle('blocked.csv','csv',3,false)],['empty.csv',handle('empty.csv','',5)],['mid.csv',handle('mid.csv','csv',2)],
 ];
 const out=await testDeviceCsvFolder(directory(entries),true);
 assert.deepEqual(out,{state:'reachable',csvCount:5,excluded:1,samples:[{name:'new.CSV',readable:true},{name:'blocked.csv',readable:false},{name:'mid.csv',readable:true}]});
 assert.equal((await testDeviceCsvFolder(directory(Array.from({length:5001},()=>['ignore',{kind:'directory'}])),true)).state,'unavailable');
});
