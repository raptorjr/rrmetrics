// Words for the account check in Trading Diagnostics (docs/LIVE-COMBINE-XFA.md
// step 1). It only describes TopstepX's answer; it never allows trading.
const {ACCOUNT_TYPES}=require('./topstepxTile');
const typeName=type=>ACCOUNT_TYPES.find(([key])=>key===type)?.[1]??'Unknown type';
const yesNo=v=>v===true?'Yes':v===false?'No':'Not reported';
const orders=a=>a.orderRead==='complete'?'Yes · '+a.orders+' waiting':a.orderRead==='refused'?'Refused'+(a.errorCode!=null?' (code '+a.errorCode+')':''):a.orderRead==='skipped'?'Not checked':'No clear answer';
const rows=a=>[['Simulated',yesNo(a.simulated),a.simulated===true],['Can trade',yesNo(a.canTrade),a.canTrade===true],['Visible',yesNo(a.visible),a.visible===true],['Complete order list',orders(a),a.orderRead==='complete']];
function verdict(a){
 if(a.type==='live_funded')return 'Live Funded stays read-only.';
 return rows(a).every(r=>r[2])?'TopstepX reports what RR needs.':'Something RR needs is missing.';
}
module.exports={typeName,rows,verdict};
