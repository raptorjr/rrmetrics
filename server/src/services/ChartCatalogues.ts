import type {ChartContract} from './ProjectXChartMirror';

// The contracts each TopstepX connection may chart, kept in memory only.
// Entries expire after a quiet period and are gone after a server restart,
// while an open chart (above all on a phone) still lives on its price
// stream. A request that finds no entry reads the list again instead of
// being refused: the page only asks for it when it first loads.
export const CATALOGUE_KEEP_MS=15*60_000;
export type ChartCatalogue={at:number;contracts:ChartContract[]};
export class ChartCatalogues{
 private entries=new Map<string,ChartCatalogue>();
 private reads=new Map<string,Promise<ChartCatalogue>>();
 constructor(private readonly now=Date.now){}
 get(id:string){return this.entries.get(id);}
 set(id:string,contracts:ChartContract[]){const entry={at:this.now(),contracts};this.entries.set(id,entry);return entry;}
 /** Drops entries that are no longer fresh, except those `keep` still needs. */
 prune(keep:(id:string)=>boolean){for(const [id,entry] of this.entries)if(this.now()-entry.at>CATALOGUE_KEEP_MS&&!keep(id))this.entries.delete(id);}
 /** The stored list, or one shared read of it. A failed read is not kept.
  * `version` separates reads made with different stored sessions. */
 ensure(id:string,version:string,read:()=>Promise<ChartContract[]>):Promise<ChartCatalogue>{
  const entry=this.entries.get(id);if(entry)return Promise.resolve(entry);
  const key=JSON.stringify([id,version]),running=this.reads.get(key);if(running)return running;
  const task=Promise.resolve().then(read).then(contracts=>this.set(id,contracts)).finally(()=>{this.reads.delete(key);});
  this.reads.set(key,task);return task;
 }
}
