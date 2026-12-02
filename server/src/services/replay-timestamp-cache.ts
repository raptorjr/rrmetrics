import fs from 'node:fs';
import path from 'node:path';
import {readOhlcvParquetTimestamps} from './market-data-query';

type IndexFile={normalized_storage_key:string};
type TimestampIndex={length:number;uniqueSeconds:boolean;at:(index:number)=>number|undefined;values:()=>IterableIterator<number>};
type Entry={index:TimestampIndex;bytes:number};
const DEFAULT_BYTES=32*1024*1024;
function normalizedPath(dir:string,key:string){
 if(!key.startsWith('normalized/'))throw Error('Invalid normalized historical path.');
 const name=key.slice('normalized/'.length);
 if(!name||path.basename(name)!==name||name.includes('..'))throw Error('Invalid normalized historical path.');
 return path.resolve(dir,name);
}
function identities(paths:string[]){
 return paths.map(file=>{
  const stat=fs.statSync(file,{bigint:true});
  if(!stat.isFile())throw Error('Historical source is not a file.');
  return [file,stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String);
 });
}
// Retain timestamps only, not OHLCV, and never expose the mutable buffer.
// LRU caps retained memory; same-key concurrent misses share one read.
// File identity is rechecked on every lookup and after a miss.
export class ReplayTimestampCache {
 private readonly entries=new Map<string,Entry>();
 private readonly pending=new Map<string,Promise<TimestampIndex>>();
 private bytes=0;
 constructor(private readonly maxBytes=DEFAULT_BYTES,private readonly maxEntries=12,private readonly maxPending=6){}
 get retainedBytes(){return this.bytes;}
 get retainedEntries(){return this.entries.size;}
 async get(owner:string,fingerprint:string,start:number,end:number,datasets:IndexFile[],dir:string):Promise<TimestampIndex>{
  if(!datasets.length||!Number.isFinite(start)||!Number.isFinite(end)||start>end)throw Error('Invalid historical index scope.');
  const paths=[...new Set(datasets.map(d=>normalizedPath(dir,d.normalized_storage_key)))].sort();
  const stamp=JSON.stringify(identities(paths));
  const key=JSON.stringify([owner,fingerprint,start,end,stamp]);
  const cached=this.entries.get(key);
  if(cached){this.entries.delete(key);this.entries.set(key,cached);return cached.index;}
  const existing=this.pending.get(key);
  if(existing)return existing;
  if(this.pending.size>=this.maxPending)throw Error('Historical indexes are busy. Retry.');
  const read=(async()=>{
   const timestamps=new Set<number>();
   for(const file of paths){
    for(const t of await readOhlcvParquetTimestamps(file,start,end))timestamps.add(t);
   }
   if(JSON.stringify(identities(paths))!==stamp)throw Error('Historical source changed while reading its index.');
   const values=Float64Array.from(timestamps).sort();
   let uniqueSeconds=true;
   for(let i=1;i<values.length;i++)if(Math.floor(values[i]/1000)<=Math.floor(values[i-1]/1000)){uniqueSeconds=false;break;}
   const index=Object.freeze({length:values.length,uniqueSeconds,at:(i:number)=>values[i],values:()=>values.values()});
   const bytes=values.byteLength;
   if(bytes<=this.maxBytes&&this.maxEntries>0){
    while(this.entries.size&&(this.bytes+bytes>this.maxBytes||this.entries.size>=this.maxEntries)){
     const oldest=this.entries.keys().next().value!;
     this.bytes-=this.entries.get(oldest)!.bytes;this.entries.delete(oldest);
    }
    this.entries.set(key,{index,bytes});this.bytes+=bytes;
   }
   return index;
  })();
  this.pending.set(key,read);
  try{return await read;}finally{this.pending.delete(key);}
 }
}
export const replayTimestampCache=new ReplayTimestampCache();
