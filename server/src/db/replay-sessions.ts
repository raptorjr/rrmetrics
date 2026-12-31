import { validManagementObservations } from './replay-reviews';
import {saveReplayDrawingSnapshots} from './replay-drawing-snapshots';
import { getPublishedStrategy, resolveStrategyPolicy } from './strategy-catalogue';
import { validStrategyCheckpoint } from './replay-strategy';
import { findRiskProfile, readRiskAssignment, recordRiskAssignment, readRiskHistory, RULE_IDS, type RiskProfile } from './risk-profiles';
import { readConcentrationSettings, validateConcentrationObservation } from './concentration-settings';
import type { Db } from './connection';
import { randomUUID } from 'node:crypto';
import { assertMarketSourceIdentities, verifyMarketSourceBoundaries, verifiedLegacyPagedCursor } from '../services/replay-source-validation';
const {priceMaskOffset,practiceMarkets}=require('../../../client/utils/replayPracticeMask') as {priceMaskOffset:(session:Json,instrument:string)=>number;practiceMarkets:(markets:Json[],session:Json)=>Json[]};
const {replayMarketSymbol,layoutSymbols}=require('../../../client/utils/replayChartMarkets') as {replayMarketSymbol:(market:Json)=>string;layoutSymbols:(layout:Json,executionSymbol:string)=>string[]};
const {restoreReplaySpeed}=require('../../../client/utils/historicalReplay') as {restoreReplaySpeed:(checkpoint:Json,intervalSeconds:number)=>number};
const {evaluateMarketRisk}=require('../../../client/utils/personalRisk') as {evaluateMarketRisk:(profile:RiskProfile,session:{startingBalance:number},trades:Json[],books:Json[],time:number,events:Json[])=>{rows:{locked:boolean}[];events:Json[]}};
const {calculateTradeStats}=require('../../../client/utils/backtestingReplay') as {calculateTradeStats:(trades:Json[])=>{total:number;wins:number;losses:number;winRate:number}};
const {workingOrders,orderIntent}=require('../../../client/utils/replayOrderQueue') as {workingOrders:(book:Json)=>Json[];orderIntent:(position:Json|null,direction:string)=>string};
const {validateMarketExecution}=require('../../../client/utils/multiMarketCheckpoint') as {validateMarketExecution:(checkpoint:unknown,trades:unknown)=>boolean};
const {validateMarketExecutionTransition,validateMarketNavigation}=require('../../../client/utils/multiMarketCheckpointTransition') as {validateMarketExecutionTransition:(prior:unknown,priorTrades:unknown,next:unknown,nextTrades:unknown)=>boolean;validateMarketNavigation:(prior:unknown,priorTrades:unknown,next:unknown,nextTrades:unknown,action:string)=>boolean};
const {propRulesStatus,firstRealizedBreach,entriesAllowed,contractUnits,MLL_EXIT}=require('../../../client/utils/propCombineRules') as {propRulesStatus:(prop:Json,history:Json[],trades:Json[],books:Json[],time:number)=>Json;firstRealizedBreach:(prop:Json,closed:Json[])=>number;entriesAllowed:(rules:Json,time:number)=>boolean;contractUnits:(rules:Json,instrument:string,quantity:number)=>number;MLL_EXIT:string};
import { availablePracticeMonths, pickPracticeMonth, replayRangeCovered, PRACTICE_POOL_SIZE, practiceMarketChoices, replayCoverage, coverageIncludes, type PracticeMonth } from './replay-practice';

type Json = Record<string, any>;
const record = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x);
const number = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const integer = (x: unknown): x is number => number(x) && Number.isSafeInteger(x);
const direction = (x: unknown) => x === 'long' || x === 'short';
const price = (x: unknown) => number(x) && x > 0;
const qty = (x: unknown) => integer(x) && x > 0 && x <= 100;
// Presets are display preferences, not executable quantities.
const presetQty = (x: unknown) => integer(x) && x > 0 && x <= 150;
const level = (x: unknown) => x == null || price(x);
const type = (x: unknown) => ['market','limit','stop_market'].includes(String(x));
const id = (x: unknown) => typeof x === 'string' && /^replay-\d+$/.test(x);
const fill = (x: unknown) => record(x) && direction(x.direction) && qty(x.quantity) && price(x.price)
  && integer(x.time) && ['entry','exit'].includes(x.kind);
const fills = (x: unknown) => Array.isArray(x) && x.length > 0 && x.length <= 20000 && x.every(fill);
const position = (x: unknown) => record(x) && id(x.id) && direction(x.direction) && qty(x.quantity)
  && price(x.entryPrice) && integer(x.entryTime) && level(x.stopPrice) && level(x.targetPrice)
  && number(x.realizedPnl) && fills(x.fills);
const pending = (x: unknown) => record(x) && id(x.id) && direction(x.direction) && qty(x.quantity)
  && ['limit','stop_market'].includes(x.type) && price(x.triggerPrice) && level(x.stopPrice) && level(x.targetPrice);
const trade = (x: unknown) => record(x) && id(x.id) && direction(x.direction) && integer(x.quantity) && x.quantity > 0
  && price(x.entryPrice) && price(x.exitPrice) && integer(x.entryTime) && integer(x.exitTime)
  && x.exitTime >= x.entryTime && number(x.pnl) && (x.rMultiple == null || number(x.rMultiple)) && fills(x.fills);
