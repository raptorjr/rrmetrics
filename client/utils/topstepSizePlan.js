// How many contracts Topstep allows in a Combine or XFA today. Checked on
// 2026-12-29. A Combine has one fixed limit; an XFA follows the Scaling Plan,
// from its balance at the end of the last trading day. TopstepX is the judge:
// this only sets the ticket and explains a refusal before it happens.
// Keep equal to the Topstep rule set of the simulated accounts in Virtual
// Trading (Scaling Plan in minis by balance).
const {liveAdvisoryMetrics}=require('./liveMirrorAdvisory');
const PLAN=Object.freeze({
 '50k':{label:'50K',combine:5,xfa:[[0,2],[1500,3],[2000,5]]},
 '100k':{label:'100K',combine:10,xfa:[[0,3],[1500,4],[2000,5],[3000,10]]},
 '150k':{label:'150K',combine:15,xfa:[[0,3],[1500,4],[2000,5],[3000,10],[4500,15]]}
});
const SIZES=Object.freeze(Object.keys(PLAN).map(key=>[key,PLAN[key].label]));
const validSize=v=>typeof v==='string'&&Object.hasOwn(PLAN,v);
// A first suggestion for the trader to check, from the account's names.
function suggestSize(...names){for(const n of names){const m=/(?:^|[^0-9])(50|100|150)\s?k/i.exec(n??'');if(m)return m[1]+'k';}return null;}
const xfaMinis=(size,balance)=>PLAN[size].xfa.filter(([from])=>balance>=from).at(-1)?.[1]??PLAN[size].xfa[0][1];
// Balance now without what was made or lost today, in dollars; null when
// today's executions are not completely known.
function dayStart(account,history,at,maxAgeMs){
 const r=liveAdvisoryMetrics(account,history,at,maxAgeMs);
 return r.net===null||!Number.isFinite(account?.balance)?null:{day:r.day,balance:Math.round((account.balance-r.net)*100)/100,seen:history.receivedAt};
}
// The balance and the executions arrive separately, so a trade that has just
// closed can be in one and not yet in the other. A changed value counts once
// two reads in a row agree.
function settleDayStart(state,next){
 if(!next)return state;
 if(!state||state.day!==next.day)return {...next,pending:null};
 if(state.balance===next.balance)return state.pending?{...state,pending:null}:state;
 if(state.pending?.balance===next.balance&&next.seen>state.pending.seen)return {...next,pending:null};
 return state.pending?.balance===next.balance?state:{...state,pending:next};
}
// Today's limit in minis. own: the trader's own limit, or null.
// known: false while an XFA's balance at the last close is not known; the
// lowest step always applies then.
function sizeLimit({type,size,own=null,start}){
 let plan=null,known=true;
 if(validSize(size)){
  if(type==='evaluation')plan=PLAN[size].combine;
  else if(type==='xfa'){known=Number.isFinite(start);plan=xfaMinis(size,known?start:0);}
 }
 if(plan===null)return Number.isFinite(own)?{minis:own,source:'own',known:true}:null;
 return Number.isFinite(own)&&own<plan?{minis:own,source:'own',known:true}:{minis:plan,source:type==='xfa'?'plan':'combine',known};
}
const amount=n=>String(Math.round(n*10)/10);
/** "2 minis / 20 micros", or only micros below one mini. */
const sizeText=minis=>minis<1?amount(minis*10)+(Math.round(minis*10)===1?' micro':' micros'):amount(minis)+(minis===1?' mini / ':' minis / ')+amount(minis*10)+' micros';
// An account in the account list: "Main (XFA $50k)". What the name already
// says is not repeated: "$50k Express (XFA)".
function accountLabel(a){
 const name=a.displayName??a.name,type={xfa:'XFA',evaluation:'Combine'}[a.tradingType];
 if(!type)return name;
 const size=validSize(a.accountSize)?a.accountSize:suggestSize(a.name),parts=[];
 if(!name.toLowerCase().includes(type.toLowerCase()))parts.push(type);
 if(size&&suggestSize(name)!==size)parts.push('$'+size);
 return parts.length?name+' ('+parts.join(' ')+')':name;
}
module.exports={accountLabel,SIZES,PLAN,validSize,suggestSize,xfaMinis,dayStart,settleDayStart,sizeLimit,sizeText};
