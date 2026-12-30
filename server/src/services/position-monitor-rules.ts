// Position & Order Monitor: what is worth a message. Pure rules, no I/O.
// It only looks. Nothing here can place, change or cancel an order.
export type MonitorOptions={orders:boolean;exits:boolean;beforeClose:boolean;noStop:boolean;closeMinutes:number};
// Every message is the user's own choice, off until it is turned on (owner
// decisions, 2026-12-24 and 2026-12-25). `orders` covers leftover orders, too
// many exit orders and a lost view of the account.
export const DEFAULT_OPTIONS:MonitorOptions={orders:false,exits:false,beforeClose:false,noStop:false,closeMinutes:15};
export type Order={id:number;contractId:string;side:string;size:number;type:number;status:number;limitPrice?:number|null;stopPrice?:number|null;fillVolume?:number|null;parentOrderId?:number|null};
export type Position={contractId:string;side:string;size:number;averagePrice:number};
export type Trade={id:number;orderId:number;contractId:string;size:number;price:number;profitAndLoss:number|null;voided:boolean;creationTimestamp:string};
export type Observation={accounts:{id:number;name:string;balance?:number;currencyCode?:string}[];snapshots:{accountId:number;positions:Position[]|null;orders:Order[]|null;receivedAt:number|null;error:string|null}[];histories:{accountId:number;trades:Trade[]|null}[]};
export type Message={key:string;title:string;body:string;expiresAt:number};
type Held={size:number;side:string;exits:number[]};
type Problem={since:number;sent:boolean};
type Fill={accountId:number;contractId:string;kind:'SL'|'TP';quantity:number;value:number;pnl:number|null;since:number};
export type MonitorState={since:number;accounts:Record<string,{name:string;readAt:number;held:Record<string,Held>}>;problems:Record<string,Problem>;blind:Record<string,number>;exitOrders:Record<string,{kind:'SL'|'TP';at:number}>;seenTrades:number[];fills:Record<string,Fill>;levels?:Record<string,{since:number|null;day:string|null}>;levelBlind?:Record<string,{since:number;sent:boolean}>};
export type Helpers={symbol:(contractId:string)=>string;hidden:(price:number,average:number,contractId:string)=>boolean;closeAt:(contractId:string,now:number)=>number|null};
// A limit or stop entry waiting at TopstepX, with the SL and TP RR is to set
// when it fills (client/utils/practiceWaitingEntries.js).
export type Planned={accountId:number;contractId:string;orderId:number|null;side:'long'|'short';size:number;seen:null|'same'|'against';applied:boolean};
export const emptyState=(now:number):MonitorState=>({since:now,accounts:{},problems:{},blind:{},exitOrders:{},seenTrades:[],fills:{}});
// Ordinary changes take a second or two, and RR tidies up after itself. A
// problem must still be there in a read made this long after it was seen.
const PLAN_MS=15000,SETTLE_MS=5000,NO_STOP_MS=60000,FILL_WAIT_MS=3000;
// With no RR open, the server reads once a minute. Three missed reads is blind.
export const BLIND_MS=200000;
const HOUR=3600000,DAY=24*HOUR;
const isStop=(o:Order)=>[3,4,5].includes(o.type),isTarget=(o:Order)=>[1,6,7].includes(o.type);
const left=(o:Order)=>o.size-(o.fillVolume&&o.fillVolume>0?o.fillVolume:0);
const plural=(n:number,word:string)=>n+' '+word+(n===1?'':'s');
const describe=(o:Order)=>o.side.toLowerCase()+' '+(isStop(o)?'stop':isTarget(o)?'limit':'order')+' '+left(o)+((o.stopPrice??o.limitPrice)!=null?' at '+(o.stopPrice??o.limitPrice):'');
const money=(n:number)=>(n<0?'-':'+')+'$'+Math.abs(n).toFixed(2);
// Contracts without a working stop. A stop so far away that it means "none"
// (see practiceBracketTrading.js) protects nothing.
function unprotected(p:Position,exits:Order[],hidden:Helpers['hidden']){
 const stops=exits.filter(o=>isStop(o)&&!(o.stopPrice!=null&&hidden(o.stopPrice,p.averagePrice,p.contractId)));
 return Math.max(0,p.size-stops.reduce((n,o)=>n+left(o),0));
}
export function evaluateMonitor(prior:MonitorState,seen:Observation|null,watched:number[]|null,options:MonitorOptions,help:Helpers,now:number,planned:Planned[]=[]):{state:MonitorState;messages:Message[];check:boolean}{
 const state:MonitorState=structuredClone(prior),messages:Message[]=[],problems:Record<string,Problem>={};let check=false;
 const say=(key:string,title:string,body:string,expiresAt=now+HOUR)=>messages.push({key,title,body,expiresAt});
 // Keeps a problem until it is gone and speaks once, when it has lasted.
 const problem=(key:string,readAt:number,settle:number,message:()=>[string,string,number?])=>{
  const p=problems[key]=state.problems[key]??{since:now,sent:false};
  if(p.sent)return;
  if(settle&&readAt<p.since+settle){if(now>=p.since+settle-SETTLE_MS)check=true;return;}
  p.sent=true;const [title,body,expiresAt]=message();say(key,title,body,expiresAt);
 };
 const included=(id:number)=>watched===null||watched.includes(id),read=new Set<string>();
 for(const s of seen?.snapshots??[]){
  if(!included(s.accountId)||s.error||!s.positions||!s.orders||!s.receivedAt)continue;
  const id=String(s.accountId);read.add(id);
  const account=state.accounts[id]??={name:'',readAt:0,held:{}};
  account.name=seen!.accounts.find(a=>a.id===s.accountId)?.name??account.name;
  account.readAt=s.receivedAt;
  const working=s.orders.filter(o=>[1,6].includes(o.status)&&left(o)>0);
  for(const contractId of new Set([...s.positions.map(p=>p.contractId),...Object.keys(account.held)])){
   const p=s.positions.find(p=>p.contractId===contractId&&p.size>0),name=help.symbol(contractId),own=working.filter(o=>o.contractId===contractId),where=' · '+account.name;
   if(!p){
    // Orders that were exits of the trade that is now closed.
    const before=account.held[contractId],orders=own.filter(o=>before.exits.includes(o.id));
    if(!orders.length){delete account.held[contractId];continue;}
    account.held[contractId]={size:0,side:before.side,exits:orders.map(o=>o.id)};
    if(options.orders)problem('leftover:'+id+':'+contractId+':'+orders.map(o=>o.id).sort((a,b)=>a-b).join(','),account.readAt,SETTLE_MS,()=>['Leftover order'+where,
     name+' is closed, but '+(orders.length===1?'an order from that trade is':plural(orders.length,'order')+' from that trade are')+' still working: '+orders.map(describe).join(', ')+'. '+(orders.length===1?'It':'They')+' can open a new trade. Check it in RR or TopstepX.']);
    continue;
   }
   const exits=own.filter(o=>o.side!==(p.side==='Long'?'Buy':'Sell'));
   const plans=planned.filter(x=>x.accountId===s.accountId&&x.contractId===contractId),side=p.side==='Long'?'long':'short',waits=(o:Order)=>plans.some(x=>x.orderId===o.id);
   // Entries that wait are not exits, but they too are left when it closes.
   account.held[contractId]={size:p.size,side:p.side,exits:own.filter(o=>exits.includes(o)||waits(o)).map(o=>o.id)};
   // Filled while RR was closed: its SL and TP are still TopstepX's own.
   const filled=options.orders?plans.find(x=>x.orderId!==null&&x.side===side&&x.seen!=='same'&&!x.applied&&p.size<=x.size&&!own.some(o=>o.id===x.orderId)):undefined;
   if(filled)problem('plan:'+id+':'+contractId+':'+filled.orderId,account.readAt,PLAN_MS,()=>['Order filled'+where,
    name+' '+side+' '+p.size+'. Open RR to set your SL and TP. Until then TopstepX\'s own distances apply.']);
   for(const o of exits)if((isStop(o)||isTarget(o))&&!waits(o))state.exitOrders[o.id]={kind:isStop(o)?'SL':'TP',at:now};
   for(const [kind,is] of [['SL',isStop],['TP',isTarget]] as const){
    // One order for the whole position is TopstepX's own; it shrinks by itself.
    const rows=exits.filter(o=>is(o)&&!waits(o)),own=rows.find(o=>left(o)>=p.size),total=rows.filter(o=>o!==own).reduce((n,o)=>n+left(o),0);
    if(options.orders&&total>p.size)problem('over:'+id+':'+contractId+':'+kind,account.readAt,SETTLE_MS,()=>['Too many '+kind+' orders'+where,
     name+': you hold '+p.size+', but separate '+kind+' orders cover '+total+'. If they all fill, a new trade opens the other way. Check it in RR or TopstepX.']);
   }
   if(options.noStop){
    const open=unprotected(p,exits,help.hidden);
    if(open)problem('nostop:'+id+':'+contractId+':'+p.side,account.readAt,NO_STOP_MS,()=>['No SL'+where,
     name+' '+p.side.toLowerCase()+' '+p.size+(open===p.size?' has no SL.':': '+open+' of '+p.size+' contracts have no SL.')]);
   }
   if(options.beforeClose){
    const at=help.closeAt(contractId,now),minutes=at===null?Infinity:Math.ceil((at-now)/60000);
    if(at!==null&&minutes>0&&minutes<=options.closeMinutes)problem('close:'+id+':'+contractId+':'+at,account.readAt,0,()=>['Trading closes in '+plural(minutes,'minute')+where,
     'You still hold '+name+' '+p.side.toLowerCase()+' '+p.size+'.',at]);
   }
  }
 }
 // A problem in an account that was not read is neither confirmed nor over.
 for(const [key,p] of Object.entries(state.problems))if(!problems[key]&&!read.has(key.split(':')[1]))problems[key]=p;
 state.problems=problems;
 // SL or TP filled. Several fills of one order become one message.
 const known=new Set(state.seenTrades);
 for(const h of seen?.histories??[]){
  if(!included(h.accountId))continue;
  for(const t of h.trades??[]){
   const exit=state.exitOrders[t.orderId];
   if(!exit||known.has(t.id)||t.voided||Date.parse(t.creationTimestamp)<state.since)continue;
   known.add(t.id);if(!options.exits)continue;
   const f=state.fills[t.orderId]??={accountId:h.accountId,contractId:t.contractId,kind:exit.kind,quantity:0,value:0,pnl:0,since:now};
   f.quantity+=t.size;f.value+=t.price*t.size;f.pnl=f.pnl===null||t.profitAndLoss===null?null:f.pnl+t.profitAndLoss;
  }
 }
 state.seenTrades=[...known].slice(-500);
 for(const [orderId,f] of Object.entries(state.fills)){
  if(now-f.since<FILL_WAIT_MS)continue;
  delete state.fills[orderId];if(!options.exits)continue;
  const account=state.accounts[f.accountId],rest=account?.held[f.contractId]?.size??0,price=Number((f.value/f.quantity).toPrecision(10));
  say('fill:'+f.accountId+':'+orderId+':'+now,f.kind+' hit'+(account?' · '+account.name:''),help.symbol(f.contractId)+' '+f.quantity+' at '+price+(f.pnl===null?'':', '+money(f.pnl)+' before fees')+'. '+(rest?plural(rest,'contract')+' left.':'Position closed.'),now+HOUR/6);
 }
 for(const [k,v] of Object.entries(state.exitOrders))if(now-v.at>DAY)delete state.exitOrders[k];
 // Lost view, only while there is something to look after.
 for(const [id,a] of Object.entries(state.accounts)){
  if(!included(Number(id))){delete state.accounts[id];delete state.blind[id];continue;}
  if(!options.orders){delete state.blind[id];continue;}
  const held=Object.entries(a.held),age=now-a.readAt;
  if(state.blind[id]!==undefined){
   if(age<BLIND_MS/2){delete state.blind[id];const open=held.filter(([,h])=>h.size);say('seen:'+id+':'+now,'Account visible again · '+a.name,open.length?'Open now: '+open.map(([c,h])=>help.symbol(c)+' '+h.side.toLowerCase()+' '+h.size).join(', ')+'.':'No open positions.',now+HOUR/2);}
  }else if(held.length&&age>BLIND_MS){
   state.blind[id]=now;
   say('blind:'+id+':'+now,'Cannot see your account · '+a.name,'The server has not reached this account for '+plural(Math.round(age/60000),'minute')+'. Last seen: '+held.map(([c,h])=>help.symbol(c)+(h.size?' '+h.side.toLowerCase()+' '+h.size:' leftover order')).join(', ')+'. Check TopstepX.');
  }
 }
 return {state,messages,check};
}
