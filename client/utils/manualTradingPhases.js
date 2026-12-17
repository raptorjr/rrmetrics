// Monotonic local timing only. Action includes preview and any explicit
// review wait; submit excludes that wait but includes local evidence capture.
// Never subtract host wall clocks or infer a missing action timestamp.
function manualTradingPhases({actionStarted,submitStarted,at,phase}){
 if(!['ack','verification'].includes(phase)||!Number.isFinite(submitStarted)||!Number.isFinite(at)||at<submitStarted)return {};
 const suffix=phase==='ack'?'AckMs':'VerificationMs';
 const fields={['submitTo'+suffix]:Math.round(at-submitStarted)};
 if(Number.isFinite(actionStarted)&&actionStarted<=submitStarted)fields['actionTo'+suffix]=Math.round(at-actionStarted);
 return fields;
}
module.exports={manualTradingPhases};
