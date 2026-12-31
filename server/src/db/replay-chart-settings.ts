import {createRequire} from 'node:module';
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

// Separate visual-only layout per connection class. Never persist provider
// account IDs, credentials, orders, positions, price histories or execution state.
export type LiveLayoutKind='demo'|'provider'|'provider-mobile';
export const liveLayoutKind=(v:unknown):v is LiveLayoutKind=>v==='demo'||v==='provider'||v==='provider-mobile';
export interface LiveWorkspaceLayout { v:1;kind:'grid';layout:string;active:number;sync:Record<string,boolean>;rrMultiSymbol:true;rrDrawings:Record<string,unknown>;rrContextSources:Record<string,never>;cells:Record<string,unknown>[] }
// Allow only the bounded visual fields of a host viewport. Never restore
// arbitrary nested state (including credentials, orders or historical bars).
function cleanLiveView(value:unknown):Record<string,unknown>|null{
 if(!object(value)||!object(value.priceRange))return null;
 const {barWidth,barSpacing,offset,plotWidth,autoScale,priceRange}=value;
 const bounded=(v:unknown,max:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=max;
 if(!bounded(barWidth,1e6)||barWidth<=0||!bounded(barSpacing,1e6)||barSpacing<0||!bounded(offset,1e10)||!bounded(plotWidth,1e6)||plotWidth<=0||typeof autoScale!=='boolean'||!bounded(priceRange.min,1e12)||!bounded(priceRange.max,1e12)||priceRange.min>=priceRange.max)return null;
 return {barWidth,barSpacing,offset,plotWidth,autoScale,priceRange:{min:priceRange.min,max:priceRange.max}};
}
function cleanLiveViewAnchor(value:unknown):Record<string,unknown>|null{
 if(!object(value)||!Number.isSafeInteger(value.index)||Number(value.index)<0||Number(value.index)>1e7)return null;
 if(value.mode==='latest')return {mode:'latest',index:value.index};
 if(value.mode==='time'&&Number.isSafeInteger(value.time)&&Number(value.time)>0)return {mode:'time',index:value.index,time:value.time};
 return null;
}
export function validateLiveWorkspaceLayout(input:unknown,kind:LiveLayoutKind):LiveWorkspaceLayout|null{
 if(!object(input)||input.v!==1||input.kind!=='grid'||!['1x1','1x2','2x1','1x3','3x1','1+2','2+1','1/2','2/1','2x2','1x4','4x1','1+3','1/3'].includes(String(input.layout))||!Array.isArray(input.cells)||!input.cells.length||input.cells.length>12||!Number.isSafeInteger(input.active)||Number(input.active)<0||Number(input.active)>=input.cells.length)return null;
 if(kind==='provider-mobile'&&(input.layout!=='1x1'||input.cells.length!==1||input.active!==0))return null;
 const symbol=(s:unknown):s is string=>typeof s==='string'&&(kind==='demo'?/^DEMO (MNQ|MGC|ES|NQ|GC|MES)$/:/^[A-Z0-9][A-Z0-9._-]{0,79}(?: \[[A-Z0-9][A-Z0-9._-]{0,127}\])?$/i).test(s);
 // Bound nested content and reject executable/prototype/credential fields.
 const forbidden=new Set(['__proto__','constructor','prototype','orders','positions','alerts','token','apiKey','accountId','bars','candles','trades','executions','data','hostReplayView','rrLiveViewAnchor']);
 let nodes=0;
 function clean(v:unknown,depth=0):unknown{
  if(++nodes>40000||depth>20)throw Error('Layout too large.');
  if(v===null||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return v;
  if(typeof v==='string'&&v.length<=20000)return v;
  if(Array.isArray(v))return v.map(x=>clean(x,depth+1));
  if(!object(v))throw Error('Invalid layout value.');
  return Object.fromEntries(Object.entries(v).filter(([k])=>!forbidden.has(k)).map(([k,x])=>[k,clean(x,depth+1)]));
 }
 try{
  const cells=input.cells.map(c=>{
   if(!object(c)||c.v!==1||!symbol(c.symbol)||typeof c.timeframe!=='string'||!/^[1-9][0-9]{0,3}[mhdwM]$/.test(c.timeframe))throw Error('Invalid chart cell.');
   const chart=object(c.chart)?clean(c.chart) as Record<string,unknown>:null;
   if(chart&&object(c.chart)){
    chart.symbol=c.symbol;chart.timeframe=c.timeframe;chart.orders=[];chart.positions=[];chart.alerts=[];
    if(kind==='provider-mobile')chart.drawings=[];
    const view=cleanLiveView(c.chart.hostReplayView),anchor=cleanLiveViewAnchor(c.chart.rrLiveViewAnchor);
    if(view){chart.hostReplayView=view;if(anchor)chart.rrLiveViewAnchor=anchor;}
   }
   return {v:1,symbol:c.symbol,timeframe:c.timeframe,scaleMode:typeof c.scaleMode==='string'?c.scaleMode:'normal',invertScale:c.invertScale===true,settings:object(c.settings)?clean(c.settings):{},...(typeof c.indicatorLegendCollapsed==='boolean'?{indicatorLegendCollapsed:c.indicatorLegendCollapsed}:{}),chart};
  });
  const sync:Record<string,boolean>=object(input.sync)?Object.fromEntries(Object.entries(input.sync).filter(([k,v])=>['symbol','interval','drawings','crosshair','time','replay','dateRange'].includes(k)&&typeof v==='boolean')) as Record<string,boolean>:{};
  const rrDrawings=kind!=='provider-mobile'&&object(input.rrDrawings)?Object.fromEntries(Object.entries(input.rrDrawings).filter(([k,v])=>symbol(k)&&Array.isArray(v)).map(([k,v])=>[k,clean(v)])):{};
  const result={v:1 as const,kind:'grid' as const,layout:String(input.layout),active:Number(input.active),sync:{...sync,symbol:sync.symbol===true,interval:false,drawings:true,replay:false},rrMultiSymbol:true as const,rrDrawings,rrContextSources:{},cells};
  return JSON.stringify(result).length<=500000?result:null;
 }catch{return null;}
}
// A phone's first layout inherits the desktop's active visual setup, not its
// geometry, market drawings or viewport. The phone then saves independently.
export function initialMobileLiveLayout(desktop:LiveWorkspaceLayout|undefined):LiveWorkspaceLayout|null{
 if(!desktop?.cells.length)return null;
 const cell=desktop.cells[desktop.active]??desktop.cells[0];
 const chart=object(cell.chart)?{...cell.chart,drawings:[]}:null;
 if(chart){delete (chart as Record<string,unknown>).hostReplayView;delete (chart as Record<string,unknown>).rrLiveViewAnchor;}
 return validateLiveWorkspaceLayout({...desktop,layout:'1x1',active:0,rrDrawings:{},cells:[{...cell,chart}]},'provider-mobile');
}
// Preferences identify the market, never a dated delivery or a display alias.
export const marketFavoriteKey = (key: unknown): key is string => typeof key === 'string' && /^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(key);
const MAX_MARKET_FAVORITES = 256;

export function validateMarketFavorites(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_MARKET_FAVORITES || !value.every(marketFavoriteKey) || new Set(value).size !== value.length) return null;
  return [...value].sort();
}

const CONFIRMATION_KEYS=['market','pending','modify','cancel','scale','breakeven','close'] as const;
export type PracticeConfirmations=Record<typeof CONFIRMATION_KEYS[number],boolean>;
function validatePracticeConfirmations(value:unknown):PracticeConfirmations|null{
 if(!object(value)||Object.keys(value).length!==CONFIRMATION_KEYS.length||!CONFIRMATION_KEYS.every(k=>Object.prototype.hasOwnProperty.call(value,k)&&typeof value[k]==='boolean'))return null;
 return Object.fromEntries(CONFIRMATION_KEYS.map(k=>[k,value[k]])) as PracticeConfirmations;
}

// Historical diagnostic data only; this preference cannot authorize execution.
export interface PracticeScenarioPreference { source:string; result:Record<string,unknown>|null }
const scenarioOps=['bracketStopTrigger','marketEntry','marketClose','limitEntry','limitMove','limitIncrease','limitDecrease','limitCancel','stopEntry','stopMove','stopIncrease','stopDecrease','stopCancel','trailEntry','trailMove','trailCancel','bracketLimitEntry','bracketStopEntry','bracketCancel','nativeEntry','nativeFillEntry','bracketFillEntry','nativeMove','nativeExit','coordinatedReduction','coordinatedClose','bracketPairEntry','legResize','legExit'];
const scenarioEntryOps=['limitEntry','stopEntry','trailEntry'],scenarioMoveOps=['limitMove','stopMove','trailMove'],scenarioBracketOps=['bracketLimitEntry','bracketStopEntry'];
const scenarioRoutes=['Account/search','Contract/searchById','Order/v2/query','Position/searchOpen','Order/searchById','Order/searchOpen','Order/search','Trade/search','Order/place','Order/modify','Order/cancel','Position/closeContract','Position/partialCloseContract','Auth/loginKey'];
const scenarioOutcomes=['filled','flat-confirmed','working','modified','cancelled','native-unit-filled','native-unit-moved','native-target-filled','protected-reduced','protected-flat-confirmed','cancelled-with-linked-orders'];
// ORDER-08 leg discovery observation classes (client practiceLegDiscovery.js).
const scenarioLegOutcomes=['leg-resized-sibling-unchanged','leg-resized-sibling-resized','leg-exit-sibling-reduced','leg-exit-sibling-unchanged','leg-exit-sibling-gone','leg-exit-sibling-replaced'];
// Fixed local failure categories exported by the client runner; never provider text.
const scenarioFailureReasons=['leg-book-mismatch','reviewed-route-differs','stop-not-triggered','trigger-book-unexpected','trigger-distance-mismatch','trigger-watch-unclassified','preview-unclassified','submission-unclassified','leg-pair','leg-resized-pair','account-book','native-readiness','native-book','native-pairs','quantity','pair-prices','coordinated-book','target-exit','native-move','account-not-flat','position','limit-order','limit-price','stop-order','stop-price','pending-size','trail-order','trail-price','pending-bracket-book','pending-bracket-price','compile-unclassified','scenario-book-changed','reviewed-book-changed','trailing-market-changed','trailing-order-changed','confirmation-expired','authorization-unavailable','verify-not-acknowledged','verify-no-result','verify-locked','verify-outcome-mismatch','verify-scope','verify-step-mismatch','bracket-cancel-unverified','bracket-book-shape','bracket-parent-shape','bracket-child-missing','bracket-child-price-invalid','bracket-order-scope','bracket-child-link','bracket-parent-mismatch','bracket-distance-mismatch','bracket-book-valid','read-unclassified','invalid-page','scope-or-duplicate','invalid-position','invalid-order','invalid-row','account-or-book','contract-or-age','http','scope-not-ready','timeout','network','cancelled','invalid-json','provider-rejected','native-query-validation','child-evidence-unavailable','incomplete-open-book','account-unavailable','reservation','execution-locked','unknown'];
const scenarioPending=['working','target-not-known-working','position-changed','book-not-fully-working','scope-or-original-pair','incomplete-evidence','other-child-changed','unacknowledged'];
const scenarioNumber=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1000000;
// One finite scenario plan; returns its steps or null.
function validScenarioPlan(plan:unknown):Record<string,unknown>[]|null{
 if(!object(plan)||Object.keys(plan).length!==3||plan.schema!=='rr-practice-automated-v1'||typeof plan.name!=='string'||!plan.name.trim()||plan.name.length>100||/[\x00-\x1f\x7f]/.test(plan.name)||!Array.isArray(plan.steps)||plan.steps.length<1||plan.steps.length>6||plan.steps.length<2&&!(object(plan.steps[0])&&['bracketFillEntry','bracketStopTrigger'].includes(String(plan.steps[0].op))))return null;
 const steps=plan.steps;
 // Store only the finite scenario vocabulary, never arbitrary provider fields.
 for(const step of steps){
  if(!object(step)||typeof step.op!=='string'||!scenarioOps.includes(step.op))return null;
  const keys=step.op==='bracketStopTrigger'?['op','side','offsetTicks','stopKind','stopTicks','targetTicks','waitSeconds']:step.op==='nativeEntry'||step.op==='bracketFillEntry'||step.op==='bracketPairEntry'?['op','side','stopTicks','targetTicks']:step.op==='nativeFillEntry'?['op','side','offsetTicks','stopTicks','targetTicks']:step.op==='nativeMove'?['op','exitKind','offsetTicks']:step.op==='marketEntry'?['op','side']:scenarioEntryOps.includes(step.op)?['op','side','offsetTicks']:scenarioMoveOps.includes(step.op)?['op','offsetTicks']:scenarioBracketOps.includes(step.op)?['op','side','offsetTicks','stopKind','stopTicks','targetTicks']:['op'];
  if(Object.keys(step).length!==keys.length||!keys.every(k=>Object.prototype.hasOwnProperty.call(step,k)))return null;
  if(keys.includes('side')&&step.side!=='buy'&&step.side!=='sell'||keys.includes('exitKind')&&step.exitKind!=='target'&&step.exitKind!=='stop'||keys.includes('stopKind')&&step.stopKind!=='fixed'&&step.stopKind!=='trailing')return null;
  // A triggered stop sits 3–20 ticks from the market and waits 5–40 seconds.
  const trigger=step.op==='bracketStopTrigger';
  for(const key of keys.filter(k=>k.endsWith('Ticks'))){const n=step[key],offset=key==='offsetTicks';if(!scenarioNumber(n)||!Number.isSafeInteger(n)||n<(offset?(trigger?3:50):100)||n>(offset?(trigger?20:200):500))return null;}
  if(trigger&&(!Number.isSafeInteger(step.waitSeconds)||Number(step.waitSeconds)<5||Number(step.waitSeconds)>40))return null;
 }
 if(steps.some(step=>step.op==='bracketStopTrigger')&&steps.length!==1)return null;
 if(steps.some(step=>['bracketPairEntry','legResize','legExit'].includes(String(step.op)))&&steps.map(step=>step.op).join(',')!=='bracketPairEntry,legResize,legExit')return null;
 // Composite scenarios are restricted to the same finite shape as the
 // client parser. Saved JSON is diagnostic preference data, not authority.
 if(steps.some(step=>step.op==='coordinatedReduction'||step.op==='coordinatedClose')){
  if(!['nativeEntry,nativeEntry,coordinatedReduction,coordinatedClose','nativeEntry,nativeEntry,coordinatedClose'].includes(steps.map(step=>step.op).join(','))||steps[0].side!==steps[1].side||steps[0].stopTicks===steps[1].stopTicks||steps[0].targetTicks===steps[1].targetTicks)return null;
 }
 return steps as Record<string,unknown>[];
}
// One scenario result against its plan; strict whitelist, else null.
function validScenarioResult(plan:Record<string,unknown>,steps:Record<string,unknown>[],result:unknown):Record<string,unknown>|null{
 if(!object(result)||Object.keys(result).some(k=>!['schema','name','status','message','steps','durationMs','lateVerification'].includes(k))||result.schema!=='rr-practice-automated-result-v1'||result.name!==plan.name||!['passed','stopped'].includes(String(result.status))||typeof result.message!=='string'||result.message.length>300||!scenarioNumber(result.durationMs)||result.durationMs<0||!Array.isArray(result.steps)||result.steps.length>steps.length)return null;
 if(result.status==='passed'&&result.steps.length!==steps.length)return null;
 const numeric=['previewMs','preflightMs','authorizationMs','providerMs','verificationAttempts','verificationMs','previousQuantity','currentQuantity','previousOrderQuantity','currentOrderQuantity','suspendedChildOrders','expectedTrailTicks','actualTrailTicks','workingOrders','targetStatus','siblingStatus','targetFillVolume','siblingFillVolume','targetLimitOffsetTicks','trailOffsetTicks','requests','totalMs','trailChildStatus','targetChildStatus','trailChildStopOffsetTicks','targetChildOffsetTicks','legPositionSize','legTargetSize','legStopSize','triggerMs','triggerReads','triggerFillOffsetTicks','stopFromTriggerTicks','targetFromTriggerTicks','stopChildType'];
 for(let i=0;i<result.steps.length;i++){
  const row=result.steps[i];if(!object(row)||row.step!==i+1||row.operation!==steps[i].op||!['passed','stopped'].includes(String(row.status))||row.status==='stopped'&&(result.status==='passed'||i!==result.steps.length-1))return null;
  for(const [key,value] of Object.entries(row)){
   if(['step','operation','status'].includes(key))continue;
   if(numeric.includes(key)){if(value!==null&&(!scenarioNumber(value)||!['targetLimitOffsetTicks','trailOffsetTicks','trailChildStopOffsetTicks','targetChildOffsetTicks','triggerFillOffsetTicks','stopFromTriggerTicks','targetFromTriggerTicks'].includes(key)&&value<0))return null;continue;}
   if(['acknowledged','locked','targetRepricedWorking','trailOnTick','trailChildHasStopPrice','stopLinksTarget','targetLinksStop','legStopSameOrder'].includes(key)&&typeof value==='boolean')continue;
   if(key==='trailChildSign'&&['missing','negative','positive','zero'].includes(String(value)))continue;
   if(key==='trailChildTicks'&&(value===null||scenarioNumber(value)&&Number.isSafeInteger(value)&&value>=0))continue;
   if(key==='targetPendingReason'&&typeof value==='string'&&scenarioPending.includes(value))continue;
   if(key==='outcome'&&typeof value==='string'&&(scenarioOutcomes.includes(value)||scenarioLegOutcomes.includes(value)))continue;
   if(key==='legObservation'&&typeof value==='string'&&scenarioLegOutcomes.includes(value))continue;
   if((key==='failureReason'||key==='failureDetail')&&typeof value==='string'&&scenarioFailureReasons.includes(value))continue;
   // RR's own fixed failure sentence for an unclassified stop (no digits).
   if(key==='failureDetail'&&typeof value==='string'&&value.length<=160&&/^[A-Z][A-Za-z ,.'()/–-]*\.$/.test(value)&&!/\d/.test(value))continue;
   if(key==='childPriceEvidence'&&(value==='matched'||value==='unreported'))continue;
   if(key==='verificationSource'&&['stream','stream+rest','rest-book','exact-recovery'].includes(String(value)))continue;
   if(key==='streamCheck'&&['matched','authority-off','no-watermark','no-events','book-differs','expected-invalid','receipt-differs','not-corroborated','unavailable','no-stream','chain'].includes(String(value)))continue;
   if(key==='failureTrailEncoding'&&['missing','distance-price','distance-ticks','level','other'].includes(String(value)))continue;
   if(key==='failureRoute'&&typeof value==='string'&&scenarioRoutes.includes(value))continue;
   if(key==='failureStage'&&typeof value==='string'&&['compile','preview','confirmation','submission','verification','trigger-watch'].includes(value))continue;
   if(key==='requestsByRoute'&&object(value)&&Object.entries(value).every(([route,n])=>scenarioRoutes.includes(route)&&scenarioNumber(n)&&Number.isSafeInteger(n)&&n>=0))continue;
   return null;
  }
 }
 if(result.lateVerification!==undefined){
  const late=result.lateVerification,last=result.steps.at(-1);
  if(result.status!=='stopped'||last?.operation!=='nativeExit'||last?.locked!==true||!object(late)||Object.keys(late).length!==4||late.outcome!=='native-target-filled'||typeof late.elapsedAfterStopMs!=='number'||!Number.isSafeInteger(late.elapsedAfterStopMs)||late.elapsedAfterStopMs<0||!['currentQuantity','workingOrders'].every(k=>scenarioNumber(late[k])&&Number(late[k])>=0))return null;
 }
 return result;
}
// A finite suite of 2–6 scenarios run in order, stopping at the first that
// does not pass (rr-practice-suite-v1). Same vocabulary as a single scenario.
const SUITE_SCHEMA='rr-practice-suite-v1',SUITE_RESULT_SCHEMA='rr-practice-automated-suite-result-v1';
function validatePracticeScenarioPreference(v:unknown):PracticeScenarioPreference|null{
 if(!object(v)||Object.keys(v).some(k=>k!=='source'&&k!=='result')||typeof v.source!=='string'||v.source.length>24000)return null;
 let parsed:unknown;try{parsed=JSON.parse(v.source);}catch{return null;}
 // The source is the owner's input and is kept whenever it is valid. A result
 // that is missing or fails this strict whitelist is dropped (stored as null)
 // instead of rejecting the whole save, so a newer result shape can never cost
 // the owner their scenario JSON.
 const raw=v.result===null||v.result===undefined?null:v.result;
 if(object(parsed)&&parsed.schema===SUITE_SCHEMA){
  const suite=parsed,learning=Object.prototype.hasOwnProperty.call(suite,'learning');
  if(learning&&suite.learning!==true||Object.keys(suite).length!==(learning?4:3)||typeof suite.name!=='string'||!suite.name.trim()||suite.name.length>100||/[\x00-\x1f\x7f]/.test(suite.name)||!Array.isArray(suite.scenarios)||suite.scenarios.length<2||suite.scenarios.length>6)return null;
  const plans=suite.scenarios as unknown[],stepsList=plans.map(validScenarioPlan);
  if(stepsList.some(x=>!x)||new Set(plans.map(p=>(p as Record<string,unknown>).name)).size!==plans.length)return null;
  const validSuiteResult=(result:unknown):Record<string,unknown>|null=>{
   // Learning mode may finish with findings and records only its pause/finding counts.
   if(!object(result)||Object.keys(result).some(k=>!['schema','name','status','message','scenarios','durationMs',...(learning?['learning']:[])].includes(k))||result.schema!==SUITE_RESULT_SCHEMA||result.name!==suite.name||!['passed','stopped',...(learning?['finished']:[])].includes(String(result.status))||typeof result.message!=='string'||result.message.length>300||!scenarioNumber(result.durationMs)||result.durationMs<0||!Array.isArray(result.scenarios)||result.scenarios.length>plans.length)return null;
   const rows=result.scenarios as unknown[];
   if(['passed','finished'].includes(String(result.status))&&rows.length!==plans.length)return null;
   let findings=0;
   for(let i=0;i<rows.length;i++){
    const r=validScenarioResult(plans[i] as Record<string,unknown>,stepsList[i]!,rows[i]);
    if(!r)return null;
    if(r.status==='stopped'){findings++;if(result.status==='passed'||!learning&&i!==rows.length-1)return null;}
   }
   if(result.status==='finished'&&findings===0)return null;
   if(learning){
    const l=result.learning;
    if(!object(l)||Object.keys(l).length!==2||!['pauses','findings'].every(k=>typeof l[k]==='number'&&Number.isSafeInteger(l[k])&&Number(l[k])>=0&&Number(l[k])<=6)||l.findings!==findings||Number(l.pauses)>3)return null;
   }
   return result;
  };
  return {source:v.source,result:raw===null?null:validSuiteResult(raw)};
 }
 if(v.source.length>8000)return null;
 const steps=validScenarioPlan(parsed);if(!steps)return null;
 return {source:v.source,result:raw===null?null:validScenarioResult(parsed as Record<string,unknown>,steps,raw)};
}
// Dynamic OCO on Position Brackets: null means none.
type BracketEntryPreference={enabled:boolean;stopTicks:number|null;targetTicks:number|null};
const bracketTicks=(v:unknown):v is number|null=>v===null||typeof v==='number'&&Number.isSafeInteger(v)&&v>=1&&v<=3000;
function bracketEntryPreference(v:unknown):BracketEntryPreference|null{
 if(!object(v)||Object.keys(v).length!==3||typeof v.enabled!=='boolean'||!bracketTicks(v.stopTicks)||!bracketTicks(v.targetTicks))return null;
 return {enabled:v.enabled,stopTicks:v.stopTicks,targetTicks:v.targetTicks};
}
// Dynamic OCO: the SL and TP wanted for a limit or stop entry that still waits
// at TopstepX. Only stored here; the user's own device acts on it.
type WaitingLevel=null|{ticks:number}|{price:number};
export type WaitingEntry={tag:string;accountId:number;contractId:string;orderId:number|null;side:'long'|'short';type:'limit'|'stop';size:number;stop:WaitingLevel;target:WaitingLevel;seen:null|'same'|'against';applied:boolean;placedAt:number};
const {validPlan}=createRequire(import.meta.url)('../../../client/utils/practiceWaitingEntries.js') as {validPlan:(v:unknown)=>v is WaitingEntry};
const WAITING_MAX=40;
type TicketDrafts=Record<string,{quantity?:number;orderType?:'market'|'limit'|'stop_market'|'join';nativeEntry?:{enabled:boolean;stopTicks:number;targetTicks:number};bracketEntry?:BracketEntryPreference}>;
// live: Practice, per market. liveAccounts: a Combine or XFA has its own values.
export interface OrderTicketPreferences { waitingEntries?:WaitingEntry[]; practiceScenario?:PracticeScenarioPreference; presets?:number[]; live?:TicketDrafts; liveAccounts?:Record<string,TicketDrafts>; virtualExits?:Record<string,VirtualExits> }
// Virtual Trading's own SL and TP per market, so practice never changes Live's.
type VirtualExits={stopTicks:number|null;targetTicks:number|null};
const virtualExits=(v:unknown):v is VirtualExits=>object(v)&&Object.keys(v).length===2&&Object.hasOwn(v,'stopTicks')&&Object.hasOwn(v,'targetTicks')&&bracketTicks(v.stopTicks)&&bracketTicks(v.targetTicks);
const ACCOUNT_TICKETS_MAX=50;
const nativeTicks=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=6;
function nativeEntryPreference(v:unknown):{enabled:boolean;stopTicks:number;targetTicks:number}|null{
 if(!object(v)||Object.keys(v).length!==3||typeof v.enabled!=='boolean'||!nativeTicks(v.stopTicks)||!nativeTicks(v.targetTicks))return null;
 return {enabled:v.enabled,stopTicks:v.stopTicks,targetTicks:v.targetTicks};
}
const ticketQuantity=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=1&&v<=150;
const ticketType=(v:unknown):v is 'market'|'limit'|'stop_market'|'join'=>v==='market'||v==='limit'||v==='stop_market'||v==='join';
const ticketPresets=(v:unknown):v is number[]=>Array.isArray(v)&&v.length===5&&v.every(ticketQuantity);
function validateTicketDraft(v:unknown):NonNullable<OrderTicketPreferences['live']>[string]|null{
 if(!object(v)||Object.keys(v).length===0||Object.keys(v).some(k=>k!=='quantity'&&k!=='orderType'&&k!=='nativeEntry'&&k!=='bracketEntry'))return null;
 if(v.quantity!==undefined&&!ticketQuantity(v.quantity)||v.orderType!==undefined&&!ticketType(v.orderType))return null;
 const native=v.nativeEntry===undefined?undefined:nativeEntryPreference(v.nativeEntry);if(native===null)return null;
 const bracket=v.bracketEntry===undefined?undefined:bracketEntryPreference(v.bracketEntry);if(bracket===null)return null;
 return {...(ticketQuantity(v.quantity)?{quantity:v.quantity}:{}),...(ticketType(v.orderType)?{orderType:v.orderType}:{}),...(native?{nativeEntry:native}:{}),...(bracket?{bracketEntry:bracket}:{})};
}
function ticketDrafts(v:unknown):TicketDrafts|null{
 if(!object(v)||Object.keys(v).length>256)return null;
 const result:TicketDrafts={};
 for(const [key,draft] of Object.entries(v)){const clean=validateTicketDraft(draft);if(!marketFavoriteKey(key)||!clean)return null;result[key]=clean;}
 return result;
}
function validateOrderTicketPreferences(v:unknown):OrderTicketPreferences|null{
 if(!object(v)||Object.keys(v).some(k=>k!=='presets'&&k!=='live'&&k!=='practiceScenario'&&k!=='waitingEntries'&&k!=='liveAccounts'&&k!=='virtualExits'))return null;
 const result:OrderTicketPreferences={};
 if(v.practiceScenario!==undefined){const scenario=validatePracticeScenarioPreference(v.practiceScenario);if(!scenario)return null;result.practiceScenario=scenario;}
 if(v.waitingEntries!==undefined){if(!Array.isArray(v.waitingEntries)||v.waitingEntries.length>WAITING_MAX||!v.waitingEntries.every(validPlan))return null;if(v.waitingEntries.length)result.waitingEntries=structuredClone(v.waitingEntries);}
 if(v.presets!==undefined){if(!ticketPresets(v.presets))return null;result.presets=[...v.presets];}
 if(v.virtualExits!==undefined){if(!object(v.virtualExits)||Object.keys(v.virtualExits).length>256||!Object.entries(v.virtualExits).every(([k,x])=>marketFavoriteKey(k)&&virtualExits(x)))return null;result.virtualExits=structuredClone(v.virtualExits) as Record<string,VirtualExits>;}
 if(v.live!==undefined){const live=ticketDrafts(v.live);if(!live)return null;result.live=live;}
 if(v.liveAccounts!==undefined){
  if(!object(v.liveAccounts)||Object.keys(v.liveAccounts).length>ACCOUNT_TICKETS_MAX)return null;
  result.liveAccounts={};
  for(const [account,drafts] of Object.entries(v.liveAccounts)){const live=ticketDrafts(drafts);if(!/^[1-9]\d{0,15}$/.test(account)||!live)return null;result.liveAccounts[account]=live;}
 }
 return result;
}
export function patchOrderTicketPreferences(db:Db,owner:string,input:unknown):OrderTicketPreferences|null{
 if(!object(input))return null;
 return db.transaction(()=>{
  const current=readReplayChartSettings(db,owner)??{version:1 as const,labelUnits:['currency' as const]};
  const prior=current.orderTicketPreferences??{};
  let next:OrderTicketPreferences;
  if(Object.keys(input).length===1&&ticketPresets(input.presets))next={...prior,presets:[...input.presets]};
   else if(Object.keys(input).length===1&&Object.prototype.hasOwnProperty.call(input,'practiceScenario')){const scenario=validatePracticeScenarioPreference(input.practiceScenario);if(!scenario)return null;next={...prior,practiceScenario:scenario};}
  else if(Object.keys(input).length===1&&Object.hasOwn(input,'waitingEntry')){
   const entry=input.waitingEntry;if(!validPlan(entry))return null;
   // Bounded: plans of accounts that are gone would otherwise stay for ever.
   next={...prior,waitingEntries:[...(prior.waitingEntries??[]).filter(p=>p.tag!==entry.tag),entry].slice(-WAITING_MAX)};
  }else if(Object.keys(input).length===1&&typeof input.removeWaitingEntry==='string')next={...prior,waitingEntries:(prior.waitingEntries??[]).filter(p=>p.tag!==input.removeWaitingEntry)};
  else if(Object.keys(input).length===3&&marketFavoriteKey(input.instrument)&&typeof input.accountId==='number'&&Number.isSafeInteger(input.accountId)&&input.accountId>0){
   const draft=validateTicketDraft(input.draft);if(!draft)return null;
   const accounts=prior.liveAccounts??{},key=String(input.accountId),live=accounts[key]??{};
   // Accounts come and go: a new one takes the place of the lowest number.
   const kept=Object.entries(accounts).filter(([k])=>k!==key).slice(-(ACCOUNT_TICKETS_MAX-1));
   next={...prior,liveAccounts:Object.fromEntries([...kept,[key,{...live,[input.instrument]:{...live[input.instrument],...draft}}]])};
  }else if(Object.keys(input).length===2&&marketFavoriteKey(input.instrument)&&Object.hasOwn(input,'virtualExits')){
   if(!virtualExits(input.virtualExits))return null;
   next={...prior,virtualExits:{...prior.virtualExits,[input.instrument]:{...input.virtualExits}}};
  }else if(Object.keys(input).length===2&&marketFavoriteKey(input.instrument)){
   const draft=validateTicketDraft(input.draft);if(!draft)return null;
   next={...prior,live:{...prior.live,[input.instrument]:{...prior.live?.[input.instrument],...draft}}};
  }else return null;
  const clean=validateOrderTicketPreferences(next);if(!clean)return null;
  saveReplayChartSettings(db,owner,{...current,orderTicketPreferences:clean});return clean;
 })();
}

export interface ReplayChartSettings {
  version: 1;
  labelUnits: Unit[];
  memory?: ReplayMemorySettings;
  tagSide?: 'left' | 'right';
  showNavigation?: boolean;
  phoneCandleChange?: boolean;
  executionHistory?: ReplayExecutionHistorySettings;
  practiceConfirmations?: PracticeConfirmations;
  crosshairSync?: 'off'|'time'|'both';
  orderTicketPreferences?: OrderTicketPreferences;
  indicatorPreferences?: SharedIndicatorPreferences;
  marketFavorites?: string[];
  liveLayouts?: Partial<Record<LiveLayoutKind,LiveWorkspaceLayout>>;
}

export function validateReplayChartSettings(input: unknown): ReplayChartSettings | null {
  if (!input || typeof input !== 'object') return null;
  const value = input as { version?: unknown; labelUnits?: unknown; memory?: unknown; tagSide?: unknown; showNavigation?: unknown; phoneCandleChange?: unknown; executionHistory?: unknown; practiceConfirmations?: unknown; crosshairSync?: unknown; orderTicketPreferences?: unknown; indicatorPreferences?: unknown; marketFavorites?: unknown; liveLayouts?: unknown };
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
  if(value.phoneCandleChange!==undefined){
    if(typeof value.phoneCandleChange!=='boolean')return null;
    result.phoneCandleChange=value.phoneCandleChange;
  }
  if(value.executionHistory!==undefined){
    const h=value.executionHistory as Partial<ReplayExecutionHistorySettings>|null;
    if(!h||typeof h!=='object'||Array.isArray(h)||typeof h.enabled!=='boolean'||!['last','custom','all'].includes(String(h.mode))||typeof h.mode!=='string'||typeof h.count!=='number'||!Number.isSafeInteger(h.count)||h.count<1||h.count>20000||typeof h.connect!=='boolean'||typeof h.quantities!=='boolean')return null;
    result.executionHistory={enabled:h.enabled,mode:h.mode!,count:h.count,connect:h.connect,quantities:h.quantities};
  }
  if(value.crosshairSync!==undefined){
    if(value.crosshairSync!=='off'&&value.crosshairSync!=='time'&&value.crosshairSync!=='both')return null;
    result.crosshairSync=value.crosshairSync;
  }
  if(value.practiceConfirmations!==undefined){
    const confirmations=validatePracticeConfirmations(value.practiceConfirmations);
    if(!confirmations)return null;
    result.practiceConfirmations=confirmations;
  }
  if(value.orderTicketPreferences!==undefined){const prefs=validateOrderTicketPreferences(value.orderTicketPreferences);if(!prefs)return null;result.orderTicketPreferences=prefs;}
  if(value.indicatorPreferences!==undefined){
    const preferences=validateSharedIndicatorPreferences(value.indicatorPreferences);
    if(!preferences)return null;
    result.indicatorPreferences=preferences;
  }
  if(value.marketFavorites!==undefined){
    const favorites=validateMarketFavorites(value.marketFavorites);
    if(!favorites)return null;
    result.marketFavorites=favorites;
  }
  if(value.liveLayouts!==undefined){
    if(!object(value.liveLayouts)||Object.keys(value.liveLayouts).some(k=>!liveLayoutKind(k)))return null;
    result.liveLayouts={};
    for(const kind of ['demo','provider','provider-mobile'] as const){if(value.liveLayouts[kind]!==undefined){const layout=validateLiveWorkspaceLayout(value.liveLayouts[kind],kind);if(!layout)return null;result.liveLayouts[kind]=layout;}}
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
  if(!validated.memory||validated.tagSide===undefined||validated.showNavigation===undefined||validated.phoneCandleChange===undefined||validated.executionHistory===undefined||validated.practiceConfirmations===undefined||validated.crosshairSync===undefined||validated.orderTicketPreferences===undefined||validated.indicatorPreferences===undefined||validated.marketFavorites===undefined||validated.liveLayouts===undefined||validated.orderTicketPreferences?.practiceScenario===undefined){
    const prior=readReplayChartSettings(db,userId);
    if(!validated.memory&&prior?.memory)validated.memory=prior.memory;
    if(validated.tagSide===undefined&&prior?.tagSide!==undefined)validated.tagSide=prior.tagSide;
    if(validated.showNavigation===undefined&&prior?.showNavigation!==undefined)validated.showNavigation=prior.showNavigation;
    if(validated.phoneCandleChange===undefined&&prior?.phoneCandleChange!==undefined)validated.phoneCandleChange=prior.phoneCandleChange;
    if(validated.executionHistory===undefined&&prior?.executionHistory)validated.executionHistory=prior.executionHistory;
    if(validated.practiceConfirmations===undefined&&prior?.practiceConfirmations)validated.practiceConfirmations=prior.practiceConfirmations;
    if(validated.crosshairSync===undefined&&prior?.crosshairSync!==undefined)validated.crosshairSync=prior.crosshairSync;
    if(validated.orderTicketPreferences===undefined&&prior?.orderTicketPreferences)validated.orderTicketPreferences=prior.orderTicketPreferences;
    else if(validated.orderTicketPreferences&&validated.orderTicketPreferences.practiceScenario===undefined&&prior?.orderTicketPreferences?.practiceScenario)validated.orderTicketPreferences={...validated.orderTicketPreferences,practiceScenario:prior.orderTicketPreferences.practiceScenario};
    if(validated.indicatorPreferences===undefined&&prior?.indicatorPreferences)validated.indicatorPreferences=prior.indicatorPreferences;
    if(validated.marketFavorites===undefined&&prior?.marketFavorites!==undefined)validated.marketFavorites=prior.marketFavorites;
    if(validated.liveLayouts===undefined&&prior?.liveLayouts)validated.liveLayouts=prior.liveLayouts;
  }
  db.prepare(`INSERT INTO replay_chart_settings (user_id, settings_json, updated_at)
    VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET
    settings_json = excluded.settings_json, updated_at = excluded.updated_at`)
    .run(userId, JSON.stringify(validated), new Date().toISOString());
}

/** Merge one explicit membership edit transactionally, preserving other devices' changes. */
export function setMarketFavorite(db: Db, owner: string, key: unknown, favorite: unknown): string[] | null {
  if(!marketFavoriteKey(key)||typeof favorite!=='boolean')return null;
  return db.transaction(()=>{
    const current=readReplayChartSettings(db,owner)??{version:1 as const,labelUnits:['currency' as const]};
    const keys=new Set(current.marketFavorites??[]);
    if(favorite)keys.add(key);else keys.delete(key);
    const next=validateMarketFavorites([...keys]);
    if(!next)return null;
    saveReplayChartSettings(db,owner,{...current,marketFavorites:next});
    return next;
  })();
}
