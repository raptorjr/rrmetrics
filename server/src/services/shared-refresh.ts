// Scope is compared before joining a running refresh. The work belongs to
// the server, not the request that happened to start it.
export class SharedRefresh<T>{
 private flights=new Map<string,{scope:string;promise:Promise<T>}>();
 constructor(private limit=128){}
 run(key:string,scope:string,work:()=>Promise<T>):{joined:boolean;promise:Promise<T>}|null{
  const existing=this.flights.get(key);
  if(existing)return existing.scope===scope?{joined:true,promise:existing.promise}:null;
  if(this.flights.size>=this.limit)return null;
  const promise=Promise.resolve().then(work);
  const entry={scope,promise};this.flights.set(key,entry);
  const cleanup=()=>{if(this.flights.get(key)===entry)this.flights.delete(key);};
  void promise.then(cleanup,cleanup);
  return {joined:false,promise};
 }
}
