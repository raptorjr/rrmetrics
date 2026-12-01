import type { Db } from './connection';
import { randomUUID } from 'node:crypto';

export const SECTIONS=['context','entry','management','exit'] as const;
export type Condition={id:string;section:typeof SECTIONS[number];kind:'required'|'optional'|'prohibited';label:string;notes:string};
export type StrategyDefinition={name:string;description:string;notes:string;changeNote:string;conditions:Condition[];minimumOptionalPercent:number;enforcement:'off'|'warn'|'lock'};
type Version={version:number;sourceVersion:number|null;definition:StrategyDefinition;publishedAt:string};
type Row={id:string;user_id:string;revision:number;archived:number;draft_json:string|null;draft_source_version:number|null;created_at:string;updated_at:string};
type VersionRow={version:number;source_version:number|null;definition_json:string;published_at:string};
type Failure={error:string;status:400|404|409};
const bad=(error:string,status:Failure['status']=400):Failure=>({error,status});
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const string=(x:unknown,max:number):x is string=>typeof x==='string'&&x.length<=max;
export function validateStrategyDefinition(raw:unknown):StrategyDefinition|null{
 if(!object(raw)||!string(raw.name,120)||!raw.name.trim()||!string(raw.description,4000)||!string(raw.notes,12000)||!string(raw.changeNote,2000)||!Array.isArray(raw.conditions)||raw.conditions.length>100||typeof raw.minimumOptionalPercent!=='number'||!Number.isInteger(raw.minimumOptionalPercent)||raw.minimumOptionalPercent<0||raw.minimumOptionalPercent>100||(typeof raw.enforcement!=='string'||!['off','warn','lock'].includes(raw.enforcement)))return null;
 const ids=new Set<string>(),conditions:Condition[]=[];
 for(const c of raw.conditions){
  if(!object(c)||!string(c.id,80)||!/^[a-zA-Z0-9_-]+$/.test(c.id)||ids.has(c.id)||!SECTIONS.includes(c.section as Condition['section'])||(typeof c.kind!=='string'||!['required','optional','prohibited'].includes(c.kind))||!string(c.label,500)||!c.label.trim()||!string(c.notes,2000))return null;
  ids.add(c.id);conditions.push({id:c.id,section:c.section as Condition['section'],kind:c.kind as Condition['kind'],label:c.label.trim(),notes:c.notes.trim()});
 }
 const optional=conditions.some(c=>['context','entry'].includes(c.section)&&c.kind==='optional');
 if(!optional&&raw.minimumOptionalPercent!==0)return null;
 return {name:raw.name.trim(),description:raw.description.trim(),notes:raw.notes.trim(),changeNote:raw.changeNote.trim(),conditions,minimumOptionalPercent:raw.minimumOptionalPercent,enforcement:raw.enforcement as StrategyDefinition['enforcement']};
}
function rowFor(db:Db,owner:string,id:string){
 return db.prepare('SELECT * FROM trading_strategies WHERE id=? AND user_id=?').get(id,owner) as Row|undefined;
}
function versions(db:Db,id:string):Version[]{
 return (db.prepare('SELECT version,source_version,definition_json,published_at FROM trading_strategy_versions WHERE strategy_id=? ORDER BY version DESC').all(id) as VersionRow[]).map(r=>({version:r.version,sourceVersion:r.source_version,definition:JSON.parse(r.definition_json),publishedAt:r.published_at}));
}
function preferred(db:Db,id:string,all:Version[]):number|null{
 const row=db.prepare('SELECT preferred_version FROM trading_strategy_preferences WHERE strategy_id=?').get(id) as {preferred_version:number}|undefined;
 // Existing strategies use their first publication until explicitly designated.
 return row?.preferred_version??all.at(-1)?.version??null;
}
function detail(db:Db,row:Row){
 return {id:row.id,revision:row.revision,archived:!!row.archived,draft:row.draft_json?JSON.parse(row.draft_json) as StrategyDefinition:null,draftSourceVersion:row.draft_source_version,versions:versions(db,row.id),preferredVersion:preferred(db,row.id,versions(db,row.id)),createdAt:row.created_at,updatedAt:row.updated_at};
}
export function getStrategy(db:Db,owner:string,id:string){
 const row=rowFor(db,owner,id);return row?detail(db,row):null;
}
export function listStrategies(db:Db,owner:string){
 const rows=db.prepare(`SELECT s.*,v.version AS latest_version,v.definition_json AS latest_definition,v.published_at AS latest_published_at
 FROM trading_strategies s LEFT JOIN trading_strategy_versions v ON v.strategy_id=s.id AND v.version=(SELECT MAX(version) FROM trading_strategy_versions WHERE strategy_id=s.id)
 WHERE s.user_id=? ORDER BY s.archived ASC,s.updated_at DESC,s.id`).all(owner) as (Row&{latest_version:number|null;latest_definition:string|null;latest_published_at:string|null})[];
 return rows.map(r=>{
  const draft=r.draft_json?JSON.parse(r.draft_json) as StrategyDefinition:null;
  const published=r.latest_definition?JSON.parse(r.latest_definition) as StrategyDefinition:null;
  const current=draft??published!;
  return {id:r.id,revision:r.revision,archived:!!r.archived,name:current.name,description:current.description,conditionCount:current.conditions.length,hasDraft:!!draft,latestVersion:r.latest_version,publishedName:published?.name??null,updatedAt:r.updated_at};
 });
}
// Published versions are inserted, never updated or deleted. Every write is
// revision checked against the shared strategy identity, including archive.
export function createStrategy(db:Db,owner:string,raw:unknown){
 const definition=validateStrategyDefinition(raw);
 if(!definition)return bad('Enter a valid strategy definition.');
 return db.transaction(()=>{
  const count=db.prepare('SELECT COUNT(*) AS n FROM trading_strategies WHERE user_id=? AND archived=0').get(owner) as {n:number};
  if(count.n>=100)return bad('Active strategy limit reached.');
  const id=randomUUID(),now=new Date().toISOString();
  db.prepare('INSERT INTO trading_strategies(id,user_id,revision,archived,draft_json,draft_source_version,created_at,updated_at) VALUES(?,?,0,0,?,NULL,?,?)').run(id,owner,JSON.stringify(definition),now,now);
  return {strategy:getStrategy(db,owner,id)!};
 })();
}
export function mutateStrategy(db:Db,owner:string,id:string,raw:unknown){
 if(!object(raw)||typeof raw.revision!=='number'||!Number.isSafeInteger(raw.revision)||(typeof raw.action!=='string'||!['saveDraft','startDraft','publish','discardDraft','archive','restore','setPreferred'].includes(raw.action)))return bad('Invalid strategy action.');
 return db.transaction(()=>{
  const row=rowFor(db,owner,id);
  if(!row)return bad('Strategy not found.',404);
  if(row.revision!==raw.revision)return bad('Strategy changed on another device. Reopen it before making changes.',409);
  const now=new Date().toISOString();
  const all=versions(db,id);
  let draft=row.draft_json,source=row.draft_source_version,archived=row.archived;
  if(raw.action==='archive'){if(archived)return bad('Strategy is already archived.',409);archived=1;}
  else if(raw.action==='restore'){
   if(!archived)return bad('Strategy is already active.',409);
   const count=db.prepare('SELECT COUNT(*) AS n FROM trading_strategies WHERE user_id=? AND archived=0').get(owner) as {n:number};
   if(count.n>=100)return bad('Active strategy limit reached.');
   archived=0;
  }else{
   if(archived)return bad('Restore this strategy before editing.',409);
   switch(raw.action){
    case 'setPreferred':{
     if(!all.some(v=>v.version===raw.version))return bad('Published version not found.',404);
     db.prepare('INSERT INTO trading_strategy_preferences(strategy_id,preferred_version) VALUES(?,?) ON CONFLICT(strategy_id) DO UPDATE SET preferred_version=excluded.preferred_version').run(id,raw.version);
     break;
    }
    case 'saveDraft':{
     if(!draft)return bad('Start a new draft first.',409);
     const definition=validateStrategyDefinition(raw.definition);
     if(!definition)return bad('Enter a valid strategy definition.');
     draft=JSON.stringify(definition);break;
    }
    case 'startDraft':{
     if(draft)return bad('A draft already exists. Save or discard it before starting another.',409);
     const version=all.find(v=>v.version===raw.sourceVersion);
     if(!version)return bad('Published version not found.',404);
     source=version.version;draft=JSON.stringify({...version.definition,changeNote:''});break;
    }
    case 'publish':{
     if(!draft)return bad('There is no draft to publish.',409);
     if(all.length>=200)return bad('Published version limit reached.');
     const definition=validateStrategyDefinition(JSON.parse(draft));
     if(!definition)return bad('Invalid saved draft.');
     const version=(all[0]?.version??0)+1;
     db.prepare('INSERT INTO trading_strategy_versions(strategy_id,version,source_version,definition_json,published_at) VALUES(?,?,?,?,?)').run(id,version,source,JSON.stringify(definition),now);
     if(!all.length)db.prepare('INSERT OR IGNORE INTO trading_strategy_preferences(strategy_id,preferred_version) VALUES(?,?)').run(id,version);
     draft=null;source=null;break;
    }
    case 'discardDraft':
     if(!draft||!all.length)return bad('Archive a strategy without published versions instead.',409);
     draft=null;source=null;break;
   }
  }
  db.prepare('UPDATE trading_strategies SET revision=revision+1,archived=?,draft_json=?,draft_source_version=?,updated_at=? WHERE id=? AND user_id=?').run(archived,draft,source,now,id,owner);
  return {strategy:getStrategy(db,owner,id)!};
 })();
}

