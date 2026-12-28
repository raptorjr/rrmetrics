import {Hono} from 'hono';
import {randomUUID} from 'node:crypto';
import {readSharedLiveDrawings,writeSharedLiveDrawings} from '../db/live-shared-drawings';
import {getCookie} from 'hono/cookie';
import type {Env,AuthContext} from '../bindings';
import {configuredDeviceSite,DEVICE_COOKIE,readDeviceSession} from '../middleware/device-auth';
import {matchesDeviceOrigin} from '../services/device-passkeys';
import {readLiveAccessDigest} from '../services/live-access';
import {levelAlertRuntime} from '../services/level-alert-runtime';
import {validAlertTimeframe,alertKinds,type AlertKind} from '../services/level-alert-store';
import {closeFrame} from '../services/level-alert-candles';
import type {DeviceSite} from '../services/device-auth-store';
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\x00-\x1f\x7f]/.test(v);
export function createLevelAlertRoutes(siteFor:()=>DeviceSite|null=configuredDeviceSite,liveEnabled=()=>!!readLiveAccessDigest(),runtimeFor=levelAlertRuntime){
 const app=new Hono<{Bindings:Env;Variables:AuthContext}>();
 app.post('/api/level-alerts/:action',async c=>{
  const site=siteFor(),db=c.get('db'),owner=c.get('user').id,token=getCookie(c,DEVICE_COOKIE);
  if(!site||!matchesDeviceOrigin(site,c.req.header('Origin'),c.req.header('Host'),c.req.header('Sec-Fetch-Site')))return c.json({error:'Use the configured trusted HTTPS address.'},403);
  const current=()=>readDeviceSession(db,owner,token,c.req.header('Host'),site);
  const session=current();if(!session)return c.json({error:'Passkey login required.'},403);
  if(!c.req.header('Content-Type')?.toLowerCase().startsWith('application/json'))return c.json({error:'JSON required.'},400);
  const raw=await c.req.text();if(raw.length>12000)return c.json({error:'Request too large.'},400);
  let body;try{body=JSON.parse(raw);}catch{return c.json({error:'Invalid request.'},400);}
  if(!body||typeof body!=='object'||Array.isArray(body))return c.json({error:'Invalid request.'},400);
  if(current()?.credentialId!==session.credentialId)return c.json({error:'Session ended.'},403);
  try{
   const runtime=runtimeFor(db,c.env.ENCRYPTION_KEY),action=c.req.param('action');
   const status=()=>c.json(runtime.status(owner,site.origin));
   const watch=(sourceId:string)=>runtime.watch(owner,sourceId,session.credentialId,site.origin);
   if(action==='status')return status();
   if(action==='events'){
    if(!text(body.id,128)||!runtime.alerts.list(owner).some(a=>a.id===body.id))return c.json({error:'Alert not found.'},404);
    return c.json({events:runtime.alerts.events(owner,body.id).map(e=>({...e,deliveries:runtime.delivery.list(owner,e.id)}))});
   }
   if(action==='disable'){
    if(!text(body.sourceId,128))return c.json({error:'Invalid source.'},400);
    runtime.grants.disable(owner,'projectx',body.sourceId);return status();
   }
   if(action==='remove'||action==='pause'){
    if(!text(body.id,128))return c.json({error:'Alert not found.'},404);
    const a=runtime.alerts.list(owner).find(a=>a.id===body.id);
    if(!a)return c.json({error:'Alert not found.'},404);
    if(action==='remove'&&a.drawing_id){
     // Legacy managed drawings were not independent. Materialize an
     // ordinary copy before unlinking, retaining the actual chart style
     // when available, otherwise the existing reconstruction appearance.
     const preserved=db.transaction(()=>{
      const current=readSharedLiveDrawings(db,owner,a.source_id,a.contract_id);
      if(!current)return false;
      const original=body.drawing;
      const styleMatches=original?.id===a.drawing_id&&original.type===a.drawing_type&&original.paneId==null&&original.anchors?.length===1&&original.anchors[0]?.price===a.level&&original.anchors[0]?.time===a.drawing_time;
      const drawing={...(styleMatches?original:{type:a.drawing_type,anchors:[{price:a.level,time:a.drawing_time}],style:{color:'#d5a648',lineWidth:1,lineStyle:'dashed'},visible:true,locked:false,name:a.name}),id:'detached-'+randomUUID()};
      const saved=writeSharedLiveDrawings(db,owner,a.source_id,a.contract_id,current.revision,[...current.drawings,drawing]);
      if(!saved||saved.conflict)return false;
      if(!runtime.alerts.remove(owner,a.id))throw Error('Alert disappeared');
      return true;
     })();
     if(!preserved)return c.json({error:'Could not preserve the linked drawing. Notification was not removed.'},409);
    }else if(!(action==='remove'?runtime.alerts.remove(owner,body.id):runtime.alerts.setArmed(owner,body.id,false)))return c.json({error:'Alert not found.'},404);
    return status();
   }
   if(action==='drawing-change'){
    const {sourceId,contractId,drawingId,removed,level,time}=body;
    if(!text(sourceId,128)||!text(contractId,128)||!text(drawingId,128)||typeof removed!=='boolean'||(!removed&&(!liveEnabled()||!runtime.validContract(owner,sourceId,contractId)||typeof level!=='number'||!Number.isFinite(level)||typeof time!=='number'||!Number.isFinite(time))))return c.json({error:'Invalid drawing change.'},400);
    if(!runtime.alerts.changeDrawing(owner,{provider:'projectx',sourceId,contractId},drawingId,removed?null:{level,time}))return c.json({error:'Linked drawing not found.'},409);
    return status();
   }
   if(!liveEnabled())return c.json({error:'Live access is disabled.'},403);
   if(action==='enable'){
    if(body.confirm!==true||!text(body.sourceId,128)||!runtime.sourceEnabled(owner,'projectx',body.sourceId))return c.json({error:'Select and explicitly enable a valid market source.'},400);
    if(!runtime.push.list(owner,site.origin).devices.some(d=>d.enabled))return c.json({error:'Enable notifications on at least one device first.'},409);
    if(!runtime.grants.enable(owner,'projectx',body.sourceId,session.credentialId,site.origin))return c.json({error:'Monitoring authorization unavailable.'},409);
    return status();
   }
   if(action==='arm'){
    const alert=runtime.alerts.list(owner).find(a=>a.id===body.id);
    if(!alert)return c.json({error:'Alert not found.'},404);
    if(!runtime.validContract(owner,alert.source_id,alert.contract_id))return c.json({error:'The exact market delivery is unavailable.'},409);
    const ids=new Set(runtime.alerts.list(owner).filter(a=>a.source_id===alert.source_id&&a.status==='armed').map(a=>a.contract_id));ids.add(alert.contract_id);
    if(ids.size>12)return c.json({error:'Market subscription limit reached.'},409);
    runtime.alerts.setArmed(owner,alert.id,true);watch(alert.source_id);return status();
   }
   if(action==='update-row'){
    if(!text(body.id,128))return c.json({error:'Notification not found.'},404);
    const a=runtime.alerts.list(owner).find(a=>a.id===body.id);
    if(!a)return c.json({error:'Notification not found.'},404);
    if(!runtime.validContract(owner,a.source_id,a.contract_id))return c.json({error:'The exact market delivery is unavailable.'},409);
    // Accept exactly one field. The saved market, condition and armed
    // state cannot be modified through a row edit.
    const keys=Object.keys(body);
    const patch=keys.length===2&&validAlertTimeframe(body.timeframe)?{timeframe:body.timeframe}:keys.length===2&&typeof body.level==='number'&&Number.isFinite(body.level)?{level:body.level}:keys.length===2&&alertKinds.includes(body.kind)?{kind:body.kind as AlertKind}:null;
    if(!patch||!runtime.alerts.updateRow(owner,a.id,patch))return c.json({error:'This notification field cannot be changed.'},400);
    return status();
   }
   // New touch-only notifications attach to the ordinary shared drawing;
   // the drawing stays exactly as saved and is never rekeyed or converted.
   if(action==='create-touch'||action==='edit-touch'){
    const {sourceId,contractId,name,level,timeframe,attachment}=body,kind:AlertKind=body.kind===undefined?'touch':body.kind;
    // Close above/below needs a candle with fixed boundaries.
    if(!alertKinds.includes(kind)||kind!=='touch'&&(action!=='create-touch'||attachment!==undefined))return c.json({error:'Unknown alert type.'},400);
    if(kind!=='touch'&&!closeFrame(timeframe))return c.json({error:'Close alerts need a timeframe from 1 minute to 1 day.'},400);
    if(!text(sourceId,128)||!text(contractId,128)||!text(name,80)||typeof level!=='number'||!Number.isFinite(level)||!validAlertTimeframe(timeframe)||!runtime.validContract(owner,sourceId,contractId))return c.json({error:'Select a known market, timeframe and valid level.'},400);
    const prior=action==='edit-touch'?runtime.alerts.list(owner).find(a=>a.id===body.id):null;
    if(action==='edit-touch'&&(!prior||prior.condition!=='touch'||attachment!==undefined))return c.json({error:'Notification not found.'},404);
    const distinct=new Set(runtime.alerts.list(owner).filter(a=>a.id!==prior?.id&&a.source_id===sourceId&&a.status==='armed').map(a=>a.contract_id));distinct.add(contractId);
    if(distinct.size>12)return c.json({error:'Market subscription limit reached.'},409);
    const definition=kind==='touch'?{name,market:{provider:'projectx',sourceId,contractId},direction:'above' as const,condition:'touch' as const,timeframe,level}:{name,market:{provider:'projectx',sourceId,contractId},direction:kind==='close-above'?'above' as const:'below' as const,condition:'cross' as const,onClose:true,timeframe,level};
    if(attachment!==undefined){
     if(action!=='create-touch'||!attachment||!text(attachment.id,128)||attachment.id.startsWith('rr-level-')||!Number.isSafeInteger(attachment.revision)||attachment.revision<0)return c.json({error:'Invalid saved drawing attachment.'},400);
     const result=db.transaction(()=>{
      const current=readSharedLiveDrawings(db,owner,sourceId,contractId);
      const d=current?.drawings.find(x=>x.id===attachment.id);
      if(!current||!d||!['horizontalLine','horizontalRay'].includes(d.type)||d.paneId!=null||d.anchors?.length!==1||d.anchors[0]?.price!==level||!Number.isFinite(d.anchors[0]?.time))return null;
      const existing=runtime.alerts.list(owner).find(a=>a.source_id===sourceId&&a.contract_id===contractId&&a.attached_drawing_id===attachment.id);
      if(existing)return existing.id;
      if(current.revision!==attachment.revision)return null;
      return runtime.alerts.create(owner,{...definition,attachedDrawingId:attachment.id});
     })();
     if(!result)return c.json({error:'Shared drawing changed. Wait for synchronization and retry.'},409);
     watch(sourceId);return status();
    }
    const ok=action==='create-touch'?runtime.alerts.create(owner,definition):runtime.alerts.edit(owner,body.id,definition);
    if(!ok)return c.json({error:'Notification unavailable or limit reached.'},409);
    if(action==='create-touch')watch(sourceId);
    return status();
   }
   if(action==='create'||action==='edit'){
    const {sourceId,contractId,name,direction,level}=body;
    if(!text(sourceId,128)||!text(contractId,128)||!text(name,80)||!['above','below'].includes(direction)||typeof level!=='number'||!Number.isFinite(level)||!runtime.validContract(owner,sourceId,contractId))return c.json({error:'Select a known active contract and valid level.'},400);
    if(body.drawing!==undefined&&(action!=='create'||!body.drawing||typeof body.drawing!=='object'||Array.isArray(body.drawing)))return c.json({error:'Invalid drawing link.'},400);
    const d={name,market:{provider:'projectx',sourceId,contractId},direction,level,...(body.drawing===undefined?{}:{drawing:body.drawing})};
    // Limit the independent scanner contract set to the provider capacity.
    const distinct=new Set(runtime.alerts.list(owner).filter(a=>(action!=='edit'||a.id!==body.id)&&a.source_id===sourceId&&a.status==='armed').map(a=>a.contract_id));distinct.add(contractId);
    if(distinct.size>12)return c.json({error:'Market subscription limit reached.'},409);
    if(body.drawing!==undefined){
     const shared=body.shared;
     if(!shared||!text(shared.originalDrawingId,200)||!Number.isSafeInteger(shared.revision)||shared.revision<0)return c.json({error:'A saved shared drawing is required.'},400);
     const result=db.transaction(()=>{
      const current=readSharedLiveDrawings(db,owner,sourceId,contractId);
      if(!current)return null;
      const existing=runtime.alerts.list(owner).find(a=>a.drawing_id===body.drawing.id);
      // Retry of a successful but unacknowledged conversion: never delete
      // an ordinary drawing again, even if its ID has been reused.
      if(existing)return runtime.alerts.create(owner,d)?current:null;
      if(current.revision!==shared.revision)return null;
      const original=current.drawings.find(x=>x.id===shared.originalDrawingId);
      if(!original||original.type!==body.drawing.type||original.paneId!=null||original.anchors?.length!==1||original.anchors[0]?.price!==level||original.anchors[0]?.time!==body.drawing.time)return null;
      if(!runtime.alerts.create(owner,d))return null;
      const saved=writeSharedLiveDrawings(db,owner,sourceId,contractId,current.revision,current.drawings.filter(x=>x.id!==original.id));
      if(!saved||saved.conflict)throw Error('Drawing conversion conflict');
      return saved.value;
     })();
     if(!result)return c.json({error:'Shared drawing changed or alert unavailable. Refresh and select the line again.'},409);
     watch(sourceId);return c.json({...runtime.status(owner,site.origin),sharedDrawings:result});
    }
    const ok=action==='create'?runtime.alerts.create(owner,d):text(body.id,128)&&runtime.alerts.edit(owner,body.id,d);
    if(!ok)return c.json({error:'Alert unavailable or alert limit reached.'},409);
    if(action==='create')watch(sourceId);
    return status();
   }
   return c.json({error:'Unknown alert action.'},404);
  }catch{return c.json({error:'Alerts are unavailable right now.'},500);}
 });
 return app;
}
export default createLevelAlertRoutes();
