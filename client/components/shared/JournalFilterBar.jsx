const React=require('react');
const FilterBar=require('./FilterBar');
const PeriodFilter=require('./PeriodFilter');
const InstrumentFilter=require('./InstrumentFilter');
const EvalFilterControl=require('./EvalFilterControl');
const {journalFilterSummary}=require('../../utils/filterSummary');
function JournalFilterBar({trades,period,onPeriodChange,virtualPeriods=null,instrumentSelection=null,onInstrumentChange,evalFilter,onEvalChange,extraSummary=[],onResetExtra,children}){
 const showEval=!!onEvalChange&&trades.some(t=>t.isEval);
 const summary=journalFilterSummary({period,virtualPeriods,instrumentSelection,evalFilter,showEval,extraSummary});
 const reset=()=>{onPeriodChange('all');onInstrumentChange?.(null);if(showEval)onEvalChange('all');onResetExtra?.();};
 return <FilterBar summary={summary} onReset={reset}>
  <div className="space-y-3">
   <div className="space-y-2">
    <p className="text-xs font-medium text-text-secondary">Period</p>
    <PeriodFilter inline value={period} onChange={onPeriodChange} trades={trades} virtualPeriods={virtualPeriods}/>
   </div>
   <div className="space-y-2">
    <p className="text-xs font-medium text-text-secondary">Instruments</p>
    <InstrumentFilter inline trades={trades} value={instrumentSelection} onChange={onInstrumentChange}/>
   </div>
  </div>
  {showEval&&<div className="border-t border-border pt-3 space-y-2">
   <p className="text-xs font-medium text-text-secondary">Evaluation trades</p>
   <div className="flex"><EvalFilterControl trades={trades} evalFilter={evalFilter} setEvalFilter={onEvalChange}/></div>
  </div>}
  {children&&<div className="border-t border-border pt-3 space-y-3">{children}</div>}
 </FilterBar>;
}
module.exports=JournalFilterBar;
