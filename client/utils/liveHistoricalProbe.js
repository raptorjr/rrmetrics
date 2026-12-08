// Fixed sequential experiment. Do not replay private browser endpoints.
const contracts=['Q26','V26','Z26','G27'].map(x=>'CON.F.US.MGC.'+x);
const steps=['contract','1m','5m','1h','1d'];
const localCodes=['mirror_busy','mirror_cooldown','chart_budget'];
const wait=(ms,signal)=>new Promise((resolve,reject)=>{
 if(signal.aborted){reject(Error('Cancelled'));return;}
 const finish=()=>{signal.removeEventListener('abort',abort);resolve();};
 const timer=setTimeout(finish,ms);
 const abort=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);reject(Error('Cancelled'));};
 signal.addEventListener('abort',abort,{once:true});
});
async function runHistoricalProbe(request,signal,onProgress=()=>{},sleep=wait){
 const report={version:1,experiment:'MGC June 15 2026',referenceOhlc:[4375.7,4480,4371.4,4419.6],totalSteps:contracts.length*steps.length,results:[],stopped:null};
 for(const contractId of contracts)for(const step of steps){
  if(signal.aborted){report.stopped='cancelled';return report;}
  onProgress(report.results.length,report.totalSteps,contractId,step);
  let value;
  for(let attempt=0;attempt<3;attempt++){
   try{
    value=await request('market-history-probe',{probe:{contractId,step}},signal);
    if(!value||value.contractId!==contractId||value.step!==step||typeof value.status!=='string'){report.stopped='invalid-diagnostic-response';return report;}
    break;
   }catch(error){
    if(signal.aborted){report.stopped='cancelled';return report;}
    if(error.status===429&&localCodes.includes(error.code)&&attempt<2&&error.retryAfterMs<=35000){
     try{await sleep(error.retryAfterMs+250,signal);}catch{report.stopped='cancelled';return report;}
     continue;
    }
    report.stopped=error.status===429?(localCodes.includes(error.code)?'local-budget-or-busy':'provider-backoff'):[401,403,404].includes(error.status)?'access-unavailable':'request-failed';
    return report;
   }
  }
  report.results.push(value);
 }
 return report;
}
module.exports={runHistoricalProbe};
