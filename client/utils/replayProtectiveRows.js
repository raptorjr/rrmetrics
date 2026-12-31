// The SL and TP of a Virtual position as rows under Working orders, the way
// Live lists them at TopstepX. The levels stay part of the position.
const {bracketForPosition}=require('./replayDynamicBrackets');
const prefix='rr-exit:';
function protectiveRows(position,spec){
 if(!position)return [];
 const split=position.dynamicBracket?bracketForPosition(position,spec):null;
 const levels=kind=>split?split[kind==='stop'?'stops':'targets'].map(l=>({price:Number((l.priceTicks*spec.tickSize).toFixed(spec.decimals)),quantity:l.quantity})):position[kind+'Price']>0?[{price:position[kind+'Price'],quantity:position.quantity}]:[];
 return ['target','stop'].flatMap(kind=>levels(kind).map((l,i)=>({id:prefix+position.id+':'+kind+':'+i,exitRole:kind==='stop'?'SL':'TP',
  direction:position.direction==='long'?'short':'long',type:kind==='stop'?'stop_market':'limit',triggerPrice:l.price,quantity:l.quantity})));
}
function protectiveRowId(id){
 const own=typeof id==='string'?/^rr-exit:(.+):(stop|target):\d+$/.exec(id)??/^rr-dynamic:(.+):(stop|target):\d+:\d+$/.exec(id):null;
 return own?{positionId:own[1],kind:own[2]}:null;
}
module.exports={protectiveRows,protectiveRowId};
