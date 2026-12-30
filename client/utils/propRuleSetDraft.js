// Form drafts for editing prop firm rule sets (docs/VIRTUAL-PROP-ACCOUNTS.md).
// The draft keeps every number as text so the form can hold half-typed
// values; fromDraft turns it back into the server's rule format or says
// which field is wrong. The server validates again.
const text=v=>v==null?'':String(v);
const tiersText=tiers=>(tiers??[]).map(t=>t.from+':'+t.minis).join(', ');
function toDraft(rules,name){
 return {
  name:text(name),firm:rules.firm,product:rules.product,checkedOn:rules.checkedOn,sourceUrl:rules.sourceUrl,
  mllType:rules.mllType,consistencyPercent:text(rules.consistencyPercent),minTradingDays:text(rules.minTradingDays),microsPerMini:text(rules.microsPerMini),
  lastEntryTime:rules.lastEntryTime,closeTime:rules.closeTime,priceModel:rules.priceModel,resetsAllowed:rules.resetsAllowed,
  hasXfa:!!rules.xfa,
  xfa:{payoutMinimum:text(rules.xfa?.payoutMinimum??125),profitSplit:text(rules.xfa?.profitSplit??90),payoutPercent:text(rules.xfa?.payoutPercent??50),
   winningDays:text(rules.xfa?.standard.winningDays??5),minDayProfit:text(rules.xfa?.standard.minDayProfit??150),
   consistencyDays:text(rules.xfa?.consistency.tradingDays??3),bestDayPercent:text(rules.xfa?.consistency.bestDayPercent??40),
   maxActive:text(rules.xfa?rules.xfa.maxActive:5),inactivityDays:text(rules.xfa?rules.xfa.inactivityDays:30),
   back2FundedMax:text(rules.xfa?rules.xfa.back2FundedMax:2),back2FundedDllDiscount:text(rules.xfa?rules.xfa.back2FundedDllDiscount:50)},
  sizes:rules.sizes.map(s=>({key:s.key,label:s.label,startingBalance:text(s.startingBalance),profitTarget:text(s.profitTarget),maxLossLimit:text(s.maxLossLimit),
   maxMinis:text(s.maxMinis),dailyLossLimit:text(s.dailyLossLimit),price:text(s.fees.price),reset:text(s.fees.reset),activation:text(s.fees.activation),
   scaling:tiersText(s.xfa?.scaling),standardCap:text(s.xfa?.payoutCaps.standard),standardWithDll:text(s.xfa?.payoutCaps.standardWithDll),
   consistencyCap:text(s.xfa?.payoutCaps.consistency),consistencyWithDll:text(s.xfa?.payoutCaps.consistencyWithDll),back2FundedFee:text(s.xfa?.back2FundedFee)})),
 };
}
function blankSize(n){
 return {key:'',label:'Size '+n,startingBalance:'',profitTarget:'',maxLossLimit:'',maxMinis:'',dailyLossLimit:'',price:'',reset:'',activation:'',
  scaling:'0:1',standardCap:'',standardWithDll:'',consistencyCap:'',consistencyWithDll:'',back2FundedFee:''};
}
const slug=label=>String(label).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,20);
function fromDraft(d){
 const errors=[];
 const num=(value,label,{optional=false,whole=false,min=0}={})=>{
  const v=String(value??'').trim();
  if(!v){if(!optional)errors.push(label+' is missing.');return null;}
  const n=Number(v);
  if(!Number.isFinite(n)||n<min||(whole&&!Number.isInteger(n))){errors.push(label+(whole?' must be a whole number':' must be a number')+(min>0?' of at least '+min:'')+'.');return null;}
  return n;
 };
 if(!String(d.name).trim())errors.push('Name is missing.');
 const keys=new Set();
 const sizes=d.sizes.map((s,i)=>{
  const at=(s.label||'Size '+(i+1))+': ';
  let key=s.key||slug(s.label)||'size-'+(i+1);
  while(keys.has(key))key=key+'-'+(i+1);
  keys.add(key);
  const size={key,label:String(s.label).trim()||'Size '+(i+1),startingBalance:num(s.startingBalance,at+'Starting balance',{min:.01}),profitTarget:num(s.profitTarget,at+'Profit Target',{min:.01}),
   maxLossLimit:num(s.maxLossLimit,at+'Maximum Loss Limit',{min:.01}),maxMinis:num(s.maxMinis,at+'Max contracts',{whole:true,min:1}),
   dailyLossLimit:num(s.dailyLossLimit,at+'Daily Loss Limit',{optional:true,min:.01}),
   fees:{price:num(s.price,at+'Price',{optional:true}),reset:num(s.reset,at+'Reset fee',{optional:true}),activation:num(s.activation,at+'Activation fee',{optional:true})}};
  if(size.maxLossLimit!=null&&size.startingBalance!=null&&size.maxLossLimit>=size.startingBalance)errors.push(at+'Maximum Loss Limit must be below the starting balance.');
  if(d.hasXfa){
   const tiers=String(s.scaling).split(',').map(x=>x.trim()).filter(Boolean).map(x=>{const [from,minis]=x.split(':').map(Number);return {from,minis};});
   if(!tiers.length||tiers.some(t=>!Number.isFinite(t.from)||t.from<0||!Number.isInteger(t.minis)||t.minis<1)||tiers[0].from!==0||tiers.some((t,j)=>j&&t.from<=tiers[j-1].from))
    errors.push(at+'Scaling Plan must read like "0:2, 1500:3, 2000:5" (balance from : contracts), starting at 0 and rising.');
   else if(size.maxMinis!=null&&tiers.some(t=>t.minis>size.maxMinis))errors.push(at+'Scaling Plan cannot exceed the max contracts.');
   size.xfa={scaling:tiers,payoutCaps:{standard:num(s.standardCap,at+'Standard payout cap',{min:.01}),standardWithDll:num(s.standardWithDll,at+'Standard cap with Daily Loss Limit',{min:.01}),
    consistency:num(s.consistencyCap,at+'Consistency payout cap',{min:.01}),consistencyWithDll:num(s.consistencyWithDll,at+'Consistency cap with Daily Loss Limit',{min:.01})},
    back2FundedFee:num(s.back2FundedFee,at+'Back2Funded price',{optional:true})};
  }
  return size;
 });
 if(!sizes.length)errors.push('Add at least one account size.');
 const clock=/^([01]\d|2[0-3]):[0-5]\d$/;
 if(!clock.test(d.lastEntryTime)||!clock.test(d.closeTime))errors.push('Times must be HH:MM in Central time.');
 else if(d.lastEntryTime>d.closeTime)errors.push('The last entry time must be before the close time.');
 const x=d.xfa;
 const rules={format:1,firm:String(d.firm).trim()||'Own rules',product:String(d.product).trim()||'Trading Combine',checkedOn:d.checkedOn??null,sourceUrl:d.sourceUrl??null,
  mllType:d.mllType,consistencyPercent:num(d.consistencyPercent,'Consistency Target',{optional:true,whole:true,min:1}),
  minTradingDays:num(d.minTradingDays,'Minimum trading days',{whole:true}),microsPerMini:num(d.microsPerMini,'Micros per mini',{whole:true,min:1}),
  timeZone:'America/Chicago',lastEntryTime:d.lastEntryTime,closeTime:d.closeTime,priceModel:d.priceModel,resetsAllowed:!!d.resetsAllowed,sizes,
  ...(d.hasXfa?{xfa:{payoutMinimum:num(x.payoutMinimum,'Minimum payout',{min:.01}),profitSplit:num(x.profitSplit,'Profit split',{whole:true,min:1}),payoutPercent:num(x.payoutPercent,'Payout share of balance',{whole:true,min:1}),
   standard:{winningDays:num(x.winningDays,'Standard winning days',{whole:true,min:1}),minDayProfit:num(x.minDayProfit,'Standard winning day profit')},
   consistency:{tradingDays:num(x.consistencyDays,'Consistency trading days',{whole:true,min:1}),bestDayPercent:num(x.bestDayPercent,'Consistency best day',{whole:true,min:1})},
   maxActive:num(x.maxActive,'Most XFAs at once',{optional:true,whole:true,min:1}),inactivityDays:num(x.inactivityDays,'Days without a trade',{optional:true,whole:true,min:1}),
   back2FundedMax:num(x.back2FundedMax,'Back2Funded per XFA',{optional:true,whole:true,min:1}),back2FundedDllDiscount:num(x.back2FundedDllDiscount,'Back2Funded discount',{optional:true})}}:{})};
 if(rules.consistencyPercent!=null&&rules.consistencyPercent>100)errors.push('Consistency Target must be at most 100%.');
 return errors.length?{errors}:{name:String(d.name).trim(),rules};
}
module.exports={toDraft,fromDraft,blankSize};
