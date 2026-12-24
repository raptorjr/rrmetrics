// Texts and choices of the Position & Order Monitor settings.
const CLOSE_MINUTES=[5,10,15,30,60];
function watchLabel(s,devices){
 if(!devices)return 'Enable notifications on this device first.';
 if(!s.enabled)return 'Off';
 if(s.lastSeenAgoMs===null)return 'On · waiting for the first look at your accounts…';
 const seconds=Math.round(s.lastSeenAgoMs/1000);
 return 'On · '+s.watching+(s.watching===1?' account':' accounts')+' · last checked '+(seconds<90?seconds+' seconds':Math.round(seconds/60)+' minutes')+' ago'+(seconds>200?' · cannot reach the account now':'');
}
// null means every account RR follows in Live, also new ones. Returns
// undefined when the last account would be removed.
function toggleAccount(s,id){
 const all=s.available.map(a=>a.id),chosen=new Set(s.accounts??all);
 if(chosen.has(id))chosen.delete(id);else chosen.add(id);
 if(!chosen.size)return undefined;
 return all.every(a=>chosen.has(a))?null:[...chosen].sort((a,b)=>a-b);
}
module.exports={CLOSE_MINUTES,watchLabel,toggleAccount};

// The user's own levels: any number, for any account.
const LEVEL_KINDS=[['day-loss',"Today's loss reaches"],['day-profit',"Today's profit reaches"],['balance-below','Balance falls to'],['balance-above','Balance rises to']];
const usd=n=>(n<0?'-':'')+'$'+Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:Number.isInteger(n)?0:2,maximumFractionDigits:2});
const levelText=l=>(LEVEL_KINDS.find(([k])=>k===l.kind)?.[1]??l.kind)+' '+usd(l.amount);
// -1800 and 1800 both mean a loss of 1800. A balance keeps its sign.
function parseLevel(accountId,kind,text){
 const raw=String(text).trim().replace(/[$\s]/g,''),n=/^[-\u2212]?\d+(?:[.,]\d{1,2})?$/.test(raw)?Number(raw.replace('\u2212','-').replace(',','.')):NaN;
 const amount=kind==='day-loss'?Math.abs(n):n;
 return Number.isFinite(amount)&&Math.abs(amount)<=1e9&&!(kind.startsWith('day-')&&amount<=0)?{accountId,kind,amount}:null;
}
const addLevel=(levels,l)=>levels.some(x=>x.accountId===l.accountId&&x.kind===l.kind&&x.amount===l.amount)?levels:[...levels,l];
function valueText(v){
 if(!v)return 'Waiting for this account…';
 const today=v.pnl===null?'Today unknown':'Today '+usd(Math.round(v.pnl*100)/100),balance=v.balance===null?'balance unknown':'balance '+usd(Math.round(v.balance*100)/100);
 return today+' · '+balance+((v.pnl===null||v.balance===null)&&v.reason?' · '+v.reason:'');
}
Object.assign(module.exports,{LEVEL_KINDS,levelText,parseLevel,addLevel,valueText});
