// How an inactivity alert reads in Alerts. Days left are shown only from a
// few days before the first warning (the server's 'soon' state on).
const SHOWN=['soon','warn','last'];
function inactivityStatusText(a){
 if(!a)return '';
 if(SHOWN.includes(a.state))return a.daysLeft===1?'Last day':a.daysLeft+' days left';
 if(a.state==='passed')return 'Limit passed';
 if(a.state==='closed')return 'Closed by provider';
 if(a.state==='unknown')return 'No trades yet';
 return '';
}
const inactivityUrgent=a=>a?.state==='warn'||a?.state==='last';
const watchedAccounts=accounts=>(accounts||[]).filter(a=>a.enabled);
const unwatchedAccounts=accounts=>(accounts||[]).filter(a=>!a.enabled);
// Accounts that can be added, grouped by provider. TradeZella history is a
// one-time move into RR and never gets new trades, so it is not offered.
function inactivityChoices(accounts,label){
 const groups=new Map();
 for(const a of unwatchedAccounts(accounts)){
  if(a.key.startsWith('tradezella::'))continue;
  const name=label(a.provider);
  if(!groups.has(name))groups.set(name,[]);
  groups.get(name).push(a);
 }
 return [...groups].map(([provider,list])=>({provider,accounts:list.sort((x,y)=>x.name.localeCompare(y.name))})).sort((x,y)=>x.provider.localeCompare(y.provider));
}
const inactivityRule=a=>'Trade at least every '+a.limitDays+' days · warn '+a.warnDays+' days before';
// Visible at the top of Alerts while a warning is due, like other warnings.
const inactivityWarnings=accounts=>watchedAccounts(accounts).filter(inactivityUrgent)
 .map(a=>({key:'inactivity:'+a.key,text:a.state==='last'?a.name+': trade today to keep this account.':a.name+': '+a.daysLeft+' days left to trade.'}));
// null: not valid. Whole days, the warning before the limit.
function parseInactivity(limit,warn){
 const l=Number(limit),w=Number(warn);
 if(!Number.isInteger(l)||!Number.isInteger(w)||l<1||l>365||w<1||w>60||w>=l)return null;
 return {limitDays:l,warnDays:w};
}
module.exports={inactivityChoices,inactivityStatusText,inactivityUrgent,watchedAccounts,unwatchedAccounts,inactivityRule,inactivityWarnings,parseInactivity};
