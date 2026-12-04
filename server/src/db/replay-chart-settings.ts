import type { Db } from './connection';

const UNITS = ['currency', 'points', 'ticks', 'percent'] as const;
type Unit = typeof UNITS[number];
const RETENTION = ['auto','10s','30s','1m','5m','15m','1h'] as const;
export interface ReplayMemorySettings { rawPages: number; retainedResolution: typeof RETENTION[number] }
export interface ReplayExecutionHistorySettings { enabled:boolean; mode:'last'|'custom'|'all'; count:number; connect:boolean; quantities:boolean }
export interface SharedIndicatorPreference {
  params: Record<string, string | number | boolean>;
  style: Record<string, unknown>;
  intervals: Record<string, false | [number, number]> | null;
}
export type SharedIndicatorPreferences = Record<string, SharedIndicatorPreference>;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const safeKey = (key: string) => /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(key) && !['constructor','prototype'].includes(key);
export const sharedIndicatorId = (id: unknown): id is string => typeof id === 'string' && /^rr-[a-z][a-z0-9-]{0,48}$/.test(id);

export function validateSharedIndicatorPreference(input: unknown): SharedIndicatorPreference | null {
  if (!object(input) || !object(input.params) || !object(input.style)) return null;
  const {params, style, intervals} = input;
  if (Object.keys(params).length > 64 || !Object.entries(params).every(([key,v]) =>
    safeKey(key) && (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 160) || (typeof v === 'number' && Number.isFinite(v))))) return null;
  const look: Record<string, unknown> = {};
  for (const [key,v] of Object.entries(style)) {
    if (key === 'colors') {
      if (!Array.isArray(v) || v.length > 32 || !v.every(c=>typeof c==='string' && c.length<=100)) return null;
    } else if (key === 'lineWidths') {
      if (!Array.isArray(v) || v.length > 32 || !v.every(n=>typeof n==='number' && Number.isFinite(n) && n>=0 && n<=50)) return null;
    } else if (key === 'opacity') {
      if (typeof v!=='number' || !Number.isFinite(v) || v<0 || v>1) return null;
    } else if (key === 'plots') {
      if (!object(v) || Object.keys(v).length>32) return null;
      for (const [plot,config] of Object.entries(v)) {
        if (!safeKey(plot) || !object(config)) return null;
        for (const [field,value] of Object.entries(config)) {
          if (field==='visible' ? typeof value!=='boolean'
            : field==='lineStyle' ? !['solid','dashed','dotted'].includes(String(value))
            : field==='shape' ? typeof value!=='string'||value.length>40
            : field==='size' ? !(value==='auto'||(typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=50))
            : true) return null;
        }
      }
    } else return null;
    look[key]=v;
  }
  let visibility: SharedIndicatorPreference['intervals']=null;
  if (intervals!==null && intervals!==undefined) {
    if (!object(intervals)) return null;
    visibility={};
    for (const [unit,range] of Object.entries(intervals)) {
      if (!['ticks','seconds','minutes','hours','days','weeks','months'].includes(unit)) return null;
      if (range===false) visibility[unit]=false;
      else {
        if (!Array.isArray(range)||range.length!==2||!range.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=1e9)||range[0]>range[1]) return null;
        visibility[unit]=[range[0],range[1]];
      }
    }
  }
  return {params:params as SharedIndicatorPreference['params'],style:look,intervals:visibility};
}
function validateSharedIndicatorPreferences(input: unknown): SharedIndicatorPreferences | null {
  if (!object(input)||Object.keys(input).length>32) return null;
  const settings: SharedIndicatorPreferences={};
  for (const [id,value] of Object.entries(input)) {
    const preference=validateSharedIndicatorPreference(value);
    if (!sharedIndicatorId(id)||!preference) return null;
    settings[id]=preference;
  }
  return settings;
}

export interface ReplayChartSettings {
  version: 1;
  labelUnits: Unit[];
  memory?: ReplayMemorySettings;
  tagSide?: 'left' | 'right';
  showNavigation?: boolean;
  executionHistory?: ReplayExecutionHistorySettings;
  indicatorPreferences?: SharedIndicatorPreferences;
}

