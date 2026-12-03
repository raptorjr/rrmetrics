import type { Db } from './connection';
import { randomUUID } from 'node:crypto';

export const RULE_IDS=['dailyLoss','dailyProfit','trades','wins','losses','streak'] as const;
type RuleId=typeof RULE_IDS[number];
type Rule={mode:'off'|'warn'|'lock';value:number;unit:'usd'|'percent'|'count'};
type Rules=Record<RuleId,Rule>;
export type RiskProfile={id:string;name:string;version:number;builtIn:boolean;rules:Rules;pauseOnRisk?:boolean};
const defaults:Rules={
 dailyLoss:{mode:'off',value:2,unit:'percent'},
 dailyProfit:{mode:'off',value:3,unit:'percent'},
 trades:{mode:'off',value:5,unit:'count'},
 wins:{mode:'off',value:3,unit:'count'},
 losses:{mode:'off',value:3,unit:'count'},
 streak:{mode:'off',value:2,unit:'count'}
};
function template(id:string,name:string,mode:'off'|'warn'|'lock'):RiskProfile{
 const rules=Object.fromEntries(RULE_IDS.map(key=>[key,{...defaults[key],mode:['dailyLoss','trades','streak'].includes(key)?mode:'off'}])) as Rules;
 return {id,name,version:1,builtIn:true,rules};
}
// Built-in version 1 is immutable; introduce new versions instead of rewriting.
const builtIns=[template('unrestricted','Unrestricted','off'),template('guided','Guided practice','warn'),template('structured','Structured practice','lock')];
const obj=(x:unknown):x is Record<string,any>=>!!x&&typeof x==='object'&&!Array.isArray(x);
export function validateRiskRules(raw:unknown):Rules|null{
 if(!obj(raw)||Object.keys(raw).length!==RULE_IDS.length)return null;
 const result={} as Rules;
 for(const id of RULE_IDS){
  const r=raw[id];if(!obj(r)||!['off','warn','lock'].includes(r.mode)||typeof r.value!=='number'||!Number.isFinite(r.value)||r.value<=0)return null;
  const money=id==='dailyLoss'||id==='dailyProfit';
  if(money){
   if(!['usd','percent'].includes(r.unit)||r.value>(r.unit==='percent'?100:1e9)||Math.abs(r.value*100-Math.round(r.value*100))>1e-5)return null;
  }else if(r.unit!=='count'||!Number.isInteger(r.value)||r.value>10000)return null;
  result[id]={mode:r.mode,value:r.value,unit:r.unit};
 }
 return result;
}
type ProfileRow={id:string;name:string;version:number;rules_json:string};
function materialize(row:ProfileRow):RiskProfile{
 const stored=JSON.parse(row.rules_json);
 const rules=validateRiskRules(stored.rules??stored);
 if(!rules)throw Error('Invalid stored risk profile.');
 return {id:row.id,name:row.name,version:row.version,builtIn:false,rules,...(stored.pauseOnRisk===false?{pauseOnRisk:false}:{})};
}
export function listRiskProfiles(db:Db,owner:string):RiskProfile[]{
 const rows=db.prepare(`SELECT p.id,v.name,v.version,v.rules_json FROM risk_profiles p JOIN risk_profile_versions v
 ON v.profile_id=p.id AND v.version=p.current_version WHERE p.user_id=? AND p.archived=0 ORDER BY v.name COLLATE NOCASE,p.id`).all(owner) as ProfileRow[];
 return [...builtIns,...rows.map(materialize)];
}
export function findRiskProfile(db:Db,owner:string,id:unknown,version:unknown,allowArchived=false):RiskProfile|null{
 if(typeof id!=='string'||!Number.isSafeInteger(version))return null;
 const builtin=builtIns.find(p=>p.id===id&&p.version===version);if(builtin)return builtin;
 const row=db.prepare(`SELECT p.id,v.name,v.version,v.rules_json FROM risk_profiles p JOIN risk_profile_versions v ON v.profile_id=p.id
 WHERE p.user_id=? AND p.id=? AND v.version=? AND (?=1 OR p.archived=0)`).get(owner,id,version,Number(allowArchived)) as ProfileRow|undefined;
 return row?materialize(row):null;
}
export function writeRiskProfile(db:Db,owner:string,id:string|null,raw:unknown){
 if(!obj(raw)||typeof raw.name!=='string'||!raw.name.trim()||raw.name.trim().length>80)return {error:'Enter a profile name of up to 80 characters.',status:400} as const;
 const rules=validateRiskRules(raw.rules);if(raw.pauseOnRisk!==undefined&&typeof raw.pauseOnRisk!=='boolean')return {error:'Invalid pause preference.',status:400} as const;
 if(!rules)return {error:'Enter valid risk rules.',status:400} as const;
 return db.transaction(()=>{
  let profileId=id??randomUUID(),version=1;
  if(id){
   if(builtIns.some(p=>p.id===id))return {error:'Built-in profiles cannot be changed. Duplicate one instead.',status:400} as const;
   const row=db.prepare('SELECT current_version FROM risk_profiles WHERE user_id=? AND id=? AND archived=0').get(owner,id) as {current_version:number}|undefined;
   if(!row)return {error:'Profile not found.',status:404} as const;
   if(row.current_version!==raw.version)return {error:'Profile changed. Reload before editing.',status:409} as const;
   version=row.current_version+1;
   db.prepare('UPDATE risk_profiles SET current_version=? WHERE id=? AND user_id=?').run(version,id,owner);
  }else{
   if(listRiskProfiles(db,owner).filter(p=>!p.builtIn).length>=100)return {error:'Profile limit reached.',status:400} as const;
   db.prepare('INSERT INTO risk_profiles(id,user_id,current_version,archived) VALUES(?,?,1,0)').run(profileId,owner);
  }
  db.prepare('INSERT INTO risk_profile_versions(profile_id,version,name,rules_json,created_at) VALUES(?,?,?,?,?)').run(profileId,version,raw.name.trim(),JSON.stringify({rules,pauseOnRisk:raw.pauseOnRisk!==false}),new Date().toISOString());
  return {profile:findRiskProfile(db,owner,profileId,version)!};
 })();
}
export function deleteRiskProfile(db:Db,owner:string,id:string,raw:unknown){
 if(builtIns.some(p=>p.id===id))return {error:'Built-in profiles cannot be deleted.',status:400} as const;
 return db.transaction(()=>{
  const p=db.prepare('SELECT current_version FROM risk_profiles WHERE id=? AND user_id=? AND archived=0').get(id,owner) as {current_version:number}|undefined;
  if(!p)return {error:'Profile not found.',status:404} as const;
  if(!obj(raw)||raw.version!==p.current_version)return {error:'Profile changed. Reload before deleting.',status:409} as const;
  const assigned=db.prepare(`SELECT a.id,m.mode,s.checkpoint_json,s.starting_balance_cents,s.id AS session_id
    FROM replay_risk_assignments r JOIN replay_accounts a ON a.id=r.account_id
    JOIN replay_account_modes m ON m.account_id=a.id JOIN replay_account_sessions x ON x.account_id=a.id
    JOIN replay_sessions s ON s.id=x.session_id
    WHERE a.user_id=? AND r.profile_id=? AND x.sequence=(SELECT MAX(sequence) FROM replay_account_sessions WHERE account_id=a.id)`).all(owner,id) as {id:string;mode:string;checkpoint_json:string|null;starting_balance_cents:number;session_id:string}[];
  const active=assigned.some(a=>{
    const cp=a.checkpoint_json?JSON.parse(a.checkpoint_json):null;
    if(cp?.version===2||cp?.version===3){
      if(cp.books.some((b:Record<string,any>)=>b.position||(cp.version===3?b.pendingOrders.length>0:!!b.pendingOrder)))return true;
      if(a.mode==='backtest'&&cp.cursor.clock===Math.min(...cp.cursor.sources.map((s:Record<string,any>)=>s.lastTime+s.intervalSeconds)))return false;
    }else{
      if(cp?.position||cp?.pendingOrder)return true;
      if(a.mode==='backtest'&&cp&&cp.index===cp.barCount-1)return false;
    }
    const trades=db.prepare('SELECT trade_json FROM replay_session_trades WHERE session_id=?').all(a.session_id) as {trade_json:string}[];
    return a.starting_balance_cents+Math.round(trades.reduce((sum,t)=>sum+JSON.parse(t.trade_json).pnl,0)*100)>0;
  });
  if(active)return {error:'This profile is assigned to an account. Select a replacement or Unrestricted first.',status:409} as const;
  // Archive only; version evidence is immutable.
  db.prepare('UPDATE risk_profiles SET archived=1 WHERE id=? AND user_id=?').run(id,owner);
  return {deleted:true};
 })();
}
export function readRiskAssignment(db:Db,owner:string,accountId:string):RiskProfile{
 const row=db.prepare('SELECT r.profile_id,r.profile_version FROM replay_risk_assignments r JOIN replay_accounts a ON a.id=r.account_id WHERE a.id=? AND a.user_id=?').get(accountId,owner) as {profile_id:string;profile_version:number}|undefined;
 if(!row)return builtIns[0];
 const profile=findRiskProfile(db,owner,row.profile_id,row.profile_version,true);
 if(!profile)throw Error('Assigned risk profile version is unavailable.');
 return profile;
}
export function recordRiskAssignment(db:Db,accountId:string,sessionId:string,profile:RiskProfile,time:number|null,tradeCount:number){
 db.prepare(`INSERT INTO replay_risk_assignments(account_id,profile_id,profile_version) VALUES(?,?,?)
 ON CONFLICT(account_id) DO UPDATE SET profile_id=excluded.profile_id,profile_version=excluded.profile_version`).run(accountId,profile.id,profile.version);
 db.prepare('INSERT INTO replay_risk_assignment_history(session_id,profile_json,replay_time,trade_count,created_at) VALUES(?,?,?,?,?)').run(sessionId,JSON.stringify(profile),time,tradeCount,new Date().toISOString());
}
export function readRiskHistory(db:Db,sessionId:string){
 return (db.prepare('SELECT profile_json,replay_time,trade_count FROM replay_risk_assignment_history WHERE session_id=? ORDER BY id').all(sessionId) as {profile_json:string;replay_time:number|null;trade_count:number}[]).map(r=>({profile:JSON.parse(r.profile_json) as RiskProfile,time:r.replay_time,tradeCount:r.trade_count}));
}
