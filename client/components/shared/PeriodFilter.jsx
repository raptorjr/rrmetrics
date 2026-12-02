const React = require('react');
const { useState, useEffect, useRef } = React;
const { MONTH_LABELS } = require('../../utils/periodUtils');
const Icons = require('./Icons');
const DateRangePicker = require('./DateRangePicker');

const PeriodFilter = ({ value, onChange, trades, virtualPeriods=null,inline=false,part=null,onClose }) => {
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const pickerRef = useRef(null);
  const isMonthSelected = typeof value === 'string' && (virtualPeriods?value.startsWith('month:'):value.startsWith('month-'));
  const isCustomRange = value && typeof value === 'object' && value.type === 'custom';

  const tradeYears = (() => {
    if(virtualPeriods)return [...new Set(virtualPeriods.map(p=>p.year))].sort((a,b)=>b-a);
    const years = new Set();
    (trades || []).forEach(t => years.add(new Date(t.exitTime).getFullYear()));
    if (years.size === 0) years.add(new Date().getFullYear());
    return Array.from(years).sort((a, b) => b - a);
  })();
  const [pickerYear, setPickerYear] = useState(()=>{
    if(isMonthSelected)return virtualPeriods?Math.floor((Number(value.slice(6))-1)/12)+1:Number(value.slice(6,10));
    if(virtualPeriods&&typeof value==='string'&&value.startsWith('year:'))return Number(value.slice(5));
    return tradeYears[0] || (virtualPeriods?1:new Date().getFullYear());
  });

  useEffect(() => {
    const handleClick = event => {
      if (pickerRef.current && !pickerRef.current.contains(event.target)) setShowMonthPicker(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const getLabel = () => {
    if (isMonthSelected) {
      if(virtualPeriods)return virtualPeriods.find(p=>p.sequence===Number(value.slice(6)))?.label||'Select Month';
      const match = value.match(/^month-(\d{4})-(\d{2})$/);
      if (match) return `${MONTH_LABELS[parseInt(match[2], 10) - 1]} ${match[1]}`;
    }
    return 'Select Month';
  };

  const monthsWithTrades = new Set();
  if(virtualPeriods){virtualPeriods.filter(p=>p.year===pickerYear).forEach(p=>monthsWithTrades.add((p.sequence-1)%12));}
  else (trades || []).forEach(trade => {
    const date = new Date(trade.exitTime);
    if (date.getFullYear() === pickerYear) monthsWithTrades.add(date.getMonth());
  });

  const monthStart = isMonthSelected && !virtualPeriods ? `${value.slice(6, 10)}-${value.slice(11, 13)}-01` : '';
  const monthEnd = isMonthSelected && !virtualPeriods ? (() => {
    const year = Number(value.slice(6, 10));
    const month = Number(value.slice(11, 13));
    return `${year}-${String(month).padStart(2, '0')}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
  })() : '';

  return (
    <div className={inline?"flex flex-wrap items-start gap-2 min-w-0":"flex items-center gap-2"}>
      {part!=='month'&&(virtualPeriods?<select aria-label="Virtual year" className="px-3 py-1.5 rounded-lg text-sm border border-border bg-bg-input text-text-primary" value={isMonthSelected?'month':value} onChange={e=>onChange(e.target.value)}>
        <option value="all">All time</option>
        {isMonthSelected&&<option value="month" disabled>Selected month</option>}
        {tradeYears.map(year=><option key={year} value={'year:'+year}>Year {year}</option>)}
      </select>:<DateRangePicker inline={inline} panelOnly={part==='date'} onClose={onClose}
        startDate={isCustomRange ? value.startDate : monthStart}
        endDate={isCustomRange ? value.endDate : monthEnd}
        onChange={({ startDate, endDate }) => onChange(startDate || endDate ? { type: 'custom', startDate, endDate } : 'all')}
      />)}
      {(!part||part==='month')&&<div className="relative max-w-full" ref={pickerRef}>
        {!part&&<button
          type="button"
          onClick={() => setShowMonthPicker(!showMonthPicker)}
          className={`flex items-center gap-1.5 px-3 h-[34px] text-sm font-medium rounded-lg border transition-all ${isMonthSelected ? 'bg-accent text-accent-text border-accent' : 'bg-bg-input text-text-secondary border-border hover:text-text-primary'}`}
        >
          <Icons.Calendar className="w-3.5 h-3.5" />
          {getLabel()}
        </button>}
        {(showMonthPicker||part==='month') && (
          <div className={"mt-1 bg-bg-surface border border-border rounded-xl p-4 w-[260px] max-w-full "+(inline?"":"absolute top-full left-0 z-50 shadow-lg")}>
            <div className="flex items-center justify-between mb-3">
              <button type="button" disabled={!!virtualPeriods&&pickerYear<=1} onClick={() => setPickerYear(pickerYear - 1)} className="p-1 rounded hover:bg-bg-input text-text-secondary transition-colors"><Icons.ChevronLeft className="w-4 h-4" /></button>
              <span className="text-sm font-semibold text-text-primary">{virtualPeriods?'Year '+pickerYear:pickerYear}</span>
              <button type="button" disabled={!!virtualPeriods&&pickerYear>=(tradeYears[0]||1)} onClick={() => setPickerYear(pickerYear + 1)} className="p-1 rounded hover:bg-bg-input text-text-secondary transition-colors"><Icons.ChevronRight className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {MONTH_LABELS.map((label, index) => {
                const monthValue = virtualPeriods?'month:'+((pickerYear-1)*12+index+1):`month-${pickerYear}-${String(index + 1).padStart(2, '0')}`;
                const active = value === monthValue;
                const hasTrades = monthsWithTrades.has(index);
                return (
                  <button key={index} type="button" disabled={!!virtualPeriods&&!hasTrades} onClick={() => { onChange(monthValue); setShowMonthPicker(false);onClose?.(); }}
                    className={`px-2 py-1.5 text-xs font-medium rounded-lg transition-all ${active ? 'bg-accent text-accent-text' : hasTrades ? 'bg-bg-input text-text-primary hover:bg-accent/20' : 'text-text-muted hover:bg-bg-input'}`}>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>}
    </div>
  );
};

module.exports = PeriodFilter;
