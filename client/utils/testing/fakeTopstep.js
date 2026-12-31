// Offline fake of TopstepX with Position Brackets, for tests only.
const assert=require('node:assert/strict');
const {createBracketTrading,bracketView}=require('../practiceBracketTrading');
const {validPlan}=require('../practiceWaitingEntries');
const {asWorkingOrder,joined}=require('../joinOrders');
const accountId=77,contractId='CON.F.US.MGC.G27',tick=.1;
const r=v=>Number((Math.round(v/tick)*tick).toPrecision(14));
function topstep({tick=.1,price=3642.4,contractId='CON.F.US.MGC.G27',risk=500,bracket=true,target=true,lag=0,answer={},fill=true,readFails=0,others=[],walk=null,turnBracket=true,joinAs='own',spread=1,entryCheck=null}={}){
 const r=v=>Number((Math.round(v/tick)*tick).toPrecision(14));
 let next=100,mark=price,position=null,orders=[...others],at=0,history=[],lastId=null,saves=true;const sent=[],ended=new Map(),stored=new Map();
 const plans={load:async()=>structuredClone([...stored.values()]),save:async p=>{if(!saves)throw Error('save');assert.ok(validPlan(p),JSON.stringify(p));stored.set(p.tag,structuredClone(p));},remove:async tag=>{stored.delete(tag);}};
 const sign=()=>position.type===1?1:-1;
 const sync=opened=>{
  if(!position){orders=orders.filter(o=>o.customTag||o.foreign);return;}
  if(opened&&bracket){
   const d=risk/position.size*tick,exit=position.type===1?1:0;
   orders.push({id:next++,accountId,contractId,type:4,side:exit,size:position.size,status:1,stopPrice:r(position.averagePrice-sign()*d)});
   if(target)orders.push({id:next++,accountId,contractId,type:1,side:exit,size:position.size,status:1,limitPrice:r(position.averagePrice+sign()*d)});
  }
  orders=orders.map(o=>o.customTag||o.foreign?o:{...o,size:position.size});
 };
 // joinAs: how TopstepX lists a join order: its own type, as a limit, or
 // without a price. The real reader turns the first into a limit.
 const snap=()=>structuredClone({orders:orders.map(asWorkingOrder),positions:position?[position]:[]});
 const trade=(side,size)=>{
  const n=(position?sign()*position.size:0)+(side===0?1:-1)*size,opened=!position;
  const flip=!!position&&n!==0&&Math.sign(n)!==sign();if(flip){position=null;sync();}
  position=n?{id:5,accountId,contractId,type:n>0?1:2,size:Math.abs(n),averagePrice:position?.averagePrice??mark}:null;sync(opened||flip&&turnBracket);
 };
 // walk: a market that moves with time and fills what it touches.
 let moving=false;
 const delay=async ms=>{at+=ms;if(!walk||moving)return;moving=true;for(let i=0;i<Math.ceil(ms/500);i++){mark=r(mark+walk()*tick);for(const o of [...orders]){if(!orders.includes(o)||o.foreign)continue;const buy=o.side===0,hit=o.type===4?(buy?mark>=o.stopPrice:mark<=o.stopPrice):(buy?mark<=o.limitPrice:mark>=o.limitPrice);if(!hit)continue;const native=!o.customTag;fillOrder(orders.find(x=>x.id===o.id));if(native)break;}}moving=false;};
 const io={accountId,authorize:async()=>answer.locked!==true,
  readBook:async()=>{if(readFails-->0)throw Error('read');if(lag&&history.length){const old=history.filter(h=>h.until>at);if(old.length)return old[0].book;}return snap();},
  send:async(route,b)=>{
   sent.push([route,b]);const a=answer[route];
   if(a==='refuse')return {success:false,errorCode:2};
   if(a==='lost-before')throw Error('timeout');
   const before=snap();
   if(route==='Order/place'&&joined(b)){assert.equal(b.type,b.side===0?6:7);assert.equal(b.limitPrice,null);assert.equal(b.stopPrice,null);const o={id:next++,accountId,contractId,type:joinAs==='limit'?1:b.type,side:b.side,size:b.size,status:1,customTag:b.customTag,limitPrice:joinAs==='unpriced'?null:r(mark+(b.side===0?-1:1)*spread*tick)};orders.push(o);lastId=o.id;}
   else if(route==='Order/place'&&b.type!==2){const o={id:next++,accountId,contractId,type:b.type,side:b.side,size:b.size,status:1,customTag:b.customTag,...(b.type===4?{stopPrice:b.stopPrice}:{limitPrice:b.limitPrice})};assert.ok(b.type===4?(b.side===1?b.stopPrice<mark:b.stopPrice>mark):(b.side===1?b.limitPrice>mark:b.limitPrice<mark),'separate order on the wrong side');orders.push(o);lastId=o.id;check();}
   else if(route==='Order/cancel'){const o=orders.find(x=>x.id===b.orderId);if(!o)return {success:false,errorCode:5};ended.set(o.id,{...o,status:3,fillVolume:o.fillVolume??0});orders=orders.filter(x=>x!==o);}
   else if(route==='Order/place'){if(fill)trade(b.side,b.size);}
   else if(route==='Order/modify'){const o=orders.find(x=>x.id===b.orderId);assert.ok(o);if(b.size!==undefined){assert.match(o.customTag??'',/^rrp-in-/);o.size=b.size;}check();
    if(b.stopPrice!=null){assert.ok(o.side===1?b.stopPrice<mark:b.stopPrice>mark,'stop on the wrong side');o.stopPrice=b.stopPrice;}
    if(b.limitPrice!=null){assert.ok(o.side===1?b.limitPrice>=mark:b.limitPrice<=mark,'target on the wrong side');o.limitPrice=b.limitPrice;}}
   else if(route==='Position/partialCloseContract')trade(position.type===1?1:0,b.size);
   else if(route==='Position/closeContract'){if(position)trade(position.type===1?1:0,position.size);}
   else throw Error('unexpected '+route);
   if(lag)history=[{until:at+lag,book:before}];
   if(a==='lost-after')throw Error('timeout');
   return {success:true,errorCode:0,orderId:route==='Order/place'?(b.type===2?next++:lastId):undefined};
  }};
 // The rule that keeps a split safe: separate orders on one side never add up
 // to more than the position.
 const check=()=>{for(const type of [1,4])assert.ok(orders.filter(o=>o.type===type&&/^rrp-in-/.test(o.customTag??'')).reduce((n,o)=>n+o.size,0)<=(position?.size??0),'too many separate orders');};
 const fillOrder=(o,n=o.size-(o.fillVolume??0),price=o.limitPrice??o.stopPrice)=>{const filled=(o.fillVolume??0)+n;orders=orders.filter(x=>x.id!==o.id);if(filled<o.size)orders.push({...o,fillVolume:filled});else ended.set(o.id,{...o,status:2,fillVolume:filled,updateTimestamp:String(1000+ended.size)});if(!position)mark=price;trade(o.side,n);};
 io.readOrder=async n=>{const o=ended.get(n);if(!o)throw Error('unknown');return {...o};};
 const engine=createBracketTrading({io,plans,contractId,tickSize:tick,mark:()=>mark,quote:()=>answer.noQuote?null:{bid:r(mark-spread*tick),ask:r(mark+spread*tick)},entryCheck,delay,clock:()=>at});
 io.verifyPractice=async()=>{};
 return {engine,sent,io,delay,clock:()=>at,mark:()=>mark,plans:()=>[...stored.values()],failSaves:()=>{saves=false;},answer,view:()=>bracketView(snap(),contractId),setMark:m=>{mark=m;},routes:()=>sent.map(s=>s[0]),seen:()=>{const p=bracketView(snap(),contractId).position;return p&&{side:p.side,size:p.size};},trade,fillOrder,size:()=>position?.size??0,orders:()=>orders,rough:list=>{orders=list(orders);}};
}
module.exports={topstep,accountId,contractId,tick,r};
