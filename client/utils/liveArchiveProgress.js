function archiveSearchPercent(task){
 if(!task||!Number.isFinite(task.searchedMs)||!Number.isFinite(task.searchBudgetMs)||task.searchBudgetMs<=0)return 0;
 return Math.max(0,Math.min(100,Math.floor(task.searchedMs/task.searchBudgetMs*100)));
}
function archiveDiscoveryLabel(d,enabled){
 if(d.stage==='complete')return d.candidateSegments>0?'Search finished':'Finished · no candidate';
 if(!enabled)return 'Paused · '+d.checked+'/'+d.total;
 if(d.stage==='queued')return 'Queued';
 return d.checked+'/'+d.total+' checked · '+(d.stage==='daily'?'Daily history':'Checking contracts');
}
function archiveCollectionLabel(m,enabled){
 if(!enabled)return 'Ongoing collection paused';
 if(m.collection.retired)return 'Previous delivery · collection finished';
 return ({'rate-limited':'Waiting for provider rate limit','session-unavailable':'Provider session unavailable','unavailable':'Collection retry pending','waiting':'Waiting for provider access or budget','backfill':'Last step: minute backfill','forward':'Last step: new candles','idle':m.minute.done?'Waiting for new candles':'Waiting for next search'}[m.collection.status]??'Waiting for collection');
}
function archiveDate(ms){
 if(!Number.isFinite(ms)||ms<=0)return 'Unknown';
 return new Date(ms).toISOString().slice(0,16).replace('T',' ')+' UTC';
}
module.exports={archiveSearchPercent,archiveDiscoveryLabel,archiveCollectionLabel,archiveDate};
