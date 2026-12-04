// Offline fixture provider only. Reuse the existing tested fill engine;
// snapshots, not the chart, own account state. No network or broker adapter.
const {INSTRUMENT_SPECS,createDemoCandles,snapReplayPrice,applyReplayFill,calculateTradePnl}=require('./backtestingReplay');
const {createPaperSession,submitPaperOrder,modifyPaperOrder,modifyPaperLevels,cancelPaperOrder,advancePaperTrade,checkPaperStream,freshTrade}=require('./paperExecution');
const ACCOUNT='RR-DEMO-PRACTICE';
const rootOf=id=>typeof id==='string'&&id.startsWith('RR-DEMO:')?id.slice(8):'';
const own=(o,k)=>Object.hasOwn(o,k);
function createDemoProviderExecution(now=Date.now,onChanged=()=>{}){
 const books=new Map(),ticks=new Map();
 let sequence=0,online=true,seedBalance=50000;
 const specFor=id=>{const root=rootOf(id);if(!own(INSTRUMENT_SPECS,root))throw Error('Unknown Demo contract.');return INSTRUMENT_SPECS[root];};
 const get=id=>books.get(id)??createPaperSession(id,specFor(id));
 const near=(id,n)=>{const spec=specFor(id);return snapReplayPrice(createDemoCandles(rootOf(id),1440).at(-1).close+n*spec.tickSize,spec);};
 const set=(id,book)=>books.set(id,book);
 function seed(changed=false){
  books.clear();seedBalance=changed?50125:50000;
  const mnq='RR-DEMO:MNQ',mgc='RR-DEMO:MGC',entry=near(mnq,-8);
  if(!changed){
   const b=get(mnq),p=applyReplayFill(null,{id:'demo-p-'+(++sequence),direction:'long',quantity:2,stopPrice:near(mnq,-32),targetPrice:null},entry,Math.floor(now()/1000),b.spec,'Demo sample').position;
   set(mnq,{...b,position:p,protectiveAfter:now(),protectiveReceivedAfter:now()});
  }
  const b=get(mgc);
  set(mgc,{...b,pendingOrder:{id:'demo-o-'+(++sequence),direction:changed?'long':'short',type:'limit',quantity:1,triggerPrice:near(mgc,changed?-20:20),positionId:null,stopPrice:null,targetPrice:null,afterMs:now(),afterReceivedAt:now()}});
 }
 seed();
 function view(accountId){
  const positions=[],orders=[];
  if(accountId===ACCOUNT)for(const [contractId,b] of books){
   const p=b.position;
   if(p){
    positions.push({id:p.id,contractId,side:p.direction==='long'?'Long':'Short',size:p.quantity,averagePrice:p.entryPrice,demoProtection:{stopLoss:p.stopPrice??null,takeProfit:p.targetPrice??null},pausedReason:b.pausedReason});
    for(const [field,type,suffix] of [['stopPrice',4,'stop'],['targetPrice',1,'target']])if(p[field]!=null)orders.push({id:p.id+':'+suffix,contractId,side:p.direction==='long'?'Sell':'Buy',size:p.quantity,type,status:1,limitPrice:type===1?p[field]:null,stopPrice:type===4?p[field]:null,trailPrice:null,demoProtection:true});
   }
   const o=b.pendingOrder;
   if(o)orders.push({id:o.id,contractId,side:o.direction==='long'?'Buy':'Sell',size:o.quantity,type:o.type==='market'?2:o.type==='limit'?1:4,status:1,limitPrice:o.type==='limit'?o.triggerPrice:null,stopPrice:o.type==='stop_market'?o.triggerPrice:null,trailPrice:null});
  }
  return {accountId,positions,orders,receivedAt:now()};
 }
 const balance=()=>seedBalance+[...books.values()].reduce((sum,b)=>sum+b.trades.reduce((v,t)=>v+t.pnl,0)+(b.position?.realizedPnl??0),0);
 function trade(t){
  if(!online||!t||!own(INSTRUMENT_SPECS,rootOf(t.contractId)))return;
  const id=t.contractId,b=get(id),previous=ticks.get(id),at=now();
  const result=checkPaperStream(b,previous,t,at);
  if(result.accepted)ticks.set(id,t);
  const next=result.accepted?advancePaperTrade(result.state,t,at):result.state;
  if(next!==b){set(id,next);onChanged();}
 }
 function mutate(accountId,contractId,action){
  if(accountId!==ACCOUNT||!online)return {error:'Demo Practice account is not connected.'};
  let b;try{b=get(contractId);}catch(e){return {error:e.message};}
  const tick=ticks.get(contractId),at=now(),p=b.position,o=b.pendingOrder;
  if(!freshTrade(tick,at)||b.pausedReason)return {error:'Fresh uninterrupted Demo trades required. Reconnect Demo if suspended.'};
  let result;
  switch(action.kind){
   case 'place':
   case 'close':{
    if(action.kind==='close'&&(!p||p.id!==action.id))return {error:'Position changed.'};
    const draft=action.kind==='close'?{type:'market',direction:p.direction==='long'?'short':'long',quantity:p.quantity}:action.draft;
    result=submitPaperOrder(b,draft,tick,at);
    if(result.state)result.state={...result.state,pendingOrder:{...result.state.pendingOrder,id:'demo-o-'+(++sequence)}};
    break;
   }
   case 'move':result=modifyPaperOrder(b,action.id,action.price,tick,at);break;
   case 'cancel':if(!o||o.id!==action.id)return {error:'Order changed.'};result={state:cancelPaperOrder(b,action.id)};break;
   case 'levels':result=modifyPaperLevels(b,action.id,action.changes,tick,at);break;
   default:return {error:'Unsupported Demo action.'};
  }
  if(result.error)return result;
  set(contractId,result.state);onChanged();return {ok:true};
 }
 return {view,balance,trade,mutate,seed,setOnline(value){online=value;if(!value)ticks.clear();}};
}
module.exports={createDemoProviderExecution,ACCOUNT};
