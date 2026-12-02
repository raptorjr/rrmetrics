const {test}=require('node:test');
const assert=require('node:assert/strict');
const {defaultJournalFilters,updateJournalFilters}=require('./journalFilterPreferences');
test('legacy evaluation preference is retained and invalid values fall back safely',()=>{
 assert.equal(defaultJournalFilters({getItem:()=> 'only'}).evaluation,'only');
 assert.equal(defaultJournalFilters({getItem:()=> 'invalid'}).evaluation,'exclude');
 assert.equal(defaultJournalFilters(null).periods.practice,'all');
});
test('periods and page-specific filters update without changing account or instrument scope',()=>{
 const base={version:1,mode:'trading',trading:['manual::a'],backtesting:[],instruments:{trading:['MGC'],backtesting:null}};
 const a=updateJournalFilters(base,old=>({...old,periods:{...old.periods,trading:'month-2026-12'}}));
 const b=updateJournalFilters(a,old=>({...old,periods:{...old.periods,practice:'month:13'}}));
 const c=updateJournalFilters(b,old=>({...old,trades:{...old.trades,filterTags:['a'],trackingView:'all',searchTicker:'MNQ'}}));
 assert.deepEqual(c.journalFilters.periods,{trading:'month-2026-12',backtesting:'all',practice:'month:13'});
 assert.deepEqual(c.journalFilters.trades,{searchTicker:'MNQ',sideFilters:[],filterTags:['a'],trackingView:'all'});
 assert.deepEqual(c.instruments,base.instruments);
 assert.deepEqual(c.trading,base.trading);
 assert.equal(a.journalFilters.periods.practice,'all');
 assert.equal(base.journalFilters,undefined);
});
