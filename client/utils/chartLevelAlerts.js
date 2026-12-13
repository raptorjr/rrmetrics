// Only horizontal price-pane drawings are supported by the native scanner.
// A reserved UUID distinguishes persisted links from ordinary local drawings.
const LINK=/^rr-level-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isLinkedId=id=>typeof id==='string'&&LINK.test(id);
function levelDrawing(d){
 const a=d?.anchors?.[0];
 if(!d||typeof d.id!=='string'||!['horizontalLine','horizontalRay'].includes(d.type)||d.paneId!=null||d.anchors?.length!==1||!Number.isFinite(a?.price)||!Number.isFinite(a?.time)||a.time<0)return null;
 return {id:d.id,type:d.type,level:a.price,time:a.time,name:d.name||''};
}
function linkedRows(data,sourceId,contractId){
 return (data?.alerts||[]).filter(a=>a.source_id===sourceId&&a.contract_id===contractId&&isLinkedId(a.drawing_id));
}
function reconcileLinkedDrawings(drawings,rows){
 const byId=new Map(rows.map(a=>[a.drawing_id,a])),seen=new Set();
 let changed=false;
 const next=[];
 for(const d of drawings){
  if(!isLinkedId(d.id)){next.push(d);continue;}
  const a=byId.get(d.id);
  if(!a){changed=true;continue;}
  seen.add(d.id);
  const current=levelDrawing(d);
  if(current&&current.type===a.drawing_type&&current.level===a.level&&current.time===a.drawing_time){next.push(d);continue;}
  changed=true;next.push({...d,type:a.drawing_type,paneId:undefined,anchors:[{price:a.level,time:a.drawing_time}]});
 }
 for(const a of rows)if(!seen.has(a.drawing_id)){
  changed=true;next.push({id:a.drawing_id,type:a.drawing_type,anchors:[{price:a.level,time:a.drawing_time}],style:{color:'#d5a648',lineWidth:1,lineStyle:'dashed'},visible:true,locked:false,name:a.name});
 }
 return changed?next:drawings;
}
module.exports={isLinkedId,levelDrawing,linkedRows,reconcileLinkedDrawings};
