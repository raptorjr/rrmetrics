const {test}=require('node:test');
const assert=require('node:assert/strict');
const {rememberCsvFolder,restoreCsvFolder}=require('./csvFolderPermission');

test('remembered Topstep directories are isolated by profile and exact account; legacy unscoped handles are not reused',async()=>{
 const data=new Map([['topstep:alice',{name:'Legacy unspecific folder'}]]);
 const original=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');
 Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:{
  open(){
   const request={result:{
    close(){},
    transaction(){
     const tx={objectStore:()=>({
      get:key=>({result:data.get(key)}),
      put:(value,key)=>{data.set(key,value);return {result:key};}
     })};
     queueMicrotask(()=>tx.oncomplete());
     return tx;
    }
   }};
   queueMicrotask(()=>request.onsuccess());
   return request;
  }
 }});
 try{
  assert.equal(await restoreCsvFolder('alice','Practice'),undefined);
  const practice={name:'Practice folder'},funded={name:'Funded folder'};
  await rememberCsvFolder(practice,'alice','Practice');
  await rememberCsvFolder(funded,'alice','Funded');
  assert.deepEqual(await restoreCsvFolder('alice','Practice'),practice);
  assert.deepEqual(await restoreCsvFolder('alice','Funded'),funded);
  assert.equal(await restoreCsvFolder('bob','Practice'),undefined);
  assert.equal(await restoreCsvFolder('alice','practice'),undefined);
 }finally{
  if(original)Object.defineProperty(globalThis,'indexedDB',original);else delete globalThis.indexedDB;
 }
});
