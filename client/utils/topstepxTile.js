// Texts of the TopstepX tile in Settings → Providers.
const ACCOUNT_TYPES=[['evaluation','Combine'],['xfa','XFA'],['live_funded','Live Funded'],['other','Practice']];
const HOUR=3600000;
// One line that says whether imports work. `tone` is 'ok', 'busy' or 'warning'.
function importStatus(conn,importing,formatTime,now=Date.now()){
 if(importing||conn.autoSyncStartedAt)return {tone:'busy',text:'Importing trades…'};
 if(conn.expired)return {tone:'warning',text:'TopstepX did not accept the saved sign-in. RR tries again by itself.'};
 if(conn.autoSyncLastError)return {tone:'warning',text:'Last import failed: '+conn.autoSyncLastError+(conn.autoSyncEnabled?' RR tries again by itself.':'')};
 const last=conn.lastTradeTime?'last trade '+formatTime(conn.lastTradeTime):'no trades yet',checked=Date.parse(conn.lastSyncTime??'');
 if(!Number.isFinite(checked))return {tone:'busy',text:'Nothing imported yet'};
 // The live connection checks once an hour; the timed check is faster.
 const fresh=conn.autoSyncEnabled&&now-checked<2*HOUR;
 return {tone:'ok',text:(fresh?'Up to date':'Last checked '+formatTime(conn.lastSyncTime))+' · '+last};
}
// What an account row says under its name.
function accountNote(a,configured){
 const trades=a.trades?a.trades.toLocaleString()+(a.trades===1?' trade':' trades'):'';
 if(a.importing)return 'Importing its trades…';
 if(a.active===false)return ['No longer active at TopstepX',trades].filter(Boolean).join(' · ');
 if(trades)return trades+(a.selected?'':' · import stopped');
 return a.isNew?'Tick to import its trades':configured&&a.selected?'No trades yet':a.name===a.providerName?'':a.providerName;
}
const resultText=r=>r.newTradesImported?r.newTradesImported+(r.newTradesImported===1?' new trade imported.':' new trades imported.'):'No new trades.';
module.exports={ACCOUNT_TYPES,importStatus,accountNote,resultText};
