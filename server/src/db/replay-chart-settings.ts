import type { Db } from './connection';

const UNITS = ['currency', 'points', 'ticks', 'percent'] as const;
type Unit = typeof UNITS[number];
const RETENTION = ['auto','10s','30s','1m','5m','15m','1h'] as const;
export interface ReplayMemorySettings { rawPages: number; retainedResolution: typeof RETENTION[number] }
export interface ReplayExecutionHistorySettings { enabled:boolean; mode:'last'|'custom'|'all'; count:number; connect:boolean; quantities:boolean }
export interface ReplayChartSettings {
  version: 1;
  labelUnits: Unit[];
  memory?: ReplayMemorySettings;
  tagSide?: 'left' | 'right';
  showNavigation?: boolean;
  executionHistory?: ReplayExecutionHistorySettings;
}

export function validateReplayChartSettings(input: unknown): ReplayChartSettings | null {
  if (!input || typeof input !== 'object') return null;
  const value = input as { version?: unknown; labelUnits?: unknown; memory?: unknown; tagSide?: unknown; showNavigation?: unknown; executionHistory?: unknown };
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
  if(!validated.memory||validated.tagSide===undefined||validated.showNavigation===undefined||validated.executionHistory===undefined){
    const prior=readReplayChartSettings(db,userId);
    if(!validated.memory&&prior?.memory)validated.memory=prior.memory;
    if(validated.tagSide===undefined&&prior?.tagSide!==undefined)validated.tagSide=prior.tagSide;
    if(validated.showNavigation===undefined&&prior?.showNavigation!==undefined)validated.showNavigation=prior.showNavigation;
    if(validated.executionHistory===undefined&&prior?.executionHistory)validated.executionHistory=prior.executionHistory;
  }
  db.prepare(`INSERT INTO replay_chart_settings (user_id, settings_json, updated_at)
    VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET
    settings_json = excluded.settings_json, updated_at = excluded.updated_at`)
    .run(userId, JSON.stringify(validated), new Date().toISOString());
}
