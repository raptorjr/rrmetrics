import type { Db } from './connection';

export interface ConcentrationSettings {
  version: 1;
  enabled: boolean;
  focusMinutes: number;
  breakMinutes: number;
  longBreakMinutes: number;
  longEvery: number;
  idleMinutes: number;
  snoozeMinutes: number;
}
export const DEFAULT_CONCENTRATION_SETTINGS: ConcentrationSettings = {
  version: 1, enabled: true, focusMinutes: 45, breakMinutes: 10, longBreakMinutes: 20,
  longEvery: 3, idleMinutes: 2, snoozeMinutes: 5,
};
const ranges = {focusMinutes:[5,180],breakMinutes:[1,60],longBreakMinutes:[1,120],longEvery:[2,8],idleMinutes:[1,10],snoozeMinutes:[1,30]} as const;
export function validateConcentrationSettings(input: unknown): ConcentrationSettings | null {
  if(!input || typeof input!=='object' || Array.isArray(input))return null;
  const value=input as Record<string,unknown>;
  if(value.version!==1 || typeof value.enabled!=='boolean')return null;
  const result={...DEFAULT_CONCENTRATION_SETTINGS,enabled:value.enabled};
  for(const key of Object.keys(ranges) as Array<keyof typeof ranges>){
    const n=value[key], [min,max]=ranges[key];
    if(typeof n!=='number'||!Number.isInteger(n)||n<min||n>max)return null;
    result[key]=n;
  }
  return result.longBreakMinutes>=result.breakMinutes?result:null;
}
export function readConcentrationSettings(db:Db,userId:string):ConcentrationSettings{
  const row=db.prepare('SELECT settings_json FROM concentration_settings WHERE user_id=?').get(userId) as {settings_json:string}|undefined;
  if(!row)return {...DEFAULT_CONCENTRATION_SETTINGS};
  const settings=validateConcentrationSettings(JSON.parse(row.settings_json));
  if(!settings)throw Error('Invalid stored concentration settings.');
  return settings;
}
export function saveConcentrationSettings(db:Db,userId:string,settings:ConcentrationSettings){
  const valid=validateConcentrationSettings(settings);
  if(!valid)throw Error('Invalid concentration settings.');
  db.prepare(`INSERT INTO concentration_settings(user_id,settings_json,updated_at) VALUES(?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET settings_json=excluded.settings_json,updated_at=excluded.updated_at`)
    .run(userId,JSON.stringify(valid),new Date().toISOString());
}

export interface ConcentrationObservation {
  tradeId:string;
  phase:'entry'|'exit';
  activeMs:number;
  observedAt:number;
  cycles:number;
}
export function validateConcentrationObservation(input:unknown):ConcentrationObservation|null {
  if(!input||typeof input!=='object'||Array.isArray(input))return null;
  const v=input as Record<string,unknown>;
  if(typeof v.tradeId!=='string'||!/^replay-\d+$/.test(v.tradeId)||v.tradeId.length>80||
    (v.phase!=='entry'&&v.phase!=='exit')||typeof v.activeMs!=='number'||!Number.isSafeInteger(v.activeMs)||v.activeMs<0||v.activeMs>86400000||
    typeof v.observedAt!=='number'||!Number.isSafeInteger(v.observedAt)||v.observedAt<0||v.observedAt>8640000000000000||
    typeof v.cycles!=='number'||!Number.isInteger(v.cycles)||v.cycles<0||v.cycles>8)return null;
  return {tradeId:v.tradeId,phase:v.phase,activeMs:v.activeMs,observedAt:v.observedAt,cycles:v.cycles};
}
