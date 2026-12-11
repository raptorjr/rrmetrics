// TopstepX export adapters: current observed Trades/Orders schemas only.
const {INSTRUMENT_SPECS}=require('./backtestingReplay');
const provider='topstepx';
const requiredTrades=['Id','ContractName','EnteredAt','ExitedAt','EntryPrice','ExitPrice','Fees','PnL','Size','Type','Commissions'];
const requiredOrders=['Id','AccountName','ContractName','Status','Type','Size','Side','CreatedAt','FilledAt','ExecutePrice','PositionDisposition'];
const nonempty=(v,label)=>{if(typeof v!=='string'||!v.trim()||v.length>250)throw Error('Invalid '+label+'.');return v.trim();};
const numeric=(v,label)=>{if(typeof v!=='string'||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim())||!Number.isFinite(Number(v)))throw Error('Invalid '+label+'.');return Number(v);};
const quantity=v=>{const n=numeric(v,'quantity');if(!Number.isSafeInteger(n)||n<=0)throw Error('Invalid quantity.');return n;};
const price=v=>numeric(v,'price');
function timestamp(v){
 const m=/^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2}):(\d{2})$/.exec(v??'');
 if(!m)throw Error('Expected TSX date/time with explicit offset.');
 const [,mo,d,y,h,min,s,sign,oh,om]=m;
 const wall=Date.UTC(+y,+mo-1,+d,+h,+min,+s),date=new Date(wall);
 if(date.getUTCFullYear()!==+y||date.getUTCMonth()!==+mo-1||date.getUTCDate()!==+d||date.getUTCHours()!==+h||date.getUTCMinutes()!==+min||date.getUTCSeconds()!==+s||+oh>14||+om>59||(+oh===14&&+om!==0))throw Error('Invalid timestamp.');
 return wall-(sign==='+'?1:-1)*(+oh*60+ +om)*60000;
}
const contract=v=>nonempty(v,'contract');
const base=(format,r,account)=>({provider,format,account,id:nonempty(r.Id,'record ID'),contract:contract(r.ContractName)});
const trades={id:'TopstepX Trades',detect:h=>requiredTrades.every(k=>h.includes(k)),validateConfig(c){
 if(typeof c.tradesAccount!=='string'||!c.tradesAccount.trim()){const e=Error('Select the account for the Trades export to continue.');e.code='account-required';throw e;}
},normalize(r,c){
 const account=nonempty(c.tradesAccount,'Trades account (configure before importing)');
 const direction=r.Type==='Long'?1:r.Type==='Short'?-1:0;
 if(!direction)throw Error('Unsupported trade direction.');
 const entryTime=timestamp(r.EnteredAt),exitTime=timestamp(r.ExitedAt);
 if(exitTime<entryTime)throw Error('Exit precedes entry.');
 return {...base(this.id,r,account),direction,entryTime,exitTime,entryPrice:price(r.EntryPrice),exitPrice:price(r.ExitPrice),size:quantity(r.Size),gross:numeric(r.PnL,'PnL'),fees:numeric(r.Fees,'fees'),commissions:numeric(r.Commissions,'commissions')};
}};
// Older overlapping files cannot regress a terminal order to a working one.
function resolveOrderUpdate(a,b){
 if(a.format!=='TopstepX Orders'||['provider','format','id','account','contract','createdAt','side','type','size','stopPrice','limitPrice'].some(k=>a[k]!==b[k]))return null;
 const rank=r=>r.status==='Pending'?0:r.status==='Working'?1:2;
 if(rank(a)===rank(b))return null;
 return rank(a)>rank(b)?a:b;
}
const orders={id:'TopstepX Orders',resolveUpdate:resolveOrderUpdate,detect:h=>requiredOrders.every(k=>h.includes(k)),normalize(r){
 const account=nonempty(r.AccountName,'account'),side=r.Side==='Bid'?1:r.Side==='Ask'?-1:0;
 if(!side)throw Error('Unsupported order side.');
 const status=r.Status;
 if(!['Filled','Cancelled','Rejected','Working','Pending','Expired'].includes(status))throw Error('Unsupported order status.');
 const filled=status==='Filled';
 return {...base(this.id,r,account),side,status,type:nonempty(r.Type,'order type'),size:quantity(r.Size),createdAt:timestamp(r.CreatedAt),time:filled?timestamp(r.FilledAt):null,price:filled?price(r.ExecutePrice):null,disposition:r.PositionDisposition,stopPrice:r.StopPrice?price(r.StopPrice):null,limitPrice:r.LimitPrice?price(r.LimitPrice):null};
}};
const adapters=[trades,orders];
function rootFor(contract){
 const match=/^([A-Z]+)[FGHJKMNQUVXZ]\d{1,4}$/.exec(contract);
 const root=Object.hasOwn(INSTRUMENT_SPECS,contract)?contract:match?.[1];
 return root&&Object.hasOwn(INSTRUMENT_SPECS,root)?root:null;
}
// Known dated deliveries share their underlying market's rate. Unknown
// contracts retain their exact symbol; do not guess their multiplier.
const costMarket=contract=>rootFor(contract)??contract;
const costKey=(account,market)=>JSON.stringify([account,market]);
function discoverCostMarkets(records){
 const found=new Map();
 for(const r of records){
  const market=costMarket(r.contract),key=costKey(r.account,market);
  const row=found.get(key)??{key,account:r.account,market,contracts:new Set(),hasOrders:false};
  row.contracts.add(r.contract);
  row.hasOrders ||= r.format===orders.id;
  found.set(key,row);
 }
 return [...found.values()].map(r=>({...r,contracts:[...r.contracts].sort()})).sort((a,b)=>a.account.localeCompare(b.account)||a.market.localeCompare(b.market));
}
function configuredRate(value){
 if(typeof value!=='number'&&(typeof value!=='string'||!/^\d+(?:\.\d*)?$|^\.\d+$/.test(value.trim())))return null;
 const n=Number(value);
 return Number.isFinite(n)&&n>=0?n:null;
}
const round=n=>Math.round(n*1e8)/1e8;
// Derive a reusable rate only if every reported row agrees on the per-side
// cost. Never extrapolate an average across changing schedules or accounts.
function inferCostRates(records,feeMode,keyFor=r=>costKey(r.account,costMarket(r.contract))){
 const rates=new Map();
 for(const r of records){
  if(r.format!==trades.id)continue;
  const key=keyFor(r);
  const rate=rates.get(key)??{fee:undefined,commission:undefined,rows:0,variableFee:false,variableCommission:false};
  const sides=2*r.size;
  const fee=feeMode==='separate'||r.commissions===0?r.fees/sides:feeMode==='inclusive'?(r.fees-r.commissions)/sides:null;
  const commission=r.commissions/sides;
  for(const [field,value,flag] of [['fee',fee,'variableFee'],['commission',commission,'variableCommission']]){
   const next=value===null?null:configuredRate(round(value));
   if(rate[field]===undefined)rate[field]=next;
   else if(rate[field]!==next){rate[field]=null;rate[flag]=true;}
  }
  rate.rows++;rates.set(key,rate);
 }
 return rates;
}
function effectiveCostRate(configured,inferred,field){
 if(configured&&Object.hasOwn(configured,field))return {value:configuredRate(configured[field]),source:'manual'};
 const value=configuredRate(inferred?.[field]);
 return {value,source:value===null?'unknown':'inferred'};
}
function resolveCostRates(records,config={}){
 const inferred=inferCostRates(records,config.feeMode);
 return new Map(discoverCostMarkets(records).map(m=>{
  const evidence=inferred.get(m.key),manual=config.costs?.[m.key];
  return [m.key,{fee:effectiveCostRate(manual,evidence,'fee'),commission:effectiveCostRate(manual,evidence,'commission'),evidence}];
 }));
}
// When history shows changing rates, use only consistent evidence from the
// position's UTC day. A reported round trip crossing midnight cannot establish
// either individual day's rates. Never guess a schedule for uncovered dates.
const utcDay=time=>Math.floor(time/86400000);
const dayCostKey=(account,market,day)=>JSON.stringify([account,market,day]);
function inferDailyCostRates(records,feeMode){
 return inferCostRates(records.filter(r=>r.format===trades.id&&utcDay(r.entryTime)===utcDay(r.exitTime)),feeMode,
  r=>dayCostKey(r.account,costMarket(r.contract),utcDay(r.entryTime)));
}
function positionCostRates(rows,position,exitTime,rates,dailyRates){
 const account=rows[0].account,market=costMarket(rows[0].contract);
 const resolved=rates.get(costKey(account,market));
 if(!resolved||utcDay(position.entryTime)!==utcDay(exitTime))return resolved;
 const daily=dailyRates.get(dayCostKey(account,market,utcDay(exitTime)));
 if(!daily)return resolved;
 const resolve=(field,variable)=>{
  const current=resolved[field];
  return current.source==='unknown'&&resolved.evidence?.[variable]
   ?effectiveCostRate(null,daily,field):current;
 };
 return {...resolved,fee:resolve('fee','variableFee'),commission:resolve('commission','variableCommission')};
}
function events(rows,kind){
 const out=[];
 for(const r of rows)if(kind===trades.id){
  out.push({time:r.entryTime,side:r.direction,size:r.size,price:r.entryPrice,role:'Opening'},{time:r.exitTime,side:-r.direction,size:r.size,price:r.exitPrice,role:'Closing',gross:r.gross,fees:r.fees,commissions:r.commissions});
 }else if(r.status==='Filled')out.push({time:r.time,side:r.side,size:r.size,price:r.price,role:r.disposition});
 return out;
}
// Only exact same-direction simultaneous events may be coalesced. Same
// second opening/closing order is not recoverable from these CSV timestamps.
function addPositionEvent(position,e){
 const key=JSON.stringify([e.time,e.side,e.price,e.role]);
 position.eventGroups.set(key,(position.eventGroups.get(key)??0)+e.size);
}
function reconstruct(rows,kind,config,rates,dailyRates){
 const byTime=new Map();
 for(const e of events(rows,kind)){
  const list=byTime.get(e.time)??[];list.push(e);byTime.set(e.time,list);
 }
 let position=null,warning='',warningAt=null,completed=[];
 let leadingGap=null, started=false;
 const root=rootFor(rows[0].contract),spec=root?INSTRUMENT_SPECS[root]:null;
 for(const [time,list] of [...byTime].sort((a,b)=>a[0]-b[0])){
  if(list.some(e=>e.side!==list[0].side||e.role!==list[0].role)||!['Opening','Closing'].includes(list[0].role)){warning='Ambiguous execution sequence';warningAt=time;break;}
  const first=list[0];
  if(kind===orders.id&&!started){
   if(first.role==='Closing'){
    if(!leadingGap)leadingGap={side:first.side,time,recovered:false};
    if(first.side===leadingGap.side)continue;
    warning='Closing directions disagree before a known opening.';warningAt=time;break;
   }
   // Orders have a single net position per account/contract. An opening
   // in the closing side's direction proves the earlier inventory was flat
   // by this later timestamp. An opening in the old direction can be a scale-in.
   if(leadingGap&&first.side!==leadingGap.side)break;
   if(leadingGap)leadingGap.recovered=true;
   started=true;
  }
  for(const e of list){
   if(e.role==='Opening'){
    if(!position)position={entryTime:time,direction:e.side,remaining:0,peak:0,size:0,entryValue:0,exitValue:0,gross:0,fees:0,commissions:0,eventGroups:new Map()};
    if(position.direction!==e.side){warning='Conflicting opening direction.';break;}
    addPositionEvent(position,e);
    position.remaining+=e.size;position.peak=Math.max(position.peak,position.remaining);position.size+=e.size;position.entryValue+=e.size*e.price;
   }else{
    if(!position||position.direction===e.side||e.size>position.remaining){warning='Incomplete or unmatched closing execution.';break;}
    addPositionEvent(position,e);
    position.remaining-=e.size;position.exitValue+=e.size*e.price;
    if(kind===trades.id){position.gross+=e.gross;position.fees+=e.fees;position.commissions+=e.commissions;}
    if(!position.remaining){
     const p=position, gross=kind===trades.id?round(p.gross):spec?round((p.exitValue-p.entryValue)*p.direction*spec.pointValue):null;
     const resolved=positionCostRates(rows,p,time,rates,dailyRates);
     const feeRate=resolved?.fee.value??null,commissionRate=resolved?.commission.value??null;
     const fees=kind===trades.id?round(p.fees):feeRate===null?null:round(2*p.size*feeRate);
     const commissions=kind===trades.id?round(p.commissions):commissionRate===null?null:round(2*p.size*commissionRate);
     const cost=kind===trades.id?(config.feeMode==='separate'?fees+commissions:config.feeMode==='inclusive'||commissions===0?fees:null):fees===null||commissions===null?null:fees+commissions;
     completed.push({entryTime:p.entryTime,exitTime:time,direction:p.direction,size:p.size,peak:p.peak,entryPrice:round(p.entryValue/p.size),exitPrice:round(p.exitValue/p.size),gross,executionKey:JSON.stringify([...p.eventGroups].sort((a,b)=>a[0].localeCompare(b[0]))),cost:cost===null?null:round(cost),net:cost===null||gross===null?null:round(gross-cost),costSource:cost===null?'unknown':kind===trades.id?'reported':resolved?.fee.source==='inferred'||resolved?.commission.source==='inferred'?'inferred':'configured',fees,commissions});
     position=null;
    }
   }
  }
  if(warning)break;
 }
 const blockedGap=leadingGap&&!leadingGap.recovered&&!warning;
 return {completed,warning:blockedGap?'Incomplete or unmatched closing execution.':warning,
  warningAt:blockedGap?leadingGap.time:warningAt,open:!!position,leadingGap};
}
function eventTotals(rows,kind){
 const totals=new Map();
 for(const e of events(rows,kind)){const key=JSON.stringify([e.time,e.side,e.price,e.role]);totals.set(key,(totals.get(key)??0)+e.size);}
 return totals;
}
function analyze(records,config={}){
 const rates=resolveCostRates(records,config),dailyRates=inferDailyCostRates(records,config.feeMode),scopes=new Map();
 for(const r of records){
  const key=JSON.stringify([r.account,r.contract]),scope=scopes.get(key)??{account:r.account,contract:r.contract,trades:[],orders:[]};
  scope[r.format===trades.id?'trades':'orders'].push(r);scopes.set(key,scope);
 }
 return [...scopes.values()].map(s=>{
  const summarize=(rows,kind)=>{
   if(!rows.length)return null;
   const result=reconstruct(rows,kind,config,rates,dailyRates),p=result.completed;
   const sum=k=>p.length&&p.every(x=>x[k]!==null)?round(p.reduce((n,x)=>n+x[k],0)):null;
   return {...result,rows:rows.length,filled:kind===orders.id?rows.filter(r=>r.status==='Filled').length:null,gross:sum('gross'),cost:sum('cost'),net:sum('net'),fees:sum('fees'),commissions:sum('commissions'),reportedFees:kind===trades.id?round(rows.reduce((n,r)=>n+r.fees,0)):null,reportedCommissions:kind===trades.id?round(rows.reduce((n,r)=>n+r.commissions,0)):null};
  };
  const t=summarize(s.trades,trades.id),o=summarize(s.orders,orders.id),a=eventTotals(s.trades,trades.id),b=eventTotals(s.orders,orders.id);
  const match=t&&o?{matched:[...a].filter(([k,v])=>b.get(k)===v).length,trades:a.size,orders:b.size,exact:a.size===b.size&&[...a].every(([k,v])=>b.get(k)===v)}:null;
  return {account:s.account,contract:s.contract,trades:t,orders:o,match};
 });
}
// Each source reconstructs independently. Union disjoint completed positions;
// prefer reported Trades costs only for exactly matching execution groups.
// A mismatched overlapping interval is evidence of uncertainty, not an extra trade.
function reconcileTestPositions(records,config={},unpricedOrders=null){
 const positions=[],issues=[];
 for(const scope of analyze(records,config)){
  const grouped=new Map();
  const report=(reason,count=1,action='')=>{
   const prior=grouped.get(reason);
   if(prior)prior.count+=count;
   else {const issue={account:scope.account,contract:scope.contract,reason,count,action};grouped.set(reason,issue);issues.push(issue);}
  };
  for(const [name,result] of [['Trades',scope.trades],['Orders',scope.orders]]){
   if(result?.leadingGap?.recovered)report(name+': incomplete leading history',1,'Import an earlier Orders export that includes the missing opening executions. Later complete positions are included.');
   if(result?.warning)report(name+': '+result.warning,1,'Export a wider period including opening and closing executions. If needed, include the Trades export.');
   else if(result?.open)report(name+': unclosed execution sequence',1,'Import the remaining executions after the position closes.');
  }
  const t=scope.trades?.completed??[],o=scope.orders?.completed??[],union=[];
  let i=0,j=0;
  while(i<t.length||j<o.length){
   const a=t[i],b=o[j];
   if(!b||(a&&a.exitTime<b.entryTime)){union.push({...a,source:'Trades'});i++;continue;}
   if(!a||b.exitTime<a.entryTime){union.push({...b,source:'Orders'});j++;continue;}
   if(a.executionKey===b.executionKey&&a.gross===b.gross){union.push({...a,source:'Both'});i++;j++;continue;}
   // Consume the entire connected overlap, so a partial conflict cannot leak
   // through as another complete position.
   let end=Math.max(a.exitTime,b.exitTime);let count=0;
   while(true){
    let advanced=false;
    while(i<t.length&&t[i].entryTime<=end){end=Math.max(end,t[i++].exitTime);count++;advanced=true;}
    while(j<o.length&&o[j].entryTime<=end){end=Math.max(end,o[j++].exitTime);count++;advanced=true;}
    if(!advanced)break;
   }
   report('Conflicting overlapping Trades/Orders positions',count,'Re-export both formats for the same account and period, including complete positions.');
  }
  for(const p of union){
   if(p.gross===null){report('Unknown instrument multiplier',1,'Import the matching Trades export with reported gross P/L.');continue;}
   if(p.net===null){
    if(p.source==='Orders'&&unpricedOrders){
     unpricedOrders.push({...p,account:scope.account,contract:scope.contract,ticker:rootFor(scope.contract)??scope.contract});
     continue;
    }
    if(p.source!=='Orders'&&(!config.feeMode||config.feeMode==='unknown'))report('Trades fee interpretation required',1,'Choose whether reported fees include commissions in Trading cost settings.');
    else report('Orders trading costs unavailable',1,'Import matching Trades, or configure the missing fee/commission rates in Trading cost settings. Use a matching historical rate; RR can infer consistent rates from Trades on the same UTC day.');
    continue;
   }
   // Inclusive reported fees contain the commission component. Persist only
   // the non-commission fee so the normal journal sums the two correctly.
   const fees=p.source!=='Orders'&&config.feeMode==='inclusive'?round(p.fees-p.commissions):p.fees;
   if(fees===null||p.commissions===null||fees<0||p.commissions<0||![p.net,p.gross,fees,p.commissions,p.entryPrice,p.exitPrice].every(Number.isFinite)){
    report('Invalid or unresolved fee breakdown',1,'Verify the fee interpretation against the original Trades export.');continue;
   }
   positions.push({...p,fees,account:scope.account,contract:scope.contract,ticker:rootFor(scope.contract)??scope.contract});
  }
 }
 return {positions,issues};
}

module.exports={resolveOrderUpdate,adapters,analyze,timestamp,rootFor,costKey,discoverCostMarkets,configuredRate,reconcileTestPositions,inferCostRates,resolveCostRates};
