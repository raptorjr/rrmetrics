// Explicit read-only market stream, with validated events and bounded batching.
import {createRequire} from 'node:module';
import {openProjectXServerHub,type HubTerminal} from './ProjectXServerHub';
const require=createRequire(import.meta.url);
type Tick={ms:number;price:number;volume:number};
type Quote={ms:number;price:number;previousClose?:number;bid?:number;ask?:number};
type Hub={invoke:(method:string,args?:string[])=>Promise<void>;close:()=>void;isOpen:()=>boolean;failureReason?:()=>string|null;terminal?:()=>HubTerminal|null};
type OpenMarketHub=(token:string,signal:AbortSignal,event:(target:string,args:unknown)=>void)=>Promise<Hub>;
const openDefault:OpenMarketHub=(token,signal,event)=>openProjectXServerHub('market',token,signal,event);
const decode=require('../../../client/utils/projectxMarketEvents.js').decodeMarketEvent as (target:string,args:unknown,id:string)=>{trades:Tick[];quotes:Quote[];invalidTrades:number};
export function createMarketMirrorEvents(ids:string[],max=10000){
 const allowed=new Set(ids);
 const pending=new Map<string,{contractId:string;trades:Tick[];quote:Quote|null}>();
 let count=0,overflow=false,revoked=false,replaced=false;
 function event(target:string,args:unknown){
  if(target==='GatewayLogout'){revoked=true;pending.clear();count=0;return;}
  if(target==='GatewayMarketDataReplaced'){replaced=true;pending.clear();count=0;return;}
  if(overflow||revoked||replaced||!Array.isArray(args)||typeof args[0]!=='string'||!allowed.has(args[0])||!['GatewayTrade','GatewayQuote'].includes(target))return;
  const contractId=args[0],decoded=decode(target,args,contractId);
  if(decoded.invalidTrades||count+decoded.trades.length>max){overflow=true;pending.clear();return;}
  if(!decoded.trades.length&&!decoded.quotes.length)return;
  const item=pending.get(contractId)??{contractId,trades:[],quote:null};
  for(const t of decoded.trades)item.trades.push(t);
  count+=decoded.trades.length;
  for(const q of decoded.quotes)if(!item.quote||q.ms>=item.quote.ms)item.quote=q;
  pending.set(contractId,item);
 }
 function drain(){const result={events:[...pending.values()],overflow,revoked,replaced};pending.clear();count=0;return result;}
 return {event,drain,failed:()=>overflow||revoked||replaced,revoked:()=>revoked,replaced:()=>replaced};
}
export async function connectMarketMirror(token:string,ids:string[],signal:AbortSignal,event:(target:string,args:unknown)=>void,open:OpenMarketHub=openDefault){
 if(!token||signal.aborted||!ids.length||ids.length>12||new Set(ids).size!==ids.length)throw Error('Market stream unavailable.');
 const hub=await open(token,signal,event);
 try{
  for(const id of ids)for(const method of ['SubscribeContractQuotes','SubscribeContractTrades']){
   if(signal.aborted)throw Error('Cancelled');
   await hub.invoke(method,[id]);
  }
  if(!hub.isOpen()||signal.aborted)throw Error('Market stream unavailable.');
  return hub;
 }catch(error){hub.close();throw error;}
}
