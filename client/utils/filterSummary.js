const {MONTH_LABELS}=require('./periodUtils');
const {UNKNOWN}=require('./instrumentFilter');
function periodSummary(value,virtualPeriods=null){
 if(!value||value==='all')return 'All time';
 if(typeof value==='object'){
  const {startDate,endDate}=value;
  if(startDate&&endDate)return startDate===endDate?startDate:startDate+' – '+endDate;
  return startDate?'From '+startDate:endDate?'Until '+endDate:'All time';
 }
 if(virtualPeriods){
  if(value.startsWith('year:'))return 'Year '+value.slice(5);
  if(value.startsWith('month:'))return virtualPeriods.find(p=>p.sequence===Number(value.slice(6)))?.label||'Selected virtual month';
  return 'Selected virtual period';
 }
 const month=value.match(/^month-(\d{4})-(\d{2})$/);
 if(month&&MONTH_LABELS[Number(month[2])-1])return MONTH_LABELS[Number(month[2])-1]+' '+month[1];
 return ({thisMonth:'This month',lastMonth:'Last month',thisWeek:'This week',lastWeek:'Last week',last7:'Last 7 days',last30:'Last 30 days',last90:'Last 90 days'})[value]||'Selected period';
}
function instrumentSummary(value){
 if(value==null)return 'All instruments';
 if(!value.length)return 'No instruments';
 return value.length<=2?value.map(k=>k===UNKNOWN?'Unknown instrument':k).join(', '):value.length+' instruments';
}
function journalFilterSummary({period,virtualPeriods,instrumentSelection,evalFilter,showEval,extraSummary=[]}){
 return [
  {label:periodSummary(period,virtualPeriods),active:!!period&&period!=='all'&&periodSummary(period,virtualPeriods)!=='All time'},
  {label:instrumentSummary(instrumentSelection),active:instrumentSelection!=null},
  ...(showEval?[{label:evalFilter==='exclude'?'Excl. Evals':evalFilter==='only'?'Only Evals':'All trades',active:evalFilter==='exclude'||evalFilter==='only'}]:[]),
  ...extraSummary.filter(Boolean).map(label=>({label,active:true}))
 ];
}
module.exports={periodSummary,instrumentSummary,journalFilterSummary};
