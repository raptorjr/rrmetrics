const URL='/api/backtesting/order-ticket-preferences';
const PRESET_MAX=150;
const validPresets=v=>Array.isArray(v)&&v.length===5&&v.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=PRESET_MAX);
const orderType=v=>['market','limit','stop_market','join'].includes(v)?v:'market';
const defaults=()=>[1,2,3,5,10];
const {validNativeEntryPreference}=require('./practiceNormalNativeEntry');
function restoredNativeEntry(settings,instrument){const v=settings?.live?.[instrument]?.nativeEntry;return validNativeEntryPreference(v)?{...v}:null;}
const {validBracketEntryPreference}=require('./practiceBracketTrading');
function restoredBracketEntry(settings,instrument){const v=settings?.live?.[instrument]?.bracketEntry;return validBracketEntryPreference(v)?{...v}:null;}
function restoredLiveTicket(settings,instrument,maxQuantity){
 const draft=settings?.live?.[instrument],q=draft?.quantity;
 return {quantity:Number.isSafeInteger(q)&&q>=1&&q<=maxQuantity?q:1,orderType:orderType(draft?.orderType),presets:validPresets(settings?.presets)?[...settings.presets]:defaults()};
}
function restoredPracticeScenario(settings){
 const saved=settings?.practiceScenario;
 // The source is the owner's input and is restored whenever it still parses.
 // A missing or mismatched diagnostic result is dropped on its own; it must
 // never cost the owner their scenario JSON.
 try{const reviewed=require('./practiceAutomatedSuite').parsePracticeTest(saved?.source),result=saved.result;
  const done=r=>r&&['passed','stopped',...(reviewed.kind==='suite'&&reviewed.suite.learning?['finished']:[])].includes(r.status);
  const usable=reviewed.kind==='suite'
   ?done(result)&&result.schema==='rr-practice-automated-suite-result-v1'&&result.name===reviewed.suite.name&&Array.isArray(result.scenarios)&&result.scenarios.every(r=>Array.isArray(r?.steps))
   :done(result)&&result.schema==='rr-practice-automated-result-v1'&&result.name===reviewed.plan.name&&Array.isArray(result.steps);
  return {source:saved.source,result:usable?result:null};
 }catch{return null;}
}
function choosePresets(settings,fallback){return validPresets(settings?.presets)?[...settings.presets]:validPresets(fallback)?[...fallback]:defaults();}
function createOrderTicketPreferencesClient(){
 let pending=Promise.resolve();
 async function request(fetcher,patch,signal){
  const response=await fetcher(URL,patch===undefined?{cache:'no-store',signal}:{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(patch)});
  if(!response.ok)throw Object.assign(Error('Could not '+(patch===undefined?'load':'save')+' order ticket preferences.'),{status:response.status});
  const {settings}=await response.json();
  if(!settings||typeof settings!=='object'||Array.isArray(settings))throw Error('Invalid order ticket preferences.');
  return settings;
 }
 return {
  load:(fetcher,signal)=>require('./recovery').boundedRead('ticket-preferences',signal,10000,async child=>{
   await pending;
   if(child.aborted)throw Error('Preference load cancelled.');
   return request(fetcher,undefined,child);
  }),
  save:(fetcher,patch)=>{const work=pending.then(()=>request(fetcher,patch));pending=work.catch(()=>{});return work;}
 };
}
const client=createOrderTicketPreferencesClient();
// A Combine or XFA has its own ticket values, so a size used on Practice never
// turns up there. Practice accounts share theirs per market. accountId: null
// for Practice.
const ticketSettings=(settings,accountId)=>accountId===null?settings:{...settings,live:settings?.liveAccounts?.[accountId]??{}};
module.exports={ticketSettings,restoredBracketEntry,restoredPracticeScenario,restoredNativeEntry,PRESET_MAX,validPresets,restoredLiveTicket,choosePresets,createOrderTicketPreferencesClient,loadTicketPreferences:client.load,saveTicketPreferences:client.save};
