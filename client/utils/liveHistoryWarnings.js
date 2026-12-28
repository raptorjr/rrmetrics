// History coverage and live transport are separate concerns. The active
// status bar hosts one summary across every visible chart, including inactive
// panes. Healthy continuous history and an unrequested older 1m page are silent,
// and so are exchange holidays and reaching the start of the stored history.
function liveHistoryWarnings(panes){
 const issues=[];
 for(const pane of panes){
  const {history:h,loading,candleNotice}=pane,details=[];
  if(h?.error)details.push('History unavailable');
  if(h?.tailUnavailable)details.push('Native daily refresh unavailable');
  if(h?.representativeStatus==='exact-only')details.push('Exact delivery only — no valid rollover evidence');
  if(loading||h?.initialPending||h?.pending)details.push('History loading');
  if(h?.missingDays>0)details.push(h.missingDays+' missing weekday labels (not exchange holidays)');
  if(candleNotice&&/^Initial candle/.test(candleNotice))details.push(candleNotice);
  if(details.length)issues.push({pane:pane.index+1,symbol:pane.symbol,timeframe:pane.timeframe,details});
 }
 const label=issues.some(p=>p.details.some(s=>/unavailable/.test(s)))?'History unavailable':issues.some(p=>p.details.includes('History loading'))?'History loading':'History notice';
 return {label,issues};
}
module.exports={liveHistoryWarnings};