const MAX_CHECKPOINT = 8 * 1024 * 1024;
type Row = { id: string; user_id: string; name: string; description: string; start_time: string; end_time: string; starting_balance_cents: number; revision: number; checkpoint_json: string | null; created_at: string; updated_at: string };
function rowFor(db: Db, owner: string, session: string) {
  return db.prepare('SELECT * FROM replay_sessions WHERE user_id=? AND id=?').get(owner, session) as Row | undefined;
}
function allTrades(db: Db, session: string): Json[] {
  return (db.prepare('SELECT trade_json FROM replay_session_trades WHERE session_id=? ORDER BY rowid').all(session) as {trade_json:string}[]).map(x => JSON.parse(x.trade_json));
}
type Membership = {requiredMarketsJson:string|null;maskVersion:number|null;hideDates:number|null;shiftPrices:number|null;mode:'backtest'|'practice';monthPoolJson:string|null;accountId:string;accountName:string;accountStartingBalanceCents:number;sequence:number;sessionCount:number};
function membership(db:Db,row:Row):Membership {
  return db.prepare(`SELECT a.id AS accountId,a.name AS accountName,a.starting_balance_cents AS accountStartingBalanceCents,
    m.sequence,am.mode,am.month_pool_json AS monthPoolJson,pm.version AS maskVersion,pm.hide_dates AS hideDates,pm.shift_prices AS shiftPrices,rm.instruments_json AS requiredMarketsJson,(SELECT COUNT(*) FROM replay_account_sessions WHERE account_id=a.id) AS sessionCount
    FROM replay_account_sessions m JOIN replay_accounts a ON a.id=m.account_id
    JOIN replay_account_modes am ON am.account_id=a.id
    LEFT JOIN replay_practice_mask pm ON pm.account_id=a.id
    LEFT JOIN replay_practice_markets rm ON rm.account_id=a.id
    WHERE m.session_id=? AND a.user_id=?`).get(row.id,row.user_id) as Membership;
}
function accountRows(db:Db,owner:string,accountId:string):Row[] {
  return db.prepare(`SELECT s.* FROM replay_account_sessions m JOIN replay_sessions s ON s.id=m.session_id
    JOIN replay_accounts a ON a.id=m.account_id WHERE a.id=? AND a.user_id=? AND s.user_id=? ORDER BY m.sequence`).all(accountId,owner,owner) as Row[];
}
// A prop journey's Combine or XFA: the pinned rules and the trades of the
// account's earlier months, which the rules need. Null for other accounts.
function propLink(db:Db,owner:string,accountId:string){
  const row=db.prepare(`SELECT p.journey_id,p.stage,p.attempt,p.status,j.rules_json,j.size_key,j.options_json,j.name journey_name,a.name account_name FROM prop_accounts p
    JOIN prop_journeys j ON j.id=p.journey_id JOIN replay_accounts a ON a.id=p.account_id WHERE p.account_id=? AND j.user_id=?`).get(accountId,owner) as {journey_id:string;stage:string;attempt:number;status:string;rules_json:string;size_key:string;options_json:string;journey_name:string;account_name:string}|undefined;
  if(!row)return null;
  const rules=JSON.parse(row.rules_json);
  const xfa=row.stage==='xfa'?{
    payoutPath:(db.prepare('SELECT payout_path FROM prop_xfa_accounts WHERE account_id=?').get(accountId) as {payout_path:string}|undefined)?.payout_path??'standard',
    payouts:(db.prepare('SELECT clock,amount_cents FROM prop_payouts WHERE account_id=? ORDER BY clock,id').all(accountId) as {clock:number;amount_cents:number}[]).map(p=>({clock:p.clock,amount:p.amount_cents/100})),
  }:{};
  // The account's own part of its name, such as "XFA 1 · Back2Funded 1".
  const prefix=row.journey_name+' · ',label=row.account_name.startsWith(prefix)?row.account_name.slice(prefix.length):(row.stage==='xfa'?'XFA ':'Combine ')+row.attempt;
  return {journeyId:row.journey_id,stage:row.stage,attempt:row.attempt,label,status:row.status,rules,size:rules.sizes.find((z:Json)=>z.key===row.size_key),options:JSON.parse(row.options_json),...xfa};
}
export function propLinkFor(db:Db,owner:string,accountId:string){return propLink(db,owner,accountId);}
export function propHistoryFor(db:Db,owner:string,accountId:string,sessionId:string){return propHistory(db,owner,accountId,sessionId);}
function propMonthlyCharge(db:Db,owner:string,accountId:string){
  const row=db.prepare(`SELECT p.journey_id,p.attempt,j.rules_json,j.fees_json,j.budget_cents,(SELECT COALESCE(SUM(amount_cents),0) FROM prop_ledger WHERE journey_id=j.id) AS ledger
    FROM prop_accounts p JOIN prop_journeys j ON j.id=p.journey_id WHERE p.account_id=? AND j.user_id=? AND p.stage='combine'`).get(accountId,owner) as {journey_id:string;attempt:number;rules_json:string;fees_json:string;budget_cents:number;ledger:number}|undefined;
  if(!row||JSON.parse(row.rules_json).priceModel!=='monthly')return null;
  return {journeyId:row.journey_id,attempt:row.attempt,price:Math.round(JSON.parse(row.fees_json).price*100),left:row.budget_cents+row.ledger};
}
// The pool month a session belongs to: a journey account can start inside a month.
function previousJourneySession(db:Db,owner:string,accountId:string){
  const link=propLink(db,owner,accountId);
  if(!link)return null;
  const ids=(db.prepare('SELECT account_id FROM prop_accounts WHERE journey_id=? ORDER BY started_at,rowid').all(link.journeyId) as {account_id:string}[]).map(r=>r.account_id);
  const i=ids.indexOf(accountId);
  return i>0?accountRows(db,owner,ids[i-1]).at(-1)??null:null;
}
function poolMonthOf(pool:PracticeMonth[],start:string){
  return pool.find(m=>m.startTime<=start&&start<m.endTime)?.startTime??start;
}
// Months already played by this account and, for a prop journey, by every
// earlier account of the journey, so the journey never repeats a month early.
function journeyMonthHistory(db:Db,owner:string,accountId:string,pool:PracticeMonth[],own:string[]){
  const link=propLink(db,owner,accountId);
  const accounts=link?(db.prepare('SELECT account_id FROM prop_accounts WHERE journey_id=? ORDER BY started_at,rowid').all(link.journeyId) as {account_id:string}[]).map(r=>r.account_id):[accountId];
  const starts=accounts.flatMap(id=>id===accountId?own:accountRows(db,owner,id).map(r=>r.start_time));
  const months:string[]=[];
  for(const m of starts.map(x=>poolMonthOf(pool,x)))if(months.at(-1)!==m)months.push(m);
  return months;
}
// The next trading day's open (17:00 Central) after a replay clock.
function nextTradingOpen(clock:number){
  const {chicagoMinutes}=require('../../../client/utils/propCombineRules') as {chicagoMinutes:(t:number)=>number};
  let t=Math.floor(clock/60)*60+60;
  for(let i=0;i<5000&&chicagoMinutes(t)!==17*60;i++)t+=60;
  return t;
}
// Where a journey's next account starts: the next trading day after the
// previous account's last replay clock, in the same month, or the journey's
// next month when too little of it is left.
function journeyTimeline(db:Db,owner:string,previousAccountId:string){
  const rows=accountRows(db,owner,previousAccountId),last=rows.at(-1);
  if(!last)return null;
  const m=membership(db,last);
  if(m.mode!=='practice'||!m.monthPoolJson)return null;
  const monthPool=JSON.parse(m.monthPoolJson) as PracticeMonth[];
  const requiredMarkets=m.requiredMarketsJson?JSON.parse(m.requiredMarketsJson) as string[]:null;
  const c=last.checkpoint_json?JSON.parse(last.checkpoint_json):null;
  const clock=Number.isSafeInteger(c?.cursor?.clock)?c.cursor.clock:Math.floor(Date.parse(last.start_time)/1000);
  const open=nextTradingOpen(clock),end=Date.parse(last.end_time)/1000;
  // At least one full trading day must remain in the month.
  if(open+86400<end)return {monthPool,requiredMarkets,range:{startTime:new Date(open*1000).toISOString(),endTime:last.end_time}};
  const range=pickPracticeMonth(monthPool,journeyMonthHistory(db,owner,previousAccountId,monthPool,rows.map(r=>r.start_time)));
  return range?{monthPool,requiredMarkets,range}:null;
}
// The account's earlier months and the current month's start, for the XFA
// inactivity rule, which counts trading days played since the last trade.
function propPeriods(db:Db,owner:string,accountId:string,row:Row){
  const rows=accountRows(db,owner,accountId);
  return {periods:rows.slice(0,rows.findIndex(r=>r.id===row.id)).map(r=>({startTime:r.start_time,endTime:r.end_time})),currentStart:row.start_time};
}
function propHistory(db:Db,owner:string,accountId:string,sessionId:string){
  const rows=accountRows(db,owner,accountId);
  const before=rows.slice(0,rows.findIndex(r=>r.id===sessionId));
  return before.flatMap(r=>allTrades(db,r.id));
}
// Keep legacy v1 raw-candle progress intact. V2 stores a common reveal
// clock and multiple independent books; never interpret missing v1 fields as flat.
function executionSummary(checkpoint:Json|null){
 if(!checkpoint)return {positions:[] as Json[],working:false,finished:false,time:null as number|null,progress:0};
 if([2,3].includes(checkpoint.version)){
  const positions=checkpoint.books.flatMap((b:Json)=>b.position?[b.position]:[]) as Json[];
  const working=checkpoint.books.some((b:Json)=>workingOrders(b).length>0);
  const start=Math.max(...checkpoint.cursor.sources.map((s:Json)=>s.firstTime+s.intervalSeconds));
  const end=Math.min(...checkpoint.cursor.sources.map((s:Json)=>s.lastTime+s.intervalSeconds));
  const time=checkpoint.cursor.clock as number;
  const finished=time===end&&!positions.length&&!working;
  return {positions,working,finished,time,progress:time===end?100:Math.min(99,Math.max(0,Math.round(100*(time-start)/Math.max(1,end-start))))};
 }
 const positions=checkpoint.position?[checkpoint.position]:[];
 return {positions,working:!!checkpoint.pendingOrder,finished:checkpoint.index===checkpoint.barCount-1&&!checkpoint.position&&!checkpoint.pendingOrder,
  time:checkpoint.time as number,progress:Math.round(100*checkpoint.index/Math.max(1,checkpoint.barCount-1))};
}
function singleInstrument(checkpoint:Json|null){return checkpoint?.version===1?checkpoint.marketKey.split('::')[0]:null;}
function commitSnapshot(db:Db,row:Row,checkpoint:Json,trades:Json[]){
 const insert=db.prepare('INSERT OR IGNORE INTO replay_session_trades(session_id,trade_id,trade_json) VALUES(?,?,?)');
 for(const t of trades)insert.run(row.id,t.id,JSON.stringify(t));
 const updated=db.prepare('UPDATE replay_sessions SET checkpoint_json=?, revision=revision+1, updated_at=? WHERE id=? AND user_id=? AND revision=?')
  .run(JSON.stringify(checkpoint),new Date().toISOString(),row.id,row.user_id,row.revision);
 if(updated.changes!==1)throw Error('Replay revision changed during transaction.');
}