export function getPublishedStrategy(db:Db,owner:string,id:unknown,version:unknown){
 if(typeof id!=='string'||typeof version!=='number'||!Number.isSafeInteger(version)||version<1)return null;
 const row=db.prepare(`SELECT s.archived,v.definition_json,v.published_at,v.source_version FROM trading_strategies s
 JOIN trading_strategy_versions v ON v.strategy_id=s.id WHERE s.id=? AND s.user_id=? AND v.version=?`).get(id,owner,version) as (VersionRow&{archived:number})|undefined;
 if(!row)return null;
 return {id,version,archived:!!row.archived,definition:JSON.parse(row.definition_json) as StrategyDefinition,publishedAt:row.published_at,sourceVersion:row.source_version};
}
export function listPublishedStrategies(db:Db,owner:string){
 const rows=db.prepare(`SELECT s.id,v.version,json_extract(v.definition_json,'$.name') AS name FROM trading_strategies s JOIN trading_strategy_versions v ON v.strategy_id=s.id
 WHERE s.user_id=? AND s.archived=0 ORDER BY s.updated_at DESC,s.id,v.version DESC`).all(owner) as {id:string;version:number;name:string}[];
 return rows;
}

export function resolveStrategyPolicy(db:Db,owner:string,id:string,version:number,policy:unknown){
 const fixed=getPublishedStrategy(db,owner,id,version);
 if(!fixed||fixed.archived||!['preferred','latest'].includes(String(policy)))return fixed;
 const all=versions(db,id);
 const target=policy==='preferred'?preferred(db,id,all):all[0]?.version;
 return target==null?fixed:getPublishedStrategy(db,owner,id,target)??fixed;
}
