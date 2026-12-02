function defaultJournalFilters(storage=typeof localStorage==='undefined'?null:localStorage){
 let evaluation='exclude';
 try{const saved=storage?.getItem('evalFilter');if(['all','exclude','only'].includes(saved))evaluation=saved;}catch{}
 return {periods:{trading:'all',backtesting:'all',practice:'all'},evaluation,trades:{searchTicker:'',sideFilters:[],filterTags:[],trackingView:'day'}};
}
function updateJournalFilters(settings,update,legacy=defaultJournalFilters()){
 return {...settings,journalFilters:update(settings.journalFilters||legacy)};
}
module.exports={defaultJournalFilters,updateJournalFilters};
