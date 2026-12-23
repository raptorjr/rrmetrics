import {randomUUID} from 'node:crypto';
import type {Db} from '../db/connection';
const {validateDefinition}=require('../../../client/utils/genericCsvFormats.js');
const {isReportFormat}=require('../../../client/utils/csvProviders.js');
const {adapters}=require('../../../client/utils/topstepCsvAdapter.js') as {adapters:{detect:(headers:string[])=>boolean}[]};
type Row={format_id:string;version:number;name:string;definition_json:string;archived:number};
const MAX_FORMATS=100;
function latest(db:Db,user:string){
 return db.prepare(`SELECT format_id,version,name,definition_json,archived FROM csv_generic_formats f
   WHERE user_id=? AND NOT EXISTS(SELECT 1 FROM csv_generic_formats n WHERE n.user_id=f.user_id
     AND n.format_id=f.format_id AND n.version>f.version) ORDER BY name COLLATE NOCASE,format_id`).all(user) as Row[];
}
function view(row:Row){
 return {id:row.format_id,version:row.version,name:row.name,definition:JSON.parse(row.definition_json),archived:row.archived===1};
}
export const allFormats=(db:Db,user:string)=>latest(db,user).map(view);
// Named providers manage their own report format; it is not a user mapping.
export function listGenericFormats(db:Db,user:string){
 return {profile:user,formats:allFormats(db,user).filter(f=>!isReportFormat(f.definition))};
}
function cleanName(value:unknown){
 if(typeof value!=='string'||!value.trim()||value.trim().length>100||/[\x00-\x1f\x7f]/.test(value))throw Error('Enter a format name (up to 100 characters).');
 return value.trim();
}
export function changeGenericFormat(db:Db,user:string,body:any){
 if(!body||body.profile!==user||!['create','revise','rename','archive','restore'].includes(body.action))throw Error('Invalid CSV format request.');
 return db.transaction(()=>{
  const rows=latest(db,user);
  const old=body.action==='create'?undefined:rows.find(row=>row.format_id===body.id);
  if(body.action!=='create'&&(!old||old.version!==body.version))throw Error('This format has changed. Refresh the saved formats and try again.');
  if(old&&old.archived===1&&body.action!=='restore')throw Error('Restore this format before changing it.');
  if(old&&body.action==='restore'&&old.archived===0)throw Error('This format is already active.');
  const name=['create','revise','rename'].includes(body.action)?cleanName(body.name):old!.name;
  let definition=old?.definition_json;
  if(['create','revise'].includes(body.action)){
   const validated=validateDefinition(body.definition);
   if(adapters.some(a=>a.detect(validated.headers)))throw Error('Use the dedicated TopstepX importer for this format.');
   definition=JSON.stringify(validated);
  }
  const conflicting=rows.find(row=>row.format_id!==old?.format_id&&row.name.toLowerCase()===name.toLowerCase());
  if(conflicting){
   if(body.action==='create'&&conflicting.archived===0&&conflicting.name===name&&conflicting.definition_json===definition)return view(conflicting);
   throw Error('A saved format already has that name. Choose a different name or update the existing format.');
  }
  const archived=body.action==='archive'?1:0;
  if(old&&old.name===name&&old.definition_json===definition&&old.archived===archived)return view(old);
  if(!old&&rows.length>=MAX_FORMATS)throw Error('This profile has reached the saved CSV format limit (100).');
  if(old&&old.version>=100)throw Error('This format has reached its version limit. Save a new format instead.');
  const row={format_id:old?.format_id??randomUUID(),version:(old?.version??0)+1,name,definition_json:definition!,archived};
  db.prepare('INSERT INTO csv_generic_formats(user_id,format_id,version,name,definition_json,archived) VALUES(?,?,?,?,?,?)')
   .run(user,row.format_id,row.version,row.name,row.definition_json,row.archived);
  return view(row);
 }).immediate();
}
