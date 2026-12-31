// V3 Virtual Trading: the SL and TP a limit or stop entry gets when it fills,
// as Live's waiting entries have them (practiceWaitingEntries.js). Kept on the
// order itself as exits:{stop,target}; a level is null, {ticks} from the fill,
// or the exact {price} it was dragged to.
const {validLevel,plannedPrice,beyondEntry}=require('./practiceWaitingEntries');
const kinds=['stop','target'];
const validExits=v=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===2&&kinds.every(k=>Object.hasOwn(v,k)&&validLevel(v[k]));
const cleanExits=v=>validExits(v)&&(v.stop!==null||v.target!==null)?{stop:v.stop,target:v.target}:null;
const levelAt=(order,kind,entry,spec)=>order.exits?plannedPrice({side:order.direction,...order.exits},kind,entry,spec.tickSize):null;
// Where the levels lie for a fill at `price`. A gap can fill the order beyond
// an exact level; that level then keeps its distance to the order instead of
// being hit at a price the market never offered.
function exitsAtFill(order,price,spec){
 const at=kind=>{
  const wanted=levelAt(order,kind,price,spec);
  if(wanted===null||beyondEntry(order.direction,kind,wanted,price))return wanted;
  const ticks=Math.max(1,Math.round(Math.abs(wanted-(order.triggerPrice??wanted))/spec.tickSize));
  return plannedPrice({side:order.direction,[kind]:{ticks}},kind,price,spec.tickSize);
 };
 const real=v=>v>0?v:null;
 return {stopPrice:real(at('stop')),targetPrice:real(at('target'))};
}
module.exports={validExits,cleanExits,exitsAtFill};