function view(db: Db, row: Row, full = false) {
  const checkpoint = row.checkpoint_json ? JSON.parse(row.checkpoint_json) : null;
  const trades = allTrades(db, row.id);
  const outcomes=calculateTradeStats(trades);
  const execution=executionSummary(checkpoint);
  const realized = trades.reduce((sum,t) => sum + t.pnl, 0) + execution.positions.reduce((sum,p)=>sum+p.realizedPnl,0);
  const m=membership(db,row);
  const sealed=m.sequence<m.sessionCount;
  const finished=execution.finished;
  const failed=checkpoint?.capitalFailureClock!=null;
  const depleted=!execution.positions.length && (failed||Math.round(row.starting_balance_cents+realized*100)<=0);
  const prop=propLink(db,row.user_id,m.accountId);
  return { id: row.id, accountId:m.accountId, accountName:m.accountName, accountStartingBalance:m.accountStartingBalanceCents/100,
    requiredMarkets:m.requiredMarketsJson?JSON.parse(m.requiredMarketsJson):null,
    mask:m.maskVersion===1?{version:1,hideDates:!!m.hideDates,shiftPrices:!!m.shiftPrices,...(prop&&m.monthPoolJson?{seed:prop.journeyId+'|'+poolMonthOf(JSON.parse(m.monthPoolJson),row.start_time),dayStart:poolMonthOf(JSON.parse(m.monthPoolJson),row.start_time)}:{})}:null,
    mode:m.mode,developmentTest:m.mode==='practice'&&JSON.parse(m.monthPoolJson||'[]').length===3,sequence:m.sequence,sessionCount:m.sessionCount,sealed,accountStatus:depleted?'depleted':failed?'liquidating':'active',
    canContinue:m.mode==='practice' && !sealed && finished && !depleted && !failed && Math.round(row.starting_balance_cents+realized*100)>0 && (!prop||prop.status==='active'),
    prop:prop?{...prop,...propPeriods(db,row.user_id,m.accountId,row),...(full?{history:propHistory(db,row.user_id,m.accountId,row.id)}:{})}:null,
    lastReplayTime:execution.time===null?null:new Date(execution.time*1000).toISOString(),
    name: row.name, description: row.description, startTime: row.start_time, endTime: row.end_time,
    startingBalance: row.starting_balance_cents / 100, revision: row.revision, createdAt: row.created_at, updatedAt: row.updated_at,
    realizedPnl: realized, balance: row.starting_balance_cents / 100 + realized, tradeCount: trades.length,
    winRate:outcomes.winRate,winningTradeCount:outcomes.wins,decisiveTradeCount:outcomes.wins+outcomes.losses,
    progress: execution.progress,
    status: sealed || finished || depleted ? 'completed' : 'in_progress',
    ...(full ? { checkpoint, trades } : {}) };
}
export function listReplaySessions(db: Db, owner: string) {
  return (db.prepare('SELECT * FROM replay_sessions WHERE user_id=? ORDER BY updated_at DESC').all(owner) as Row[]).map(row => view(db,row));
}
export function getReplaySession(db: Db, owner: string, session: string) {
  const row = rowFor(db,owner,session);
  if(!row)return null;
  const detail=view(db,row,true);
  // Only preceding, sealed sessions belong to this replay's historical view.
  // Never send other accounts or the selected session's trades a second time.
  const priorSessions=accountRows(db,owner,detail.accountId).slice(0,detail.sequence-1).map(previous=>({
    id:previous.id,
    instrument:singleInstrument(previous.checkpoint_json?JSON.parse(previous.checkpoint_json):null),
    trades:allTrades(db,previous.id),
  }));
  // A new practice month gets a configuration seed from the immediately
  // preceding sealed month, never an execution checkpoint or old source data.
  let priorSetup=null;
  let strategyRef=detail.checkpoint?.strategyChecklist??null;
  if(detail.mode==='practice'&&!detail.checkpoint&&(detail.sequence>1||previousJourneySession(db,owner,detail.accountId))){
    // A journey's next account continues from the previous account's last month.
    const previous=detail.sequence>1?accountRows(db,owner,detail.accountId)[detail.sequence-2]:previousJourneySession(db,owner,detail.accountId);
    const c=previous?.checkpoint_json?JSON.parse(previous.checkpoint_json):null;
    // A journey account that continues inside the same month keeps the
    // previous account's drawings, by market (chart symbols are per session).
    const pool=JSON.parse(membership(db,rowFor(db,owner,detail.id)!).monthPoolJson||'[]') as PracticeMonth[];
    const continuesMonth=detail.sequence===1&&!!previous&&!!c&&pool.length>0&&poolMonthOf(pool,previous.start_time)===poolMonthOf(pool,detail.startTime);
    if(c){
      strategyRef=c.strategyChecklist??null;
      const l=c.layout;
      // Whitelist visual configuration. Do not transfer drawings, alerts,
      // historical viewport coordinates, orders, positions or source hashes.
      const cells=(Array.isArray(l?.cells)?l.cells:[]).slice(0,4).map((cell:Json)=>{
        const chart=cell.chart;
        const marketKey=l.rrMultiSymbol?l.rrContextSources?.[cell.symbol]?.marketKey??([2,3].includes(c.version)?null:c.marketKey):[2,3].includes(c.version)?null:c.marketKey;
        const indicators=Array.isArray(chart?.indicators)?chart.indicators.filter((i:Json)=>record(i)&&!(/anchor/i.test(String(i.id)))&&!Object.keys(i.params??{}).some(k=>/anchor|timestamp|date|startTime|endTime/i.test(k))):[];
        return {marketKey,timeframe:cell.timeframe,scaleMode:cell.scaleMode,invertScale:cell.invertScale,settings:cell.settings,
          ...(typeof cell.indicatorLegendCollapsed==='boolean'?{indicatorLegendCollapsed:cell.indicatorLegendCollapsed}:{}),
          chart:chart?{version:chart.version,chartType:chart.chartType,chartTypeOptions:chart.chartTypeOptions,overrides:chart.overrides,locale:chart.locale,indicators,drawings:[],orders:[],positions:[],alerts:[]}:null};
      });
      const drawingsByMarket:Record<string,Json[]>={};
      if(continuesMonth&&l?.rrMultiSymbol){
        for(const [symbol,list] of Object.entries((l.rrDrawings??{}) as Record<string,unknown>)){
          const key=l.rrContextSources?.[symbol]?.marketKey;
          if(typeof key==='string'&&Array.isArray(list))drawingsByMarket[key]=list as Json[];
        }
        for(const cell of Array.isArray(l.cells)?l.cells:[]){
          const key=l.rrContextSources?.[cell.symbol]?.marketKey;
          if(typeof key==='string'&&!drawingsByMarket[key]&&Array.isArray(cell.chart?.drawings))drawingsByMarket[key]=cell.chart.drawings;
        }
      }
      priorSetup={...(Object.keys(drawingsByMarket).length?{drawingsByMarket}:{}),marketKey:[2,3].includes(c.version)?null:c.marketKey,speed:c.speed,speedMode:c.speedMode,timeframe:[2,3].includes(c.version)?null:c.timeframe,quantity:c.quantity,quantityPresets:c.quantityPresets,
        ...([2,3].includes(c.version)?{executionVersion:c.version}:{}),
        layout:l?.kind==='grid'&&cells.length?{v:1,kind:'grid',layout:l.layout,active:l.active,sync:l.sync,cells}:null};
    }
  }
  const strategyPolicy=strategyRef?.policy??'fixed';
  const execution=executionSummary(detail.checkpoint??null);
  const safeBoundary=detail.status!=='completed'&&!execution.positions.length&&!execution.working;
  const selectedStrategy=strategyRef?(safeBoundary?resolveStrategyPolicy(db,owner,strategyRef.strategyId,strategyRef.version,strategyPolicy):getPublishedStrategy(db,owner,strategyRef.strategyId,strategyRef.version)):null;
  const strategyVersionChanged=!!selectedStrategy&&selectedStrategy.version!==strategyRef?.version;
  return {...detail,priorSessions,priorSetup,selectedStrategy,strategyPolicy,strategyVersionChanged,strategyPreviousVersion:strategyVersionChanged?strategyRef.version:null,strategySelectionUnavailable:!!strategyRef&&!selectedStrategy,riskProfile:readRiskAssignment(db,owner,detail.accountId),riskHistory:readRiskHistory(db,session)};
}
// Read-only analytics projection. The replay trade's recorded P/L is authoritative,
// especially after partial exits. Never insert these records into real trades.
export function replayAnalytics(db: Db, owner: string) {
  return db.transaction(() => {
    // Account discovery includes both replay modes, even before any trades.
    // Historical-date trades stay separate from the virtual-period projection.
    // Practice chronology is the immutable session sequence plus source trading day.
    const rows=db.prepare('SELECT * FROM replay_sessions WHERE user_id=? ORDER BY updated_at DESC').all(owner) as Row[];
    const entries=rows.map(row=>view(db,row,true));
    const summaries=entries.map(({checkpoint,trades,...summary})=>summary);
    const evidence=new Map(entries.map(e=>[e.id,e]));
    const membersByAccount=new Map<string,typeof entries>();
    for(const entry of entries){const members=membersByAccount.get(entry.accountId)??[];members.push(entry);membersByAccount.set(entry.accountId,members);}
    const accounts=summaries.filter(s=>!s.sealed).map(latest=>{
      const members=membersByAccount.get(latest.accountId)??[];
      const trades=members.flatMap(s=>s.trades??[]);
      const outcomes=calculateTradeStats(trades);
      return {...latest,id:latest.accountId,name:latest.accountName,periodName:latest.name,key:'replay::'+latest.accountId,provider:'replay',currencyCode:'USD',
        startingBalance:latest.accountStartingBalance,realizedPnl:latest.balance-latest.accountStartingBalance,
        tradeCount:trades.length,winRate:outcomes.winRate,winningTradeCount:outcomes.wins,decisiveTradeCount:outcomes.wins+outcomes.losses};
    });
    const classicIds=new Set(summaries.filter(s=>s.mode==='backtest').map(s=>s.id));
    const trades=rows.filter(row=>classicIds.has(row.id)).flatMap(row=>{
      const entry=evidence.get(row.id)!;
      const checkpoint=entry.checkpoint;
      const m=entry;
      return (entry.trades??[]).map((t,index)=>({
        _id:'replay::'+row.id+'::'+t.id,domain:'backtesting',replaySessionId:row.id,replayTradeId:t.id,
        replayAccountId:m.accountId,account:m.accountName,ticker:[2,3].includes(checkpoint.version)?t.instrument:checkpoint.marketKey.split('::')[0],direction:t.direction,
        quantity:t.direction==='short'?-t.quantity:t.quantity,enterPrice:t.entryPrice,exitPrice:t.exitPrice,
        enterTime:new Date(t.entryTime*1000).toISOString(),exitTime:new Date(t.exitTime*1000).toISOString(),
        manualPL:t.pnl,grossPL:t.pnl,netPL:t.pnl,fees:0,currencyCode:'USD',
        rMultiple:t.rMultiple??null,fills:t.fills,
        ...([2,3].includes(checkpoint.version)&&Number.isFinite(t.revealedAt)?{revealedAt:t.revealedAt,replayOrder:index}:{}),
      }));
    });
    const practicePeriods=summaries.filter(s=>s.mode==='practice').sort((a,b)=>a.accountId.localeCompare(b.accountId)||a.sequence-b.sequence).map(s=>{
      const entry=evidence.get(s.id)!;
      const cp=entry.checkpoint;
      // Only analytics evidence, not the full (potentially large) chart checkpoint.
      return {id:s.id,accountId:s.accountId,sequence:s.sequence,name:s.name,startTime:s.startTime,endTime:s.endTime,
        lastReplayTime:s.lastReplayTime,startingBalance:s.startingBalance,balance:s.balance,realizedPnl:s.realizedPnl,
        status:s.status,progress:s.progress,instrument:singleInstrument(cp??null),
        position:cp?.position??null,...([2,3].includes(cp?.version)?{executionVersion:cp.version,executionIntervals:Object.fromEntries(cp.cursor.sources.map((source:Json)=>[source.key,source.intervalSeconds])),positions:executionSummary(cp).positions}:{}),trades:entry.trades??[]};
    });
    // A prop journey is also offered as one virtual account: its Combines and
    // XFAs in journey order, renumbered as consecutive periods.
    const journeys=db.prepare('SELECT id,name FROM prop_journeys WHERE user_id=? ORDER BY created_at').all(owner) as {id:string;name:string}[];
    for(const j of journeys){
      const ids=(db.prepare('SELECT account_id FROM prop_accounts WHERE journey_id=? ORDER BY started_at,rowid').all(j.id) as {account_id:string}[]).map(r=>r.account_id);
      const periods=ids.flatMap(id=>practicePeriods.filter(p=>p.accountId===id));
      const members=ids.map(id=>accounts.find(a=>a.id===id)).filter(Boolean) as Json[];
      // Mark each Combine and XFA, so the account switcher shows them inside their journey.
      members.forEach((m,i)=>{m.propJourneyId=j.id;m.propOrder=i;});
      if(!periods.length||!members.length)continue;
      const id='journey:'+j.id,all=ids.flatMap(a=>(membersByAccount.get(a)??[]).flatMap(s=>s.trades??[]));
      const outcomes=calculateTradeStats(all),last=members.at(-1)!;
      accounts.push({...last,propJourneyId:undefined,propOrder:undefined,id,accountId:id,name:j.name+' · journey',accountName:j.name+' · journey',key:'replay::'+id,journeyId:j.id,
        startingBalance:members[0].startingBalance,realizedPnl:members.reduce((n,a)=>n+a.realizedPnl,0),
        tradeCount:all.length,winRate:outcomes.winRate,winningTradeCount:outcomes.wins,decisiveTradeCount:outcomes.wins+outcomes.losses} as any);
      periods.forEach((p,i)=>practicePeriods.push({...p,accountId:id,sequence:i+1}));
    }
    return {accounts,trades,...(practicePeriods.length?{practicePeriods}:{})};
  })();
}
export function practiceAvailability(db: Db, owner: string) {
  const {availableMonths,testMonths,imported,choices,automatic}=practiceMarketChoices(db,owner);
  return {availableMonths,requiredMonths:PRACTICE_POOL_SIZE,ready:choices.length>0,testMonths,testReady:testMonths>=3,
    importedMarkets:imported,marketChoices:choices.map(c=>({instruments:c.instruments,commonMonths:c.months.length})),automaticMarkets:automatic?.instruments??null};
}
// continueFrom (prop journeys only, never from the API): open the new
// account on the previous journey account's timeline instead of a random month.
export function createReplaySession(db: Db, owner: string, input: unknown, continueFrom: string | null = null) {
  if (!record(input) || typeof input.name !== 'string' || !input.name.trim() || input.name.length > 120
    || (input.description != null && (typeof input.description !== 'string' || input.description.length > 2000))
    || (input.accountId == null && (!number(input.startingBalance) || input.startingBalance < .01 || input.startingBalance > 1e9))
    || (input.accountId != null && (typeof input.accountId !== 'string' || typeof input.previousSessionId !== 'string' || !integer(input.previousRevision)))
    || (input.accountName != null && (typeof input.accountName !== 'string' || !input.accountName.trim() || input.accountName.length>120))
    || (input.developmentTest!=null && typeof input.developmentTest!=='boolean')
    || (input.developmentTest===true && (input.accountId!=null || input.mode!=='practice'))
    || (input.requiredMarkets!=null && (input.accountId!=null || input.mode!=='practice' || input.developmentTest===true || !Array.isArray(input.requiredMarkets) || !input.requiredMarkets.length || input.requiredMarkets.length>6 || !input.requiredMarkets.every((i:unknown)=>typeof i==='string') || new Set(input.requiredMarkets).size!==input.requiredMarkets.length))
    || (input.mask!=null && (input.accountId!=null || input.mode!=='practice' || !record(input.mask) || input.mask.version!==1 || typeof input.mask.hideDates!=='boolean' || typeof input.mask.shiftPrices!=='boolean'))
    || (input.mode != null && !['backtest','practice'].includes(input.mode))) return null;
  const session = randomUUID(), now = new Date().toISOString();
  return db.transaction(()=>{
    let accountId=session,sequence=1,cents=0;
    let monthlyCharge:{journeyId:string;price:number;left:number;attempt:number}|null=null;
    const mode=input.accountId!=null?'practice':(input.mode??'backtest');
    let monthPool:PracticeMonth[]|null=null;
    let range:PracticeMonth|null=null;
    let requiredMarkets:string[]|null=null;
    if(input.accountId!=null){
      accountId=input.accountId;
      const members=accountRows(db,owner,accountId),previous=members[members.length-1];
      if(!previous || previous.id!==input.previousSessionId || previous.revision!==input.previousRevision)return null;
      const summary=view(db,previous);
      if(!summary.canContinue || (input.mode!=null&&input.mode!=='practice') || input.startTime!=null || input.endTime!=null)return null;
      const previousMembership=membership(db,previous);
      requiredMarkets=previousMembership.requiredMarketsJson?JSON.parse(previousMembership.requiredMarketsJson):null;
      const stored=previousMembership.monthPoolJson;
      if(!stored)return null;
      monthPool=JSON.parse(stored) as PracticeMonth[];
      range=pickPracticeMonth(monthPool,journeyMonthHistory(db,owner,accountId,monthPool,members.map(row=>row.start_time)));
      if(!range)return null;
      cents=Math.round(summary.balance*100);sequence=members.length+1;
      // A prop Combine on a monthly price pays each new virtual month from
      // its journey budget; without enough budget it cannot continue.
      monthlyCharge=propMonthlyCharge(db,owner,accountId);
      if(monthlyCharge&&monthlyCharge.left<monthlyCharge.price)return null;
    }else{
      cents=Math.round(input.startingBalance*100);
      if(mode==='practice'&&continueFrom){
        if(input.startTime!=null||input.endTime!=null)return null;
        const timeline=journeyTimeline(db,owner,continueFrom);
        if(!timeline)return null;
        ({monthPool,requiredMarkets,range}=timeline);
      }else if(mode==='practice'){
        if(input.startTime!=null||input.endTime!=null)return null;
        const test=input.developmentTest===true;
        const required=test?3:PRACTICE_POOL_SIZE;
        if(test)monthPool=availablePracticeMonths(db,owner,true).slice(0,required);
        else{
          const options=practiceMarketChoices(db,owner);
          const requested=input.requiredMarkets?.slice().sort().join(',');
          const choice=requested?options.choices.find(c=>c.instruments.join(',')===requested):options.automatic;
          if(!choice)return null;
          requiredMarkets=choice.instruments;monthPool=choice.months.slice(0,required);
        }
        if(monthPool.length!==required)return null;
        range=pickPracticeMonth(monthPool,[]);
      }else{
        if(typeof input.startTime!=='string'||typeof input.endTime!=='string')return null;
        const start=Date.parse(input.startTime),end=Date.parse(input.endTime);
        if(!number(start)||!number(end)||end<=start)return null;
        range={startTime:new Date(start).toISOString(),endTime:new Date(end).toISOString()};
      }
    }
    if(!range)return null;
    const requestedRisk=input.accountId==null&&input.riskProfile!=null?input.riskProfile:null;
    if(input.accountId!=null&&input.riskProfile!=null)return null;
    const chosenRisk=requestedRisk==null?null:record(requestedRisk)?findRiskProfile(db,owner,requestedRisk.id,requestedRisk.version):null;
    if(requestedRisk!=null&&!chosenRisk)return null;
    // If any part of the fixed pool was removed, do not reroll the selected
    // month or seal the previous session. Restore the original data instead.
    const testPool=mode==='practice'&&monthPool?.length===3;
    const coverage=replayCoverage(db,owner);
    if(mode==='practice' && !monthPool?.every(m=>coverageIncludes(coverage,m,requiredMarkets??(testPool?['MNQ']:[]))))return null;
    if(!replayRangeCovered(db,owner,range,testPool))return null;
    if(input.accountId==null){
      db.prepare('INSERT INTO replay_accounts(id,user_id,name,starting_balance_cents,created_at) VALUES(?,?,?,?,?)')
        .run(accountId,owner,(input.accountName??input.name).trim(),cents,now);
      db.prepare('INSERT INTO replay_account_modes(account_id,mode,month_pool_json) VALUES(?,?,?)')
        .run(accountId,mode,monthPool?JSON.stringify(monthPool):null);
      if(requiredMarkets)db.prepare('INSERT INTO replay_practice_markets(account_id,instruments_json) VALUES(?,?)').run(accountId,JSON.stringify(requiredMarkets));
      if(mode==='practice'&&input.mask&&(input.mask.hideDates||input.mask.shiftPrices))db.prepare('INSERT INTO replay_practice_mask(account_id,version,hide_dates,shift_prices) VALUES(?,?,?,?)').run(accountId,1,Number(input.mask.hideDates),Number(input.mask.shiftPrices));
    }else{
      // Invalidate stale clients only after the next period has been validated.
      db.prepare('UPDATE replay_sessions SET revision=revision+1 WHERE id=? AND user_id=?').run(input.previousSessionId,owner);
    }
    const sessionName=mode==='practice'?'Year '+(Math.floor((sequence-1)/12)+1)+' · '+new Date(Date.UTC(2000,(sequence-1)%12,1)).toLocaleString('en',{month:'long',timeZone:'UTC'}):input.name.trim();
    db.prepare(`INSERT INTO replay_sessions (id,user_id,name,description,start_time,end_time,starting_balance_cents,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(session,owner,sessionName,String(input.description ?? '').trim(),range.startTime,range.endTime,cents,now,now);
    db.prepare('INSERT INTO replay_account_sessions(account_id,session_id,sequence) VALUES(?,?,?)').run(accountId,session,sequence);
    if(monthlyCharge&&monthlyCharge.price>0)db.prepare("INSERT INTO prop_ledger(journey_id,account_id,kind,amount_cents,note,created_at) VALUES(?,?,'subscription',?,?,?)")
      .run(monthlyCharge.journeyId,accountId,-monthlyCharge.price,'Combine '+monthlyCharge.attempt+', month '+sequence,now);
    const inheritedRisk=chosenRisk??readRiskAssignment(db,owner,accountId);
    if(inheritedRisk.id!=='unrestricted')recordRiskAssignment(db,accountId,session,inheritedRisk,null,0);
    return getReplaySession(db,owner,session);
  })();
}
// Change a personal profile only at a saved, flat execution boundary.
export function assignReplayRisk(db:Db,owner:string,session:string,input:unknown){
 if(!record(input)||!integer(input.revision)||!record(input.profile))return {error:'Invalid risk assignment.',status:400} as const;
 return db.transaction(()=>{
  const row=rowFor(db,owner,session);
  if(!row)return {error:'Session not found.',status:404} as const;
  if(row.revision!==input.revision)return {error:'Session changed on another device. Reopen it before assigning risk.',status:409} as const;
  const detail=view(db,row,true);
  const execution=executionSummary(detail.checkpoint??null);
  if(detail.sealed||detail.status==='completed'||detail.accountStatus==='depleted'||execution.positions.length||execution.working)return {error:'Choose a risk profile in an active session while flat and without working orders.',status:409} as const;
  const profile=findRiskProfile(db,owner,input.profile.id,input.profile.version);
  if(!profile)return {error:'Risk profile version unavailable.',status:400} as const;
  const current=readRiskAssignment(db,owner,detail.accountId);
  if(current.id===profile.id&&current.version===profile.version)return {profile,revision:row.revision};
  recordRiskAssignment(db,detail.accountId,session,profile,[2,3].includes(detail.checkpoint?.version)?detail.checkpoint.cursor.clock-1:detail.checkpoint?.time??null,detail.tradeCount);
  db.prepare('UPDATE replay_sessions SET revision=revision+1,updated_at=? WHERE id=? AND user_id=?').run(new Date().toISOString(),session,owner);
  return {profile,revision:row.revision+1};
 })();
}
// Validate optional append-only risk evidence independently of trading history.
const riskDayFormatter=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
function riskTradingDay(time:number){
 if(!Number.isFinite(new Date(time*1000).getTime()))return null;
 const p=Object.fromEntries(riskDayFormatter.formatToParts(new Date(time*1000)).map(part=>[part.type,part.value]));
 return new Date(Date.UTC(+p.year,+p.month-1,+p.day+(+p.hour>=18?1:0))).toISOString().slice(0,10);
}
function validRiskEvents(db:Db,row:Row,accountId:string,c:Json,prior:Json|null,restart:boolean,tradeCount:number,previousTradeCount:number){
 const old=prior?.riskEvents??[],next=c.riskEvents??[];
 if(!Array.isArray(old)||!Array.isArray(next)||next.length>20000)return false;
 if(restart)return next.length===0;
 if(next.length<old.length||old.some((e:unknown,i:number)=>JSON.stringify(e)!==JSON.stringify(next[i])))return false;
 if(next.length===old.length)return true;
 const history=readRiskHistory(db,row.id);
 const current=readRiskAssignment(db,row.user_id,accountId);
 const currentKey=current.id+':'+current.version;
 const assignment=history.at(-1);
 // Classic backtests may seek backward before any execution evidence exists.
 // Assignment history remains ordered by mutation, not by the pre-trade cursor.
 const assignedAt=assignment&&assignment.tradeCount>0?assignment.time:null;
 const previousTime=prior&&[2,3].includes(prior.version)?prior.cursor.clock-1:old.length||previousTradeCount||prior?.position||prior?.pendingOrder?prior?.time:null;
 const time=[2,3].includes(c.version)?c.cursor.clock-1:c.time;
 const known=new Map<string,RiskProfile>(history.map(h=>[h.profile.id+':'+h.profile.version,h.profile]));
 const seen=new Set<string>();
 let lastTime=-Infinity,lastCount=0;
 for(let i=0;i<next.length;i++){
  const e=next[i];
  if(!record(e)||!['trigger','override'].includes(e.kind)||typeof e.profileKey!=='string'||!RULE_IDS.includes(e.rule)||typeof e.day!=='string'||!integer(e.time)||e.time>time||e.time*1000<Date.parse(row.start_time)||riskTradingDay(e.time)!==e.day||!integer(e.tradeCount)||e.tradeCount<lastCount||e.tradeCount>tradeCount||e.time<lastTime||(e.positionId!==null&&!id(e.positionId)))return false;
  if(i>=old.length&&(e.profileKey!==currentKey||e.time<(previousTime??-Infinity)||e.time<(assignedAt??-Infinity)))return false;
  lastTime=e.time;lastCount=e.tradeCount;
  const p=known.get(e.profileKey),rule=p?.rules?.[e.rule as keyof RiskProfile['rules']];
  if(!rule||rule.mode==='off')return false;
  const key=e.profileKey+'|'+e.day+'|'+e.rule;
  if(seen.has(key+'|'+e.kind))return false;
  if(e.kind==='trigger'&&(!number(e.value)||e.value<0||!number(e.limit)||e.limit<=0||Math.round(e.value*100)<Math.round(e.limit*100)||(rule.unit!=='percent'&&e.limit!==rule.value)||(rule.unit==='count'&&!integer(e.value))))return false;
  if(e.kind==='override'&&(rule.mode!=='lock'||!seen.has(key+'|trigger')||typeof e.reason!=='string'||e.reason.length>500))return false;
  seen.add(key+'|'+e.kind);
 }
 return true;
}
// Metadata mutations are explicit and revision checked, like checkpoint resets.
// A stale list on another device must not delete newly saved executions.
export function renameReplaySession(db: Db, owner: string, session: string, input: unknown) {
  if (!record(input) || !integer(input.revision) || input.revision < 0 ||
      typeof input.name !== 'string' || !input.name.trim() || input.name.length > 120)
    return {error:'Enter a valid session name.',status:400} as const;
  const name = input.name.trim();
  return db.transaction(() => {
    const row = rowFor(db,owner,session);
    if (!row) return {error:'Session not found.',status:404} as const;
    if (row.revision !== input.revision) return {error:'Session changed on another device. Refresh the session list and try again.',status:409} as const;
    if (row.name !== name) {
      const m=membership(db,row);
      if(m.mode==='practice')return {error:'Virtual month names are generated from the practice calendar.',status:400} as const;
      db.prepare('UPDATE replay_sessions SET name=?, revision=revision+1, updated_at=? WHERE id=? AND user_id=?')
        .run(name,new Date().toISOString(),session,owner);
      // Preserve legacy single-session rename behavior; named multi-session accounts remain independent.
      if(m.sessionCount===1 && m.accountName===row.name)db.prepare('UPDATE replay_accounts SET name=? WHERE id=? AND user_id=?').run(name,m.accountId,owner);
    }
    return {session:view(db,rowFor(db,owner,session)!)};
  })();
}
export function deleteReplaySession(db: Db, owner: string, session: string, input: unknown) {
  if (!record(input) || !integer(input.revision) || input.revision < 0)
    return {error:'Invalid session revision.',status:400} as const;
  return db.transaction(() => {
    const row = rowFor(db,owner,session);
    if (!row) return {error:'Session not found.',status:404} as const;
    if (row.revision !== input.revision) return {error:'Session changed on another device. Refresh the session list and try again.',status:409} as const;
    const m=membership(db,row);
    if(m.mode==='practice'&&m.sessionCount>1)return {error:'Practice months cannot be removed individually. Delete the entire account if you want to start over.',status:409} as const;
    if(m.sequence<m.sessionCount)return {error:'Earlier sessions cannot be deleted because later sessions depend on their balance.',status:409} as const;
    db.prepare('DELETE FROM replay_sessions WHERE id=? AND user_id=?').run(session,owner);
    if(m.sessionCount===1)db.prepare('DELETE FROM replay_accounts WHERE id=? AND user_id=?').run(m.accountId,owner);
    else {
      const remaining=accountRows(db,owner,m.accountId),previous=remaining[remaining.length-1];
      // Reopen the previous checkpoint, invalidating stale clients.
      db.prepare('UPDATE replay_sessions SET revision=revision+1 WHERE id=? AND user_id=?').run(previous.id,owner);
    }
    return {deleted:true as const};
  })();
}
// Delete a complete practice account atomically; every member revision must
// still match the confirmation snapshot, including newly appended sessions.
export function deleteReplayAccount(db:Db,owner:string,accountId:string,input:unknown){
  if(!record(input)||!Array.isArray(input.sessions)||!input.sessions.length||
    !input.sessions.every((x:unknown)=>record(x)&&typeof x.id==='string'&&integer(x.revision)&&x.revision>=0))
    return {error:'Invalid account deletion snapshot.',status:400} as const;
  return db.transaction(()=>{
    const rows=accountRows(db,owner,accountId);
    if(!rows.length)return {error:'Virtual account not found.',status:404} as const;
    const revisions=new Map(input.sessions.map((x:Json)=>[x.id,x.revision]));
    if(rows.length!==input.sessions.length||revisions.size!==rows.length||rows.some(row=>revisions.get(row.id)!==row.revision))
      return {error:'Account changed on another device. Refresh and confirm again.',status:409} as const;
    for(const row of rows)db.prepare('DELETE FROM replay_sessions WHERE id=? AND user_id=?').run(row.id,owner);
    db.prepare('DELETE FROM replay_accounts WHERE id=? AND user_id=?').run(accountId,owner);
    return {deleted:true as const};
  })();
}
// Delete a whole prop journey: every Combine and XFA with its months, trades
// and drawings, then the journey with its budget, fees and payouts.
export function deletePropJourney(db:Db,owner:string,journeyId:string){
  return db.transaction(()=>{
    const journey=db.prepare('SELECT id FROM prop_journeys WHERE id=? AND user_id=?').get(journeyId,owner);
    if(!journey)return {error:'Journey not found.',status:404} as const;
    const accounts=(db.prepare('SELECT account_id FROM prop_accounts WHERE journey_id=?').all(journeyId) as {account_id:string}[]).map(r=>r.account_id);
    for(const accountId of accounts){
      for(const row of accountRows(db,owner,accountId))db.prepare('DELETE FROM replay_sessions WHERE id=? AND user_id=?').run(row.id,owner);
      db.prepare('DELETE FROM replay_accounts WHERE id=? AND user_id=?').run(accountId,owner);
    }
    db.prepare('DELETE FROM prop_journeys WHERE id=? AND user_id=?').run(journeyId,owner);
    return {deleted:true as const,accounts:accounts.length};
  })();
}
export function saveReplaySession(db: Db, owner: string, session: string, input: unknown) {
  if (!record(input) || !integer(input.revision) || !record(input.checkpoint) || !Array.isArray(input.trades)) return { error:'Invalid checkpoint.', status:400 } as const;
  const c = input.checkpoint, trades = input.trades;
  if (c.version !== 1 || (c.sourceMode!=null&&c.sourceMode!=='paged-v1') || typeof c.marketKey !== 'string' || c.marketKey.length > 200 || typeof c.timeframe !== 'string'
    || typeof c.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(c.fingerprint)
    || !integer(c.index) || c.index < 0 || !integer(c.barCount) || c.barCount < 2 || c.index >= c.barCount || !integer(c.time)
    || !integer(c.orderSequence) || c.orderSequence < 0 || !qty(c.quantity)
    || !Array.isArray(c.quantityPresets) || c.quantityPresets.length !== 5 || !c.quantityPresets.every(presetQty)
    || !(c.speedMode === 'time' ? integer(c.speed) && c.speed>=1 && c.speed<=1200 : c.speedMode == null && [.25,.5,1,2,5,10,20].includes(c.speed)) || !type(c.orderType) || typeof c.orderPrice !== 'string' || c.orderPrice.length > 80
    || (c.position != null && !position(c.position)) || (c.pendingOrder != null && !pending(c.pendingOrder))
    || !record(c.layout) || c.layout.kind !== 'grid' || c.layout.v !== 1 || !Array.isArray(c.layout.cells) || c.layout.cells.length > 4
    || trades.length > 20000 || !trades.every(trade) || new Set(trades.map(t=>t.id)).size !== trades.length
    || (JSON.stringify({...input,drawingSnapshots:undefined}).length > MAX_CHECKPOINT || JSON.stringify(input).length > MAX_CHECKPOINT+262144)) return {error:'Invalid or oversized checkpoint.',status:400} as const;
  return db.transaction(() => {
    const row = rowFor(db,owner,session);
    if (!row) return {error:'Session not found.',status:404} as const;
    if (row.revision !== input.revision) return {error:'Session changed on another device. Reopen it before saving again.',status:409} as const;
    const m=membership(db,row);
    if(m.sequence<m.sessionCount)return {error:'This session is sealed because the account continued in a later session.',status:409} as const;
    if((m.maskVersion??null)!==(c.maskVersion??null))return {error:'Practice masking version does not match this account. Reopen in a compatible RR Metrics version.',status:409} as const;
    if (c.time * 1000 < Date.parse(row.start_time) || c.time * 1000 > Date.parse(row.end_time)) return {error:'Replay time is outside this session.',status:400} as const;
    if(m.mode==='practice' && JSON.parse(m.monthPoolJson||'[]').length===3 && !c.marketKey.startsWith('MNQ::'))return {error:'Development test accounts use MNQ only.',status:400} as const;
    const prior = row.checkpoint_json ? JSON.parse(row.checkpoint_json) : null;
    if(prior&&prior.version!==1)return {error:'Reopen this session in its compatible execution workspace.',status:409} as const;
    if(!prior&&m.mode==='practice'&&m.sequence>1){
      const previous=accountRows(db,owner,m.accountId)[m.sequence-2];
      if(previous?.checkpoint_json&&[2,3].includes(JSON.parse(previous.checkpoint_json).version))return {error:'Continue this account in its compatible multi-market workspace.',status:409} as const;
    }
    if (prior && (prior.sourceMode !== c.sourceMode || prior.marketKey !== c.marketKey || prior.timeframe !== c.timeframe || prior.fingerprint !== c.fingerprint || prior.barCount !== c.barCount)) return {error:'Session historical source changed.',status:409} as const;
    if(prior && ((c.index===prior.index && c.time!==prior.time)||(c.index>prior.index && c.time<=prior.time)||(c.index<prior.index && c.time>=prior.time)))return {error:'Replay checkpoint time does not match its progress.',status:409} as const;
    // Reset is an explicit, revision-checked destructive operation, never a normal autosave.
    const restart = input.restart === true;
    if(m.mode==='practice' && (restart || (prior && c.index<prior.index)))return {error:'Virtual practice cannot restart or rewind.',status:409} as const;
    const completed=prior && prior.index===prior.barCount-1 && !prior.position && !prior.pendingOrder;
    if(completed && (restart || c.index!==prior.index || c.position || c.pendingOrder || trades.length!==allTrades(db,session).length))return {error:'Completed replay periods are read-only.',status:409} as const;
    if(c.index===c.barCount-1 && (c.position||c.pendingOrder))return {error:'Close positions and cancel orders at the end of the period.',status:400} as const;
    if (restart && (c.index !== 0 || c.position != null || c.pendingOrder != null || trades.length !== 0 || (prior && c.orderSequence < prior.orderSequence))) return {error:'Invalid restart checkpoint.',status:400} as const;
    const existing = allTrades(db,session);
    const incoming = new Map(trades.map(t=>[t.id,JSON.stringify(t)]));
    const depleted=!prior?.position && Math.round(row.starting_balance_cents+existing.reduce((sum,t)=>sum+t.pnl*100,0))<=0;
    if(depleted && (restart || c.position || c.pendingOrder || trades.length!==existing.length || c.index!==prior?.index))
      return {error:'Account capital exhausted. Review the saved session or create a new account.',status:409} as const;
    if (!restart && existing.some(t=>incoming.get(t.id)!==JSON.stringify(t))) return {error:'Saved trade history cannot be changed or removed.',status:409} as const;
    if (!restart && (existing.length || prior?.position || prior?.pendingOrder) && prior && c.index < prior.index) return {error:'Cannot rewind executed history.',status:409} as const;
    if(!validRiskEvents(db,row,m.accountId,c,prior,restart,trades.length,existing.length))return {error:'Invalid or changed personal risk history.',status:400} as const;
    if(!validStrategyCheckpoint(db,owner,c,prior,trades,existing,Date.parse(row.start_time)/1000,restart))return {error:'Invalid or changed strategy checklist evidence.',status:400} as const;
    if(!validManagementObservations(db,owner,c,prior,trades,existing,restart))return {error:'Invalid or changed trade management observations.',status:400} as const;
    if (restart) {
      // Reset is explicit; retain the currently assigned version, not discarded attempts.
      const currentRisk=readRiskAssignment(db,owner,m.accountId);
      db.prepare('DELETE FROM replay_risk_assignment_history WHERE session_id=?').run(session);
      if(currentRisk.id!=='unrestricted')recordRiskAssignment(db,m.accountId,session,currentRisk,c.time,0);
      db.prepare('DELETE FROM replay_concentration_observations WHERE session_id=?').run(session);
    db.prepare('DELETE FROM replay_drawing_snapshots WHERE session_id=?').run(session);
    db.prepare('DELETE FROM replay_submission_drawings WHERE session_id=?').run(session);
      db.prepare('DELETE FROM replay_session_trades WHERE session_id=?').run(session);
    }
    commitSnapshot(db,row,c,trades);
    const concentrationIgnored=restart?0:saveConcentrationEvidence(db,row,c,prior,trades,existing,input.concentrationObservations);
    const drawingSnapshotsIgnored=restart?0:saveReplayDrawingSnapshots(db,row.id,c,prior,executionSummary(prior).positions,executionSummary(c).positions,trades,existing,input.drawingSnapshots,Date.parse(row.start_time)/1000);
    return { revision: row.revision+1, ...(concentrationIgnored?{concentrationIgnored}:{}),...(drawingSnapshotsIgnored?{drawingSnapshotsIgnored}:{}) };
  })();
}


// Optional real-time observations belong to the actual position ID, not
// the active market or the order ID of a scale-in. Share both checkpoint paths.
function saveConcentrationEvidence(db:Db,row:Row,c:Json,prior:Json|null,trades:Json[],existing:Json[],raw:unknown){
 if(raw===undefined)return 0;
 const samples=Array.isArray(raw)?raw:[];
 let recordingEnabled=false;
 try{recordingEnabled=readConcentrationSettings(db,row.user_id).enabled;}catch{/* A broken optional preference must not block a trade save. */}
 if(!recordingEnabled||!Array.isArray(raw)||samples.length>2000)return samples.length||1;
 const existingIds=new Set(existing.map(t=>t.id));
 const newClosed=new Set(trades.filter(t=>!existingIds.has(t.id)).map(t=>t.id));
 const priorOpen=new Set(executionSummary(prior).positions.map(p=>p.id));
 const currentOpen=new Set(executionSummary(c).positions.map(p=>p.id));
 const insert=db.prepare(`INSERT OR IGNORE INTO replay_concentration_observations
   (session_id,trade_id,phase,active_ms,observed_at,cycles) VALUES(?,?,?,?,?,?)`);
 let ignored=0;
 for(const sampleRaw of samples){
  const sample=validateConcentrationObservation(sampleRaw);
  const isNewEntry=sample&&!priorOpen.has(sample.tradeId)&&(currentOpen.has(sample.tradeId)||newClosed.has(sample.tradeId));
  if(!sample||!(sample.phase==='entry'?isNewEntry:newClosed.has(sample.tradeId))){ignored++;continue;}
  insert.run(row.id,sample.tradeId,sample.phase,sample.activeMs,sample.observedAt,sample.cycles);
 }
 return ignored;
}

// Versioned transaction for finite and fixed-pool multi-market accounts.
// V3 is exercised internally until the queue-aware workspace and HTTP dispatch are ready.
const v2Fields=new Set(['version','cursor','orderSequence','capitalFailureClock','books','layout','speed','speedMode','quantity','quantityPresets','orderType','orderPrice','riskEvents','strategyChecklist','managementObservations','maskVersion']);
function v2Workspace(c:Json){
 return Object.keys(c).every(k=>v2Fields.has(k))&&c.speedMode==='time'&&integer(c.speed)&&c.speed>=1&&c.speed<=1200&&qty(c.quantity)
  &&Array.isArray(c.quantityPresets)&&c.quantityPresets.length===5&&c.quantityPresets.every(presetQty)&&type(c.orderType)
  &&typeof c.orderPrice==='string'&&c.orderPrice.length<=80&&record(c.layout)&&c.layout.v===1&&c.layout.kind==='grid'
  &&Array.isArray(c.layout.cells)&&c.layout.cells.length>=1&&c.layout.cells.length<=4;
}
// Validate saved risk evidence against the combined current snapshot. Like
// V1, this is a browser simulator, not independent market re-execution.
// An override must commit separately before any new exposure/clock advance.
function validV2RiskSnapshot(db:Db,row:Row,accountId:string,c:Json,prior:Json|null,trades:Json[],existing:Json[]){
 if(!validRiskEvents(db,row,accountId,c,prior,false,trades.length,existing.length))return false;
 const events=(c.riskEvents??[]) as Json[],old=(prior?.riskEvents??[]) as Json[];
 const profile=readRiskAssignment(db,row.user_id,accountId),key=profile.id+':'+profile.version;
 const books=c.books.map((b:Json,i:number)=>({...b,instrument:c.cursor.sources[i].instrument,intervalSeconds:c.cursor.sources[i].intervalSeconds})) as Json[];
 const executions=[...trades,...books.flatMap(b=>b.position?[b.position]:[])];
 const oldOpen=new Map<string,Json>((prior?.books??[]).flatMap((b:Json)=>b.position?[[b.position.id,b.position]]:[]));
 const savedIds=new Set(existing.map(t=>t.id)),allIds=new Set(executions.map(t=>t.id));
 const sources=new Map<string,Json>(c.cursor.sources.map((s:Json)=>[s.key,s]));
 const additions=events.slice(old.length);
 if(additions.some(e=>e.positionId!==null&&!allIds.has(e.positionId)))return false;
 const newlyOverridden=additions.some(e=>e.kind==='override');
 if(newlyOverridden&&(!prior||c.cursor.clock!==prior.cursor.clock||c.orderSequence!==prior.orderSequence||trades.length!==existing.length||
  JSON.stringify(c.books)!==JSON.stringify(prior.books)))return false;
 // A lock already committed at an earlier save remains authoritative until
 // a separately saved override or a new historical trading day.
 const wasLocked=(time:number)=>{
  const day=riskTradingDay(time);
  return RULE_IDS.some(rule=>profile.rules[rule].mode==='lock'&&old.some(e=>e.profileKey===key&&e.day===day&&e.rule===rule&&e.kind==='trigger'&&e.time<=time)
   &&!old.some(e=>e.profileKey===key&&e.day===day&&e.rule===rule&&e.kind==='override'&&e.time<=time));
 };
 for(const t of executions){
  if(savedIds.has(t.id))continue;
  const source=sources.get(t.marketKey)!;
  for(const f of t.fills.slice(oldOpen.get(t.id)?.fills.length??0)){
   const time=f.time+source.intervalSeconds-1;
   if(f.kind==='entry'&&wasLocked(time))return false;
  }
 }
 const risk=evaluateMarketRisk(profile,{startingBalance:row.starting_balance_cents/100},trades,books,c.cursor.clock-1,events);
 // Every reached current-day threshold must have recorded evidence. No
 // exposure-increasing order can remain working under an active lock.
 if(risk.events.length!==events.length)return false;
 if(risk.rows.some(r=>r.locked)&&books.some(b=>workingOrders(b).some(o=>Array.isArray(b.pendingOrders)?o.intent==='entry':(!b.position||o.direction===b.position.direction))))return false;
 return true;
}
function requiredReplayRoots(m:Membership):string[]{
 return m.requiredMarketsJson?JSON.parse(m.requiredMarketsJson):JSON.parse(m.monthPoolJson||'[]').length===3?['MNQ']:[];
}

// Explicit revision-checked representation upgrade. Only the server reads
// the saved V1 facts, derives the verified cursor and adds source attribution.
// A rejected upgrade does not write anything; V1 remains usable.
export async function upgradeLegacyReplaySession(db:Db,owner:string,session:string,input:unknown,normalizedDir?:string){
 if(!record(input)||Object.keys(input).some(k=>k!=='revision')||!integer(input.revision)||input.revision<0)return {error:'Invalid execution upgrade request.',status:400} as const;
 const first=rowFor(db,owner,session);
 if(!first)return {error:'Session not found.',status:404} as const;
 if(first.revision!==input.revision)return {error:'Session changed on another device. Reopen before upgrading.',status:409} as const;
 const old=first.checkpoint_json?JSON.parse(first.checkpoint_json):null;
 const keep=(reason:string)=>{
  const row=rowFor(db,owner,session);
  if(!row||row.revision!==first.revision)return {error:'Session changed. Reopen before upgrading.',status:409} as const;
  return {session:{...getReplaySession(db,owner,session)!,executionCompatibility:reason},upgraded:false as const};
 };
 if(old?.version!==1)return {session:getReplaySession(db,owner,session)!,upgraded:false as const};
 if(old.sourceMode!=='paged-v1')return keep('This older session uses a legacy historical-data format. Its original execution engine is retained.');
 const m=membership(db,first),existing=allTrades(db,session),summary=executionSummary(old);
 const cash=first.starting_balance_cents+existing.reduce((n,t)=>n+t.pnl*100,0);
 if(m.sequence!==m.sessionCount||summary.finished||(!summary.positions.length&&Math.round(cash)<=0))return keep('Completed, sealed or depleted legacy periods are kept unchanged.');
 const root=singleInstrument(old);
 if(m.mode==='practice'){
  const required=requiredReplayRoots(m);
  if(required.length!==1||required[0]!==root)return keep('This legacy Practice account has a different frozen market configuration. Its original execution engine is retained.');
 }
 if((m.maskVersion??null)!==(old.maskVersion??null))return keep('The saved mask is not compatible with a verified execution upgrade.');
 const start=Date.parse(first.start_time),end=Date.parse(first.end_time);
 let c:Json,trades:Json[];
 try{
  const fillTimes=[...existing,...(old.position?[old.position]:[])].flatMap(t=>t.fills.map((f:Json)=>f.time));
  const cursor=await verifiedLegacyPagedCursor(db,owner,start,end,old,fillTimes,normalizedDir);
  const source=cursor.sources[0];
  if(source.instrument!==root||cursor.clock>=source.lastTime+source.intervalSeconds||riskTradingDay(old.time)!==riskTradingDay(cursor.clock-1)||fillTimes.some(time=>riskTradingDay(time)!==riskTradingDay(time+source.intervalSeconds-1)))throw Error('Incompatible legacy execution boundary.');
  const addFacts=(raw:Json,extra:Json)=>{
   if(Object.entries(extra).some(([key,value])=>Object.hasOwn(raw,key)&&raw[key]!==value))throw Error('Conflicting saved attribution.');
   return {...raw,...extra};
  };
  const marketFacts={marketKey:source.key,instrument:source.instrument};
  trades=existing.map(t=>addFacts(t,{...marketFacts,revealedAt:t.exitTime+source.intervalSeconds}));
  const pos=old.position?addFacts(old.position,marketFacts):null;
  const orders=old.pendingOrder?[addFacts(old.pendingOrder,{...marketFacts,positionId:old.pendingOrder.positionId??null,intent:orderIntent(pos,old.pendingOrder.direction)})]:[];
  const mask=m.maskVersion===1?{version:1,hideDates:!!m.hideDates,shiftPrices:!!m.shiftPrices}:null;
  const contextMarkets=practiceMarkets(replayCoverage(db,owner).filter(k=>k.ranges.some(r=>r.start<=start&&r.end>=end)).filter(k=>JSON.parse(m.monthPoolJson||'[]').length!==3||k.instrument==='MNQ').map(k=>({key:k.instrument+'::'+k.sourceSymbol,instrument:k.instrument,sourceSymbol:k.sourceSymbol,baseTimeframe:k.timeframe,label:k.instrument})),{id:session,mask});
  const primary=practiceMarkets([{key:source.key,instrument:source.instrument,sourceSymbol:source.key.slice(source.instrument.length+2),baseTimeframe:old.timeframe,label:source.instrument}],{id:session,mask})[0];
  const symbol=replayMarketSymbol(primary),originalLayout=old.layout;
  if(!record(originalLayout)||!Array.isArray(originalLayout.cells)||!originalLayout.cells.length)throw Error('Legacy layout is unavailable.');
  const provenance={marketKey:source.key,baseTimeframe:old.timeframe,fingerprint:source.fingerprint,sourceMode:'paged-v1'};
  const rrContextSources={...(originalLayout.rrContextSources??{})};
  if(rrContextSources[symbol]&&JSON.stringify(rrContextSources[symbol])!==JSON.stringify(provenance))throw Error('Legacy primary chart provenance differs.');
  rrContextSources[symbol]=provenance;
  for(const name of layoutSymbols(originalLayout,symbol)){
   if(name===symbol)continue;
   const chart=contextMarkets.find(k=>replayMarketSymbol(k)===name),savedSource=rrContextSources[name];
   if(!chart||!record(savedSource)||savedSource.marketKey!==chart.key||savedSource.baseTimeframe!==chart.baseTimeframe||!/^[a-f0-9]{64}$/.test(savedSource.fingerprint??''))throw Error('Legacy context chart provenance unavailable.');
  }
  c={version:3,cursor,orderSequence:old.orderSequence,books:[{key:source.key,position:pos,pendingOrders:orders}],
   layout:{...originalLayout,rrContextSources},speed:restoreReplaySpeed(old,source.intervalSeconds),speedMode:'time',
   quantity:old.quantity,quantityPresets:old.quantityPresets,orderType:old.orderType,orderPrice:old.orderPrice,
   ...Object.fromEntries(['maskVersion','riskEvents','strategyChecklist','managementObservations'].filter(k=>Object.hasOwn(old,k)).map(k=>[k,old[k]]))};
  validateMarketExecution(c,trades);
  if(!v2Workspace(c)||JSON.stringify({checkpoint:c,trades}).length>MAX_CHECKPOINT)throw Error('Invalid converted workspace.');
 }catch{return keep('The original source, cursor, fills or chart layout could not be verified for the shared engine. No saved data was changed.');}
 // No async work in the transaction. Recheck all persisted facts before the
 // additive attribution update, and retain every pre-existing fill and value.
 return db.transaction(()=>{
  const row=rowFor(db,owner,session);
  if(!row||row.revision!==first.revision||row.checkpoint_json!==first.checkpoint_json||row.start_time!==first.start_time||row.end_time!==first.end_time||JSON.stringify(allTrades(db,session))!==JSON.stringify(existing))return {error:'Session changed. Reopen before upgrading.',status:409} as const;
  try{
   assertMarketSourceIdentities(db,owner,start,end,c.cursor);
   if(!validV2RiskSnapshot(db,row,m.accountId,c,c,trades,trades)||!validStrategyCheckpoint(db,owner,c,c,trades,trades,start/1000,false))throw Error('Existing risk or strategy evidence is incompatible.');
  }catch{return keep('Existing risk or strategy evidence could not be verified for the shared engine. No saved data was changed.');}
  const update=db.prepare('UPDATE replay_session_trades SET trade_json=? WHERE session_id=? AND trade_id=?');
  for(const t of trades)if(update.run(JSON.stringify(t),session,t.id).changes!==1)throw Error('Legacy trade changed during upgrade.');
  commitSnapshot(db,row,c,trades);
  return {session:getReplaySession(db,owner,session)!,upgraded:true as const};
 })();
}

// Prop Combine rules the server can check from saved evidence. The browser
// engine enforces them during playback; this refuses saves that skip them.
function checkPropSave(db:Db,owner:string,row:Row,prop:Json,prior:Json|null,existing:Json[],c:Json,trades:Json[]){
  if(prop.status==='passed'&&(trades.length!==existing.length||c.orderSequence!==prior?.orderSequence))return {error:'This Combine is passed and read-only.',status:409} as const;
  if(prop.status==='closed'&&(trades.length!==existing.length||c.orderSequence!==prior?.orderSequence))return {error:'This XFA is closed for inactivity.',status:409} as const;
  const history=propHistory(db,owner,membership(db,row).accountId,row.id);
  if(c.capitalFailureClock==null&&firstRealizedBreach(prop,[...history,...trades])>=0)return {error:'The Maximum Loss Limit was reached; the '+(prop.stage==='xfa'?'XFA':'Combine')+' must fail.',status:400} as const;
  const intervals=new Map<string,number>(c.cursor.sources.map((x:Json)=>[x.key,x.intervalSeconds]));
  // Only fills revealed after the previous save are new evidence.
  for(const t of [...trades.slice(existing.length),...executionSummary(c).positions]){
   const interval=intervals.get(t.marketKey)!;
   for(const f of t.fills as Json[]){
    if(f.kind!=='entry'||(prior&&f.time+interval<=prior.cursor.clock))continue;
    if(!entriesAllowed(prop.rules,f.time+interval-1))return {error:'Prop rules allow no new positions at this time.',status:400} as const;
   }
  }
  const units=executionSummary(c).positions.reduce((n:number,p:Json)=>n+contractUnits(prop.rules,p.instrument,p.quantity),0);
  const limit=prop.stage==='xfa'?propRulesStatus(prop,history,trades,[],c.cursor.clock).maxContracts:prop.size.maxMinis;
  if(units>limit*prop.rules.microsPerMini)return {error:'Open contracts exceed the account limit.',status:400} as const;
  return null;
}
function recordPropStatus(db:Db,owner:string,row:Row,prop:Json,c:Json,trades:Json[]){
  if(prop.status!=='active')return;
  const accountId=membership(db,row).accountId;
  const status=propRulesStatus(prop,propHistory(db,owner,accountId,row.id),trades,[],c.cursor.clock);
  const next=c.capitalFailureClock!=null?'failed':status.passed&&!executionSummary(c).positions.length?'passed':status.closed&&!executionSummary(c).positions.length?'closed':null;
  if(next)db.prepare('UPDATE prop_accounts SET status=?,ended_at=? WHERE account_id=? AND status=\'active\'').run(next,new Date().toISOString(),accountId);
}
export async function saveMultiMarketReplaySession(db:Db,owner:string,session:string,input:unknown,normalizedDir?:string){
 if(!record(input)||!integer(input.revision)||input.revision<0||!record(input.checkpoint)||!Array.isArray(input.trades)
  ||Object.keys(input).some(k=>!['revision','checkpoint','trades','concentrationObservations','drawingSnapshots','navigation'].includes(k))||(JSON.stringify({...input,drawingSnapshots:undefined}).length>MAX_CHECKPOINT||JSON.stringify(input).length>MAX_CHECKPOINT+262144))return {error:'Invalid or oversized multi-market checkpoint.',status:400} as const;
 const c=input.checkpoint,trades=input.trades as Json[],navigation=input.navigation;
 if(navigation!==undefined&&(!['seek','restart'].includes(String(navigation))||typeof navigation!=='string'||input.concentrationObservations!==undefined||input.drawingSnapshots!==undefined))return {error:'Invalid replay navigation request.',status:400} as const;
 try{
  validateMarketExecution(c,trades);
  if(!v2Workspace(c))throw Error('Invalid replay workspace.');

 }catch{return {error:'Invalid multi-market execution or workspace.',status:400} as const;}
 const first=rowFor(db,owner,session);
 if(!first)return {error:'Session not found.',status:404} as const;
 if(first.revision!==input.revision)return {error:'Session changed on another device. Reopen it before saving again.',status:409} as const;
 const start=Date.parse(first.start_time),end=Date.parse(first.end_time);
 const checkEligible=(row:Row)=>{
  const m=membership(db,row);
  const prior=row.checkpoint_json?JSON.parse(row.checkpoint_json):null;
  if(m.sequence!==m.sessionCount||(m.maskVersion??null)!==(c.maskVersion??null)||(prior&&![2,3].includes(prior.version)))return false;
  if(m.mode==='backtest')return true;
  if(navigation!==undefined)return false;
  // Development accounts retain their existing MNQ-only restriction;
  // ordinary practice always uses exactly the frozen required roots.
  const required=requiredReplayRoots(m);
  if(!required.length||JSON.stringify([...required].sort())!==JSON.stringify(c.cursor.sources.map((s:Json)=>s.instrument).sort()))return false;
  if(!prior&&m.sequence>1){
   const previous=accountRows(db,owner,m.accountId)[m.sequence-2];
   const checkpoint=previous?.checkpoint_json?JSON.parse(previous.checkpoint_json):null;
   const version=checkpoint?.version;
   // Only a new period can cross the V1/V3 boundary; the sealed period
   // remains unchanged. Never silently add markets to a legacy account.
   if(version===1)return c.version===3&&required.length===1&&singleInstrument(checkpoint)===required[0];
   if(![2,3].includes(version)||(version===3&&c.version!==3))return false;
  }
  return true;
 };
 if(!checkEligible(first))return {error:'This account is not eligible for the internal multi-market save path.',status:409} as const;
 if(c.cursor.sources.some((s:Json)=>s.firstTime*1000<start||s.lastTime*1000>end))return {error:'Historical sources are outside this session.',status:400} as const;
 const firstMembership=membership(db,first);
 const mask=firstMembership.maskVersion===1?{version:1,hideDates:!!firstMembership.hideDates,shiftPrices:!!firstMembership.shiftPrices}:null;
 const existingIds=new Set(allTrades(db,session).map(t=>t.id));
 const settlements=trades.filter(t=>!existingIds.has(t.id)&&['End of period','Account capital exhausted',MLL_EXIT].includes(t.reason)).map(t=>({marketKey:t.marketKey,time:t.exitTime,price:t.fills.at(-1).price,...(t.reason!=='End of period'?{failureClock:c.capitalFailureClock}:{})}));
 let ended:Set<string>;
 try{
  ended=await verifyMarketSourceBoundaries(db,owner,start,end,c.cursor,normalizedDir,settlements,instrument=>priceMaskOffset({id:session,mask},instrument));
 }catch{return {error:'Original historical source, cursor boundary or settlement unavailable.',status:409} as const;}
 // No asynchronous work within SQLite's synchronous transaction. Repeat
 // revision, eligibility and source identity checks after the file read.
 return db.transaction(()=>{
  const row=rowFor(db,owner,session);
  if(!row)return {error:'Session not found.',status:404} as const;
  if(row.revision!==input.revision||row.start_time!==first.start_time||row.end_time!==first.end_time||!checkEligible(row))return {error:'Session changed. Reopen it before saving again.',status:409} as const;
  const prior=row.checkpoint_json?JSON.parse(row.checkpoint_json):null,existing=allTrades(db,session);
  try{
   assertMarketSourceIdentities(db,owner,start,end,c.cursor);
   if(navigation!==undefined)validateMarketNavigation(prior,existing,c,trades,navigation);
   else validateMarketExecutionTransition(prior,existing,c,trades);
  }catch{return {error:'Saved source or execution history changed.',status:409} as const;}
  const restart=navigation==='restart';
  if(!validV2RiskSnapshot(db,row,membership(db,row).accountId,c,restart?null:prior,trades,restart?[]:existing))return {error:'Invalid or changed multi-market personal risk history.',status:400} as const;
  if(!validStrategyCheckpoint(db,owner,c,prior,trades,existing,start/1000,restart))return {error:'Invalid or changed multi-market strategy evidence.',status:400} as const;
  if(!validManagementObservations(db,owner,c,prior,trades,existing,restart))return {error:'Invalid or changed multi-market management observations.',status:400} as const;
  const next=executionSummary(c),previous=executionSummary(prior);
  if(c.books.some((b:Json)=>ended.has(b.key)&&(b.position||workingOrders(b).length)))return {error:'Settle each finished market at its last eligible candle.',status:400} as const;
  if(prior&&navigation===undefined){
   const priorSources=new Map<string,Json>(prior.cursor.sources.map((s:Json)=>[s.key,s]));
   const alreadyEnded=new Set(c.cursor.sources.filter((s:Json)=>ended.has(s.key)&&priorSources.get(s.key)?.nextIndex===s.nextIndex).map((s:Json)=>s.key));
   if(trades.slice(existing.length).some(t=>alreadyEnded.has(t.marketKey)))return {error:'Finished market history is read-only.',status:409} as const;
  }
  const remainingCash=Math.round(row.starting_balance_cents+trades.reduce((sum,t)=>sum+t.pnl*100,0));
  if(!next.positions.length&&remainingCash<=0&&next.working)return {error:'Cancel all working orders when account capital is exhausted.',status:400} as const;
  const finalClock=Math.min(...c.cursor.sources.map((s:Json)=>s.lastTime+s.intervalSeconds));
  if(c.cursor.clock===finalClock&&(next.positions.length||next.working))return {error:'Close positions and cancel orders at the end of the period.',status:400} as const;
  const realized=existing.reduce((sum,t)=>sum+t.pnl,0)+previous.positions.reduce((sum,p)=>sum+p.realizedPnl,0);
  const depleted=!!prior&&!previous.positions.length&&(prior.capitalFailureClock!=null||Math.round(row.starting_balance_cents+realized*100)<=0);
  if((previous.finished||depleted)&&(next.time!==previous.time||next.positions.length||next.working||trades.length!==existing.length||c.orderSequence!==prior.orderSequence))return {error:'Completed or depleted replay periods are read-only.',status:409} as const;
  if(navigation!==undefined&&(depleted||prior?.capitalFailureClock!=null))return {error:'Account capital exhausted. Review the saved session or create a new account.',status:409} as const;
  if(restart){
   const account=membership(db,row).accountId,currentRisk=readRiskAssignment(db,owner,account);
   db.prepare('DELETE FROM replay_risk_assignment_history WHERE session_id=?').run(session);
   if(currentRisk.id!=='unrestricted')recordRiskAssignment(db,account,session,currentRisk,c.cursor.clock-1,0);
   db.prepare('DELETE FROM replay_concentration_observations WHERE session_id=?').run(session);
    db.prepare('DELETE FROM replay_drawing_snapshots WHERE session_id=?').run(session);
    db.prepare('DELETE FROM replay_submission_drawings WHERE session_id=?').run(session);
   db.prepare('DELETE FROM replay_session_trades WHERE session_id=?').run(session);
  }
  const link=propLink(db,owner,membership(db,row).accountId);
  const prop=link?{...link,...propPeriods(db,owner,membership(db,row).accountId,row)}:null;
  if(prop){
   const checked=checkPropSave(db,owner,row,prop,prior,existing,c,trades);
   if(checked)return checked;
  }
  commitSnapshot(db,row,c,trades);
  if(prop)recordPropStatus(db,owner,row,prop,c,trades);
  const concentrationIgnored=restart?0:saveConcentrationEvidence(db,row,c,prior,trades,existing,input.concentrationObservations);
    const drawingSnapshotsIgnored=restart?0:saveReplayDrawingSnapshots(db,row.id,c,prior,executionSummary(prior).positions,executionSummary(c).positions,trades,existing,input.drawingSnapshots,Date.parse(row.start_time)/1000);
  return {revision:row.revision+1,...(concentrationIgnored?{concentrationIgnored}:{}),...(drawingSnapshotsIgnored?{drawingSnapshotsIgnored}:{})};
 })();
}

// An XFA payout, requested from the saved state of the account's latest
// month: flat, at the saved replay clock, within the rules' maximum. The
// trader's share goes into the journey budget; the gross amount lowers the
// XFA balance and moves its Maximum Loss Limit to $0 for good.
export function requestPropPayout(db:Db,owner:string,sessionId:string,raw:unknown){
  return db.transaction(()=>{
    const row=rowFor(db,owner,sessionId);
    if(!row)return {error:'Session not found.',status:404} as const;
    const accountId=membership(db,row).accountId,link=propLink(db,owner,accountId),prop=link?{...link,...propPeriods(db,owner,accountId,row)}:null;
    if(!prop||prop.stage!=='xfa')return {error:'Payouts are for Express Funded Accounts.',status:400} as const;
    if(prop.status!=='active')return {error:'This XFA is closed.',status:409} as const;
    if(accountRows(db,owner,accountId).at(-1)?.id!==sessionId)return {error:'Request payouts from the latest month.',status:409} as const;
    const body=(raw&&typeof raw==='object'?raw:{}) as Json;
    if(body.revision!==row.revision)return {error:'Save the session before requesting a payout.',status:409} as const;
    const amount=body.amount;
    if(typeof amount!=='number'||!Number.isFinite(amount)||amount<=0||Math.abs(amount*100-Math.round(amount*100))>1e-6)return {error:'Enter a payout amount.',status:400} as const;
    const c=row.checkpoint_json?JSON.parse(row.checkpoint_json):null;
    if(!c||c.version!==3)return {error:'Start trading this XFA before requesting a payout.',status:409} as const;
    if(c.capitalFailureClock!=null)return {error:'This XFA is closed.',status:409} as const;
    if(executionSummary(c).positions.length)return {error:'Close open positions to request a payout.',status:409} as const;
    const status=propRulesStatus(prop,propHistory(db,owner,accountId,sessionId),allTrades(db,sessionId),[],c.cursor.clock);
    if(!status.payout.ready)return {error:'This XFA is not eligible for a payout yet.',status:409} as const;
    if(status.payout.reason)return {error:status.payout.reason,status:409} as const;
    if(amount<status.payout.minimum||amount>status.payout.max)return {error:'Choose between $'+status.payout.minimum+' and $'+status.payout.max+'.',status:400} as const;
    const now=new Date().toISOString(),cents=Math.round(amount*100),share=Math.floor(cents*prop.rules.xfa.profitSplit/100);
    db.prepare('INSERT INTO prop_payouts(account_id,clock,amount_cents,created_at) VALUES(?,?,?,?)').run(accountId,c.cursor.clock,cents,now);
    db.prepare("INSERT INTO prop_ledger(journey_id,account_id,kind,amount_cents,note,created_at) VALUES(?,?,'payout',?,?,?)")
      .run(prop.journeyId,accountId,share,'XFA '+prop.attempt+' payout of $'+amount.toFixed(2)+' ('+prop.rules.xfa.profitSplit+'%)',now);
    return {prop:propLink(db,owner,accountId)!};
  })();
}

// Totals of a prop account over all its months, for the journey rows.
// Whether the account's latest month has an open position.
export function propAccountHasPosition(db:Db,owner:string,accountId:string){
  const row=accountRows(db,owner,accountId).at(-1);
  const c=row?.checkpoint_json?JSON.parse(row.checkpoint_json):null;
  return !!c&&executionSummary(c).positions.length>0;
}
export function propAccountTotals(db:Db,owner:string,accountId:string){
  const {tradeDay}=require('../../../client/utils/propCombineRules') as {tradeDay:(t:Json)=>string};
  const trades=accountRows(db,owner,accountId).flatMap(r=>allTrades(db,r.id));
  const days=new Map<string,number>();
  for(const t of trades)days.set(tradeDay(t),(days.get(tradeDay(t))??0)+Math.round(t.pnl*100));
  const paid=db.prepare('SELECT COUNT(*) n,COALESCE(SUM(amount_cents),0) c FROM prop_payouts WHERE account_id=?').get(accountId) as {n:number;c:number};
  return {tradingDays:days.size,tradeCount:trades.length,winningTradeCount:trades.filter(t=>t.pnl>0).length,decisiveTradeCount:trades.filter(t=>t.pnl!==0).length,
    pnl:trades.reduce((n,t)=>n+Math.round(t.pnl*100),0)/100,bestDay:Math.max(0,...days.values())/100,payouts:paid.n,paidOut:paid.c/100};
}
