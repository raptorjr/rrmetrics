// The folded SL/TP row in order entry (PracticeExitRow).
const {ticksFromField}=require('./practiceBracketTrading');
const dollars=v=>'$'+(Math.round(v*100)/100).toLocaleString('en-US',{maximumFractionDigits:2});
// "SL 50 · TP 120 ticks" and, when the market's tick value is known,
// "$50 / $120 for 1 contract" for the selected quantity.
function exitSummary(stop,target,tickValue,quantity){
 const s=ticksFromField(stop),t=ticksFromField(target);
 if(s===undefined||t===undefined)return {ticks:'Check SL and TP',money:null};
 if(s===null&&t===null)return {ticks:'No SL or TP',money:null};
 // Both set: "SL 50 · TP 120 ticks"; one left out: "SL 40 ticks · No TP".
 const ticks=s!==null&&t!==null?'SL '+s+' · TP '+t+' ticks':s===null?'No SL · TP '+t+' ticks':'SL '+s+' ticks · No TP';
 const n=Number.isSafeInteger(quantity)&&quantity>0?quantity:1;
 if(!(Number.isFinite(tickValue)&&tickValue>0))return {ticks,money:null};
 const parts=[s===null?null:dollars(s*tickValue*n),t===null?null:dollars(t*tickValue*n)].filter(Boolean);
 return {ticks,money:parts.join(' / ')+' for '+n+(n===1?' contract':' contracts')};
}
module.exports={exitSummary};
