const React=require('react');
const FilterBar=require('./FilterBar');
const PeriodFilter=require('./PeriodFilter');
const InstrumentFilter=require('./InstrumentFilter');
const EvalFilterControl=require('./EvalFilterControl');
const {journalFilterSummary,periodSummary,instrumentSummary}=require('../../utils/filterSummary');
function JournalFilterBar({trades,period,onPeriodChange,virtualPeriods=null,instrumentSelection=null,onInstrumentChange,evalFilter,onEvalChange,extraSections=[],onResetExtra}){
 const showEval=!!onEvalChange&&(trades.some(t=>t.isEval)||evalFilter==='only');
 const summary=journalFilterSummary({period,virtualPeriods,instrumentSelection,evalFilter,showEval,extraSummary:extraSections.filter(s=>s.active).map(s=>s.label)});
 const reset=()=>{onPeriodChange('all');onInstrumentChange?.(null);if(showEval)onEvalChange('all');onResetExtra?.();};
 const month=typeof period==='string'&&(virtualPeriods?period.startsWith('month:'):period.startsWith('month-'));
 const year=virtualPeriods&&typeof period==='string'&&period.startsWith('year:');
 const dateActive=!month&&!year&&summary[0].active;
 const periodPanel=part=>close=><PeriodFilter inline part={part} onClose={close} value={period} onChange={onPeriodChange} trades={trades} virtualPeriods={virtualPeriods}/>;
 const sections=[
  {id:'date',label:virtualPeriods?(year?periodSummary(period,virtualPeriods):'Year'):(dateActive?periodSummary(period):'Date range'),active:virtualPeriods?!!year:dateActive,content:periodPanel('date')},
  {id:'month',label:month?periodSummary(period,virtualPeriods):'Month',active:month,content:periodPanel('month')},
  ...(onInstrumentChange?[{id:'instrument',label:instrumentSummary(instrumentSelection),active:instrumentSelection!==null,content:<InstrumentFilter inline trades={trades} value={instrumentSelection} onChange={onInstrumentChange}/>}]:[]),
  ...(showEval?[{id:'evaluation',label:evalFilter==='exclude'?'Excl. Evals':evalFilter==='only'?'Only Evals':'Evaluations',active:evalFilter!=='all',content:<div className="flex"><EvalFilterControl trades={trades} evalFilter={evalFilter} setEvalFilter={onEvalChange} forceVisible/></div>}]:[]),
  ...extraSections
 ];
 return <FilterBar summary={summary} sections={sections} onReset={reset}/>;
}
module.exports=JournalFilterBar;
