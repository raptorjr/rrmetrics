const {isLinkedId}=require('./chartLevelAlerts');
const ordinaryDrawings=drawings=>drawings.filter(d=>!isLinkedId(d.id));
const snapshot=drawings=>JSON.parse(JSON.stringify(ordinaryDrawings(drawings)));
const fingerprint=value=>JSON.stringify(value);
function mergeSharedDrawings(current,ordinary){
 if(fingerprint(ordinaryDrawings(current))===fingerprint(ordinary))return current;
 const linked=current.filter(d=>isLinkedId(d.id));
 // The scanner remains authoritative for its managed lines.
 const next=[...ordinary,...linked];
 return fingerprint(next)===fingerprint(current)?current:next;
}
function acceptSharedDrawingResponse(value){
 return value&&Number.isSafeInteger(value.revision)&&value.revision>=0&&Array.isArray(value.drawings)&&value.drawings.every(d=>typeof d?.id==='string'&&!isLinkedId(d.id));
}
module.exports={ordinaryDrawings,snapshot,fingerprint,mergeSharedDrawings,acceptSharedDrawingResponse};