export function validateReplayChartSettings(input: unknown): ReplayChartSettings | null {
  if (!input || typeof input !== 'object') return null;
  const value = input as { version?: unknown; labelUnits?: unknown; memory?: unknown; tagSide?: unknown; showNavigation?: unknown; executionHistory?: unknown; indicatorPreferences?: unknown };
  if (value.version !== 1 || !Array.isArray(value.labelUnits) ||
      value.labelUnits.length < 1 || value.labelUnits.length > UNITS.length ||
      !value.labelUnits.every(unit => UNITS.includes(unit)) ||
      new Set(value.labelUnits).size !== value.labelUnits.length) return null;
  const chosen = value.labelUnits;
  const result:ReplayChartSettings={version:1,labelUnits:UNITS.filter(unit=>chosen.includes(unit))};
  if(value.memory!==undefined){
    if(!value.memory||typeof value.memory!=='object'||Array.isArray(value.memory))return null;
    const m=value.memory as Partial<ReplayMemorySettings>;
    if(!Number.isInteger(m.rawPages)||!([1,3,6,12] as unknown[]).includes(m.rawPages)||!RETENTION.includes(m.retainedResolution as typeof RETENTION[number]))return null;
    result.memory={rawPages:m.rawPages!,retainedResolution:m.retainedResolution!};
  }
  if(value.tagSide!==undefined){
    if(value.tagSide!=='left'&&value.tagSide!=='right')return null;
    result.tagSide=value.tagSide;
  }
  if(value.showNavigation!==undefined){
    if(typeof value.showNavigation!=='boolean')return null;
    result.showNavigation=value.showNavigation;
  }
  if(value.executionHistory!==undefined){
    const h=value.executionHistory as Partial<ReplayExecutionHistorySettings>|null;
    if(!h||typeof h!=='object'||Array.isArray(h)||typeof h.enabled!=='boolean'||!['last','custom','all'].includes(String(h.mode))||typeof h.mode!=='string'||typeof h.count!=='number'||!Number.isSafeInteger(h.count)||h.count<1||h.count>20000||typeof h.connect!=='boolean'||typeof h.quantities!=='boolean')return null;
    result.executionHistory={enabled:h.enabled,mode:h.mode!,count:h.count,connect:h.connect,quantities:h.quantities};
  }
  if(value.indicatorPreferences!==undefined){
    const preferences=validateSharedIndicatorPreferences(value.indicatorPreferences);
    if(!preferences)return null;
    result.indicatorPreferences=preferences;
  }
  return result;
}

export function readReplayChartSettings(db: Db, userId: string): ReplayChartSettings | null {
  const row = db.prepare('SELECT settings_json FROM replay_chart_settings WHERE user_id = ?').get(userId) as { settings_json: string } | undefined;
  if (!row) return null;
  const settings = validateReplayChartSettings(JSON.parse(row.settings_json));
  if (!settings) throw new Error('Stored replay chart settings are invalid.');
  return settings;
}

export function saveReplayChartSettings(db: Db, userId: string, settings: ReplayChartSettings): void {
  const validated = validateReplayChartSettings(settings);
  if (!validated) throw new Error('Invalid replay chart settings.');
  // Older clients must not erase newer preferences they do not send.
  if(!validated.memory||validated.tagSide===undefined||validated.showNavigation===undefined||validated.executionHistory===undefined||validated.indicatorPreferences===undefined){
    const prior=readReplayChartSettings(db,userId);
    if(!validated.memory&&prior?.memory)validated.memory=prior.memory;
    if(validated.tagSide===undefined&&prior?.tagSide!==undefined)validated.tagSide=prior.tagSide;
    if(validated.showNavigation===undefined&&prior?.showNavigation!==undefined)validated.showNavigation=prior.showNavigation;
    if(validated.executionHistory===undefined&&prior?.executionHistory)validated.executionHistory=prior.executionHistory;
    if(validated.indicatorPreferences===undefined&&prior?.indicatorPreferences)validated.indicatorPreferences=prior.indicatorPreferences;
  }
  db.prepare(`INSERT INTO replay_chart_settings (user_id, settings_json, updated_at)
    VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET
    settings_json = excluded.settings_json, updated_at = excluded.updated_at`)
    .run(userId, JSON.stringify(validated), new Date().toISOString());
}
