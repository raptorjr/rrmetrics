// Journey summary for the prop journey dialog.
function journeySummary(j){
 const combines=j.accounts.filter(a=>a.stage==='combine'),xfas=j.accounts.filter(a=>a.stage==='xfa');
 const avg=list=>list.length?Math.round(10*list.reduce((n,a)=>n+(a.tradingDays??0),0)/list.length)/10:null;
 const passed=combines.filter(a=>a.status==='passed'),failed=combines.filter(a=>a.status==='failed'),ended=passed.length+failed.length;
 const fees={subscription:0,reset:0,activation:0,reactivation:0},deposits=j.ledger.filter(l=>l.kind==='deposit').reduce((n,l)=>n+l.amount,0);
 for(const l of j.ledger)if(Object.hasOwn(fees,l.kind))fees[l.kind]-=l.amount;
 return {combines:combines.length,passed:passed.length,failed:failed.length,passRate:ended?Math.round(100*passed.length/ended):null,
  daysToPass:avg(passed),daysToFail:avg(failed),xfas:xfas.length,xfaClosed:xfas.filter(a=>a.status==='failed'||a.status==='closed').length,xfaDays:avg(xfas),back2Funded:xfas.filter(a=>a.reactivation>0).length,
  payouts:xfas.reduce((n,a)=>n+(a.payouts??0),0),paidOut:xfas.reduce((n,a)=>n+(a.paidOut??0),0),fees,deposits};
}
module.exports={journeySummary};
