import type { Db } from './connection';
const NONE='__rrmetrics_no_accounts__';
type CalendarPeriod=string|{type:'custom';startDate:string;endDate:string};
export interface JournalFilters {
  periods:{trading:CalendarPeriod;backtesting:CalendarPeriod;practice:string};
  evaluation:'all'|'exclude'|'only';
  trades:{searchTicker:string;sideFilters:string[];filterTags:string[];trackingView:'day'|'week'|'all'};
}
const calendarDate=(x:unknown):x is string=>{
  if(x==='')return true;
  if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x))return false;
  const date=new Date(x+'T00:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===x;
};
function calendarPeriod(x:unknown):x is CalendarPeriod{
  if(typeof x==='string')return ['all','thisMonth','lastMonth','thisWeek','lastWeek','last7','last30','last90'].includes(x)||/^month-\d{4}-(0[1-9]|1[0-2])$/.test(x);
  if(!x||typeof x!=='object')return false;
  const p=x as {type?:unknown;startDate?:unknown;endDate?:unknown};
  return p.type==='custom'&&calendarDate(p.startDate)&&calendarDate(p.endDate)&&(!p.startDate||!p.endDate||p.startDate<=p.endDate);
}
function validateJournalFilters(input:unknown):JournalFilters|null{
  if(!input||typeof input!=='object')return null;
  const x=input as Partial<JournalFilters>,p=x.periods,t=x.trades;
  if(!p||!calendarPeriod(p.trading)||!calendarPeriod(p.backtesting)||typeof p.practice!=='string'||!(p.practice==='all'||/^(year|month):[1-9]\d{0,5}$/.test(p.practice)))return null;
  if(x.evaluation!=='all'&&x.evaluation!=='exclude'&&x.evaluation!=='only')return null;
  if(!t||typeof t.searchTicker!=='string'||t.searchTicker.length>512||!Array.isArray(t.sideFilters)||t.sideFilters.length>4||!t.sideFilters.every(v=>['long','short','wins','losses'].includes(v))||!Array.isArray(t.filterTags)||t.filterTags.length>10000||!t.filterTags.every(v=>typeof v==='string'&&v.length>0&&v.length<=512)||!['day','week','all'].includes(t.trackingView))return null;
  const clean=(v:CalendarPeriod):CalendarPeriod=>typeof v==='string'?v:{type:'custom',startDate:v.startDate,endDate:v.endDate};
  return {periods:{trading:clean(p.trading),backtesting:clean(p.backtesting),practice:p.practice},evaluation:x.evaluation,trades:{searchTicker:t.searchTicker,sideFilters:[...new Set(t.sideFilters)],filterTags:[...new Set(t.filterTags)],trackingView:t.trackingView}};
}
export interface AccountViewSettings { version:1; mode:'trading'|'backtesting'; trading:string[]; backtesting:string[]; instruments?: {trading:string[]|null;backtesting:string[]|null}; journalFilters?:JournalFilters }
export function validateAccountView(input:unknown):AccountViewSettings|null {
  if(!input||typeof input!=='object')return null;
  const x=input as Partial<AccountViewSettings>;
  const valid=(a:unknown,backtest:boolean):a is string[]=>Array.isArray(a)&&a.length<=10000&&a.every(k=>typeof k==='string'&&k.length>0&&k.length<=512&&(k===NONE||(backtest?k.startsWith('replay::'):!k.startsWith('replay::'))))&&(!a.includes(NONE)||a.length===1);
  if(x.version!==1||(x.mode!=='trading'&&x.mode!=='backtesting')||!valid(x.trading,false)||!valid(x.backtesting,true))return null;
  const value:AccountViewSettings={version:1,mode:x.mode,trading:[...new Set(x.trading)],backtesting:[...new Set(x.backtesting)]};
  // Missing preferences are legacy All; [] explicitly selects no instruments.
  if(x.instruments!==undefined){
    const i=x.instruments;
    const validSelection=(a:unknown):a is string[]|null=>a===null||(Array.isArray(a)&&a.length<=10000&&a.every(k=>typeof k==='string'&&k.length>0&&k.length<=512&&k===k.trim().toUpperCase()));
    if(!i||typeof i!=='object'||!validSelection(i.trading)||!validSelection(i.backtesting))return null;
    value.instruments={trading:i.trading===null?null:[...new Set(i.trading)],backtesting:i.backtesting===null?null:[...new Set(i.backtesting)]};
  }
  if(x.journalFilters!==undefined){
    const filters=validateJournalFilters(x.journalFilters);
    if(!filters)return null;
    value.journalFilters=filters;
  }
  return value;
}
export function readAccountView(db:Db,owner:string):AccountViewSettings|null{
  const row=db.prepare('SELECT settings_json FROM account_view_settings WHERE user_id=?').get(owner) as {settings_json:string}|undefined;
  if(!row)return null;
  const value=validateAccountView(JSON.parse(row.settings_json));
  if(!value)throw Error('Invalid account view settings.');
  return value;
}
export function saveAccountView(db:Db,owner:string,value:AccountViewSettings){
  db.prepare('INSERT INTO account_view_settings(user_id,settings_json,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET settings_json=excluded.settings_json,updated_at=excluded.updated_at').run(owner,JSON.stringify(value),new Date().toISOString());
}

export function initializeAccountView(db:Db,owner:string,value:AccountViewSettings){
  return db.transaction(()=>{
    db.prepare('INSERT OR IGNORE INTO account_view_settings(user_id,settings_json,updated_at) VALUES(?,?,?)').run(owner,JSON.stringify(value),new Date().toISOString());
    return readAccountView(db,owner)!;
  })();
}
