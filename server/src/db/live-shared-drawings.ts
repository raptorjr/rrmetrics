import type {Db} from './connection';
import {validDrawings} from './replay-drawing-snapshots';
import {readReplayChartSettings} from './replay-chart-settings';
type Drawing=Record<string,any>;
type Saved={revision:number;drawings:Drawing[]};
const validKey=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=128&&!/[\x00-\x1f\x7f]/.test(s);
export function validSharedLiveDrawings(value:unknown):value is Drawing[]{
 return validDrawings(value)&&JSON.stringify(value).length<=200000&&new Set(value.map(d=>d.id)).size===value.length&&value.every(d=>d.id.length>0&&!d.id.startsWith('rr-level-'));
}
function init(db:Db){
 db.exec(`CREATE TABLE IF NOT EXISTS rr_live_shared_drawings(
  owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL,revision INTEGER NOT NULL,drawings_json TEXT NOT NULL,
  PRIMARY KEY(owner,source_id,contract_id));
 CREATE TABLE IF NOT EXISTS rr_live_legacy_drawings(owner TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,bank_json TEXT NOT NULL);`);
}
function authorized(db:Db,owner:string,source:unknown,contract:unknown){
 return validKey(source)&&validKey(contract)&&!!db.prepare("SELECT 1 FROM broker_connections b JOIN projectx_market_contracts c ON c.broker_connection_id=b.id WHERE b.id=? AND b.owner=? AND b.broker='projectx' AND c.contract_id=?").get(source,owner,contract);
}
function saved(db:Db,owner:string,source:string,contract:string):Saved|null{
 const row=db.prepare('SELECT revision,drawings_json FROM rr_live_shared_drawings WHERE owner=? AND source_id=? AND contract_id=?').get(owner,source,contract) as {revision:number;drawings_json:string}|undefined;
 return row?{revision:row.revision,drawings:JSON.parse(row.drawings_json)}:null;
}
// Seed only once, from the old provider layout, using an exact known delivery
// name (or the explicit disambiguated symbol). Never seed a deleted set again.
export function readSharedLiveDrawings(db:Db,owner:string,source:string,contract:string):Saved|null{
 if(!authorized(db,owner,source,contract))return null;
 init(db);
 return db.transaction(()=>{
  const prior=saved(db,owner,source,contract);if(prior)return prior;
  const row=db.prepare('SELECT name FROM projectx_market_contracts WHERE broker_connection_id=? AND contract_id=?').get(source,contract) as {name:string};
  const names=db.prepare('SELECT contract_id FROM projectx_market_contracts WHERE broker_connection_id=? AND name=?').all(source,row.name);
    // Legacy layouts were not scoped to a connection. Only migrate if exactly
  // one provider connection is owned; otherwise avoid guessing provenance.
  const sources=db.prepare("SELECT id FROM broker_connections WHERE owner=? AND broker='projectx'").all(owner);
  let preserved=db.prepare('SELECT bank_json FROM rr_live_legacy_drawings WHERE owner=?').get(owner) as {bank_json:string}|undefined;
  if(!preserved){const old=readReplayChartSettings(db,owner)?.liveLayouts?.provider?.rrDrawings??{};preserved={bank_json:JSON.stringify(old)};db.prepare('INSERT INTO rr_live_legacy_drawings VALUES (?,?)').run(owner,preserved.bank_json);}
  const bank=JSON.parse(preserved.bank_json);
  const legacy=sources.length===1?(bank[row.name+' ['+contract+']']??(names.length===1?bank[row.name]:undefined)):undefined;
  const ordinary=Array.isArray(legacy)?legacy.filter(d=>d&&typeof d.id==='string'&&!d.id.startsWith('rr-level-')):[];
  // Preserve the old layout untouched, even if it contains unsupported data.
  const drawings=validSharedLiveDrawings(ordinary)?ordinary:[];
  db.prepare('INSERT INTO rr_live_shared_drawings VALUES(?,?,?,?,?)').run(owner,source,contract,0,JSON.stringify(drawings));
  return {revision:0,drawings};
 })();
}
export function writeSharedLiveDrawings(db:Db,owner:string,source:string,contract:string,revision:unknown,drawings:unknown):{conflict:boolean;value:Saved}|null{
 if(!authorized(db,owner,source,contract)||typeof revision!=='number'||!Number.isSafeInteger(revision)||revision<0||!validSharedLiveDrawings(drawings))return null;
 init(db);
 return db.transaction(()=>{
  const current=readSharedLiveDrawings(db,owner,source,contract)!;
  const json=JSON.stringify(drawings);
  if(JSON.stringify(current.drawings)===json)return {conflict:false,value:current};
  if(current.revision!==revision)return {conflict:true,value:current};
  db.prepare('UPDATE rr_live_shared_drawings SET revision=revision+1,drawings_json=? WHERE owner=? AND source_id=? AND contract_id=? AND revision=?').run(json,owner,source,contract,revision);
  // A revision-checked ordinary drawing save is the authoritative edit/
  // removal event for attached touch notifications. Never infer deletion
  // from chart layout, symbol switching or a rejected stale write.
  const table=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rr_level_alerts'").get();
  if(table&&(db.prepare('PRAGMA table_info(rr_level_alerts)').all() as {name:string}[]).some(c=>c.name==='attached_drawing_id')){
   const attached=db.prepare("SELECT id,attached_drawing_id,level FROM rr_level_alerts WHERE owner=? AND provider='projectx' AND source_id=? AND contract_id=? AND attached_drawing_id IS NOT NULL").all(owner,source,contract) as {id:string;attached_drawing_id:string;level:number}[];
   const next=new Map(drawings.map(d=>[d.id,d]));
   for(const a of attached){
    const d=next.get(a.attached_drawing_id);
    if(!d||!['horizontalLine','horizontalRay'].includes(d.type)||d.paneId!=null||d.anchors?.length!==1||!Number.isFinite(d.anchors[0]?.price)){
     db.prepare('DELETE FROM rr_level_alerts WHERE owner=? AND id=?').run(owner,a.id);
    }else if(d.anchors[0].price!==a.level){
     db.prepare("UPDATE rr_level_alerts SET level=?,generation=generation+1,status=CASE WHEN status='armed' THEN 'armed' ELSE 'paused' END WHERE owner=? AND id=?").run(d.anchors[0].price,owner,a.id);
    }
   }
  }
  return {conflict:false,value:{revision:revision+1,drawings}};
 })();
}
