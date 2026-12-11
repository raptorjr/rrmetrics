// Missing or malformed preferences must never authorize a direct submission.
const CONFIRMATION_OPTIONS=Object.freeze([
 ['market','Place market order'],['pending','Place pending order'],
 ['modify','Modify order price or quantity'],['cancel','Cancel pending order'],
 ['scale','Scale in / out'],['breakeven','Move stop to breakeven'],['close','Close position']
].map(Object.freeze));
const defaultConfirmations=()=>Object.fromEntries(CONFIRMATION_OPTIONS.map(([key])=>[key,true]));
function normalizeConfirmations(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==CONFIRMATION_OPTIONS.length||!CONFIRMATION_OPTIONS.every(([key])=>Object.hasOwn(value,key)&&typeof value[key]==='boolean'))return defaultConfirmations();
 return Object.fromEntries(CONFIRMATION_OPTIONS.map(([key])=>[key,value[key]]));
}
function confirmationKind(action){
 switch(action?.kind){
  case 'place':return action.brackets!==undefined?null:action.positionId!==undefined?'scale':action.type==='market'?'market':['limit','stop'].includes(action.type)?'pending':null;
  case 'protectedAdd':case 'protectedReduce':case 'partialClose':return 'scale';
  case 'protectedClose':case 'close':return 'close';
  case 'modify':case 'nativeUnitMove':return 'modify'; // Exact native price-only moves use the same saved preference and dedicated guarded execution.
  case 'cancel':return action.expectedTrailDistance!==undefined?null:'cancel';
  case 'breakeven':return action.kind;
  default:return null;
 }
}
function skipPracticeConfirmation(action,preferences,safetyReview){
 const key=confirmationKind(action);
 return safetyReview===false&&key!==null&&normalizeConfirmations(preferences)[key]===false;
}
module.exports={CONFIRMATION_OPTIONS,defaultConfirmations,normalizeConfirmations,confirmationKind,skipPracticeConfirmation};
