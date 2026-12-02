const ReplayRiskNotice=require('../shared/ReplayRiskNotice');
const ReplayTradeReview=require('../shared/ReplayTradeReview');
const ReplayStrategyPanel=require('../shared/ReplayStrategyPanel');
const {evaluateChecklist,setAnswer,makeEvidence}=require('../../../server/src/shared/strategy-checklist');
const ReplayRiskPanel=require('../shared/ReplayRiskPanel');
const {riskRequest}=require('../shared/RiskProfileManager');
const {evaluateRisk,overrideRisk,increasesExposure,RULES,riskNotice}=require('../../utils/personalRisk');
const ConcentrationControls=require('../shared/ConcentrationControls');
const React = require('react');
const { useCallback, useEffect, useMemo, useRef, useState } = React;
const { createPortal } = require('react-dom');
const {useConfirm}=require('../shared/AppModal');
const {allowedMinutes,closestAllowedTime}=require('../../utils/replayAccountPresentation');
const { replayDatePopupPosition } = require('../../utils/replayDatePopup');
const { authFetch } = require('../../helper.js');
const { createReplayPageLoader } = require('../../utils/replayPageLoader');
const { practiceTimeLabel,practiceBarTransform,practiceMarkets,virtualDay }=require('../../utils/replayPracticeMask');
const ReplayTradeCanvasGrid = require('./ReplayTradeCanvasGrid').default;
const ReplayTradeHistory = require('../shared/ReplayTradeHistory');
const {preferredPracticeMarket,carryPracticeLayout}=require('../../utils/replayChartMarkets');
const {replayTradingDay,buildReplayStatistics}=require('../../utils/replayDailyStats');
const {
  getInstrumentSpec,
  normalizeOhlcvRows,
  applyReplayFill, advanceReplayOrders, seedReplayOrderPrice, replayBreakevenPrice,
  calculateTradePnl,
  calculateTradeStats,
  snapReplayPrice, validateReplayLevels, validateReplayEntry, validateReplayOrderDraft, updateReplayLevels, canMoveToBreakeven, replayOrderMenu,
} = require('../../utils/backtestingReplay');

const getCssColor = (name, fallback) => {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!value) return fallback;
  return value.startsWith('#') || value.startsWith('rgb') ? value : 'rgb(' + value + ')';
};

const formatMoney = value => (value < 0 ? '-$' : '$') + Math.abs(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatPrice = (value, decimals = 2) => Number(value).toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
const { formatDateEST, formatTimeEST, getDisplayTimeZone, getDateFormat, getTimeFormat } = require('../../utils/dateUtils');
const { nextGoToIndex } = require('../../utils/replayGoTo');
const { getSessionMarkets, isRangeWithinCoverage, aggregateCandles, timeframeSeconds, replaySpeedAtPercent, replaySpeedPercent, replayHourDuration, restoreReplaySpeed, replayStepBudget, resetReplayChartLayout } = require('../../utils/historicalReplay');

const formatBarTime = value => {
  const date = new Date(value * 1000);
  return `${formatDateEST(date)} ${formatTimeEST(date)}`;
};

const getZonedParts = (date, timeZone) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
};

const toDisplayDateTimeInput = value => {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const p = getZonedParts(date, getDisplayTimeZone());
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
};

const fromDisplayDateTimeInput = value => {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value || '');
  if (!match) return null;
  const [, year, month, day, hour, minute, second = '00'] = match;
  const target = Date.UTC(+year, +month - 1, +day, +hour, +minute, +second);
  const timeZone = getDisplayTimeZone();
  let timestamp = target;
  // Resolve the wall-clock value in the user's configured display timezone.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const p = getZonedParts(new Date(timestamp), timeZone);
    const represented = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    const difference = target - represented;
    timestamp += difference;
    if (difference === 0) break;
  }
  return new Date(timestamp);
};

const formatDisplayDateTimeInput = value => {
  const date = fromDisplayDateTimeInput(value);
  return date ? `${formatDateEST(date)} ${formatTimeEST(date)}` : 'Select date and time';
};

const ReplayDateTimePicker = ({ value, onChange, min, max, dateFormat, timeFormat }) => {
  const [open, setOpen] = useState(false);
  const pickerRef = useRef(null), popupRef=useRef(null), triggerRef=useRef(null);
  const [popupStyle,setPopupStyle]=useState({visibility:'hidden'});
  const [popupHost,setPopupHost]=useState(null);
  React.useLayoutEffect(()=>{
    if(!open)return;
    const popup=popupRef.current;
    // A manual popover enters the native top layer above its containing modal.
    // Keep the DOM inside that modal so its controls are not inert.
    if(popup?.showPopover && !popup.matches(':popover-open'))popup.showPopover();
    const place=()=>{
      const trigger=triggerRef.current,popup=popupRef.current;
      if(!trigger||!popup)return;
      setPopupStyle(replayDatePopupPosition(trigger.getBoundingClientRect(),popup.scrollHeight,window.innerWidth,window.innerHeight));
    };
    place();window.addEventListener('resize',place);window.addEventListener('scroll',place,true);
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(place):null;
    if(observer&&popupRef.current)observer.observe(popupRef.current);
    return()=>{window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true);observer?.disconnect();if(popup?.matches(':popover-open'))popup.hidePopover();};
  },[open]);
  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = event => {
      if (!pickerRef.current?.contains(event.target)&&!popupRef.current?.contains(event.target)) setOpen(false);
    };
    const handleKeyDown = event => {
      if (event.key === 'Escape') {event.preventDefault();event.stopPropagation();setOpen(false);triggerRef.current?.focus();}
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown,true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown,true);
    };
  }, [open]);
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const match = /^(\d{4})-(\d{2})/.exec(value || '');
    return match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)) : new Date();
  });
  useEffect(() => {
    const match = /^(\d{4})-(\d{2})/.exec(value || '');
    if (match) setVisibleMonth(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)));
  }, [value]);
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value || '');
  const year = parts ? Number(parts[1]) : 2000;
  const month = parts ? Number(parts[2]) : 1;
  const day = parts ? Number(parts[3]) : 1;
  const hour = parts ? Number(parts[4]) : 0;
  const minute = parts ? Number(parts[5]) : 0;
  const selectedDate = String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
  const minDate = min ? min.slice(0, 10) : '';
  const maxDate = max ? max.slice(0, 10) : '';
  const minMonth = minDate ? Number(minDate.slice(0, 4)) * 12 + Number(minDate.slice(5, 7)) - 1 : -Infinity;
  const maxMonth = maxDate ? Number(maxDate.slice(0, 4)) * 12 + Number(maxDate.slice(5, 7)) - 1 : Infinity;
  const monthIndex = visibleMonth.getUTCFullYear() * 12 + visibleMonth.getUTCMonth();
  const monthLabel = visibleMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const firstWeekday = (new Date(Date.UTC(visibleMonth.getUTCFullYear(), visibleMonth.getUTCMonth(), 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(visibleMonth.getUTCFullYear(), visibleMonth.getUTCMonth() + 1, 0)).getUTCDate();
  const calendarCells = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => index + 1)];
  while (calendarCells.length % 7) calendarCells.push(null);
  const pad = number => String(number).padStart(2, '0');
  const candidate = (nextDate, nextHour = hour, nextMinute = minute) => nextDate + 'T' + pad(nextHour) + ':' + pad(nextMinute) + ':00';
  const isAllowed = nextValue => (!min || nextValue >= min) && (!max || nextValue <= max);
  const update = nextValue => { if (isAllowed(nextValue)) onChange(nextValue); };
  const changeDate = nextDay => {
    const nextDate = visibleMonth.getUTCFullYear() + '-' + pad(visibleMonth.getUTCMonth() + 1) + '-' + pad(nextDay);
    let nextValue = candidate(nextDate);
    if (min && nextValue < min) nextValue = min;
    if (max && nextValue > max) nextValue = max;
    update(nextValue);
  };
  const setTime = (nextHour, nextMinute = minute) => {const value=closestAllowedTime(selectedDate,[nextHour],nextHour,nextMinute,min,max);if(value)update(value);};
  const hourAllowed=h=>allowedMinutes(selectedDate,h,min,max).length>0;
  const periodHours=period=>Array.from({length:12},(_,i)=>i+(period==='PM'?12:0));
  const actualHour=h=>timeFormat==='24h'?h:(h%12)+(hour>=12?12:0);
  const displayDate = (() => {
    if (!parts) return 'Select date and time';
    const date = new Date(Date.UTC(year, month - 1, day));
    if (dateFormat === 'dmy-dot') return pad(day) + '.' + pad(month) + '.' + year;
    if (dateFormat === 'dmy-slash') return pad(day) + '/' + pad(month) + '/' + year;
    if (dateFormat === 'mdy-slash') return pad(month) + '/' + pad(day) + '/' + year;
    if (dateFormat === 'ymd-dash') return year + '-' + pad(month) + '-' + pad(day);
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  })();
  const displayHour = timeFormat === '24h' ? hour : (hour % 12 || 12);
  const setHourDisplay = nextDisplayHour => {
    const nextHour = timeFormat === '24h' ? nextDisplayHour : (nextDisplayHour % 12) + (hour >= 12 ? 12 : 0);
    setTime(nextHour);
  };
  const setPeriod = period => {const wanted=(hour%12)+(period==='PM'?12:0);const value=closestAllowedTime(selectedDate,periodHours(period),wanted,minute,min,max);if(value)update(value);};
  const monthStepAllowed = direction => monthIndex + direction >= minMonth && monthIndex + direction <= maxMonth;
  return (
    <div ref={pickerRef} className="relative">
      <button ref={triggerRef} type="button" onClick={() => {if(!open){setPopupStyle({visibility:'hidden'});setPopupHost(triggerRef.current.closest('dialog[open]')||document.fullscreenElement||document.body);}setOpen(current => !current);}} className="w-full text-left bg-bg-input border border-border rounded-lg px-3 py-2 text-sm text-text-primary" aria-expanded={open}>
        {parts ? (displayDate + ' ' + (timeFormat === '24h' ? pad(hour) + ':' + pad(minute) : pad(displayHour) + ':' + pad(minute) + ' ' + (hour >= 12 ? 'PM' : 'AM'))) : 'Select date and time'}
      </button>
      {open && popupHost && createPortal(<div ref={popupRef} popover="manual" style={{...popupStyle,margin:0,right:'auto',bottom:'auto'}} className="fixed z-[1100] rounded-xl border border-border bg-bg-surface shadow-2xl p-3 overflow-y-auto text-text-primary" role="dialog" aria-label="Choose date and time">
        <div className="flex items-center justify-between mb-3">
          <button type="button" disabled={!monthStepAllowed(-1)} onClick={() => setVisibleMonth(new Date(Date.UTC(visibleMonth.getUTCFullYear(), visibleMonth.getUTCMonth() - 1, 1)))} className="px-2 py-1 rounded hover:bg-bg-input disabled:opacity-30" aria-label="Previous month">‹</button>
          <div className="text-sm font-semibold text-text-primary">{monthLabel}</div>
          <button type="button" disabled={!monthStepAllowed(1)} onClick={() => setVisibleMonth(new Date(Date.UTC(visibleMonth.getUTCFullYear(), visibleMonth.getUTCMonth() + 1, 1)))} className="px-2 py-1 rounded hover:bg-bg-input disabled:opacity-30" aria-label="Next month">›</button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-text-secondary mb-1">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(label => <div key={label} className="py-1">{label}</div>)}</div>
        <div className="grid grid-cols-7 gap-1">
          {calendarCells.map((calendarDay, index) => {
            if (!calendarDay) return <span key={'empty-' + index} />;
            const dateValue = visibleMonth.getUTCFullYear() + '-' + pad(visibleMonth.getUTCMonth() + 1) + '-' + pad(calendarDay);
            const disabled = (minDate && dateValue < minDate) || (maxDate && dateValue > maxDate);
            const selected = dateValue === selectedDate;
            return <button key={dateValue} type="button" disabled={Boolean(disabled)} onClick={() => changeDate(calendarDay)} className={'h-8 rounded-md text-xs ' + (selected ? 'bg-accent text-white font-semibold' : 'text-text-primary hover:bg-bg-input') + ' disabled:opacity-20 disabled:cursor-not-allowed'}>{calendarDay}</button>;
          })}
        </div>
        <div className="border-t border-border mt-3 pt-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary mb-2">Time · {timeFormat === '24h' ? '24-hour' : '12-hour'}</div>
          <div className="grid gap-2 items-center" style={{ gridTemplateColumns: timeFormat === '24h' ? '1fr auto 1fr' : '1fr auto 1fr 1fr' }}>
            <select aria-label="Hour" value={displayHour} onChange={event => setHourDisplay(Number(event.target.value))} className="min-w-0 bg-bg-input border border-border rounded-md px-2 py-2 text-sm text-text-primary">
              {(timeFormat === '24h' ? Array.from({length:24},(_,i)=>i) : Array.from({length:12},(_,i)=>i+1)).map(value => <option key={value} value={value} disabled={!hourAllowed(actualHour(value))}>{pad(value)}</option>)}
            </select>
            <span className="text-text-secondary">:</span>
            <select aria-label="Minute" value={minute} onChange={event => setTime(hour,Number(event.target.value))} className="min-w-0 bg-bg-input border border-border rounded-md px-2 py-2 text-sm text-text-primary">
              {Array.from({length:60},(_,i)=>i).map(value => <option key={value} value={value} disabled={!isAllowed(candidate(selectedDate,hour,value))}>{pad(value)}</option>)}
            </select>
            {timeFormat !== '24h' && <select aria-label="AM or PM" value={hour >= 12 ? 'PM' : 'AM'} onChange={event => setPeriod(event.target.value)} className="min-w-0 bg-bg-input border border-border rounded-md px-2 py-2 text-sm text-text-primary">{['AM','PM'].map(period=><option key={period} disabled={!periodHours(period).some(hourAllowed)}>{period}</option>)}</select>}
          </div>
        </div>
        <div className="flex justify-end mt-3"><button type="button" onClick={() => {setOpen(false);triggerRef.current?.focus();}} className="px-3 py-1.5 rounded-md text-xs font-medium bg-bg-input text-text-primary hover:bg-bg-page">Done</button></div>
      </div>,popupHost)}
    </div>
  );
};

const BacktestingReplayWorkspace = ({session, sessions = [], onSwitchSession, onExit}) => {
  const askConfirm=useConfirm();
  const saved = session.checkpoint;
  const priorSetup = saved ? null : session.priorSetup;
  const workspaceRef = useRef(null), chartCaptureRef = useRef(null), fingerprintRef = useRef('');
  const chartPendingRef=useRef(null);
  const revisionRef = useRef(session.revision), saveInFlight = useRef(null), lastSavedRef = useRef('');
  const exitRef = useRef(false), conflictRef = useRef(false), snapshotRef = useRef(null);
  const concentrationRef=useRef(null),concentrationQueue=useRef(new Map());
  const [concentrationWarning,setConcentrationWarning]=useState('');
  const [jumpRevision,setJumpRevision]=useState(0);
  const [restartLayout,setRestartLayout]=useState(null), [chartGeneration,setChartGeneration]=useState(0);
  const [chartReady,setChartReady] = useState(false), [saveError,setSaveError] = useState('');
  const [savingExit,setSavingExit] = useState(false), [fullscreen,setFullscreen] = useState(false);
  const [lockedMarket,setLockedMarket] = useState(!!saved), [showDetails,setShowDetails] = useState(false);
  const [statsScope,setStatsScope]=useState('today');
  const [managementObservations,setManagementObservations]=useState(saved?.managementObservations??[]);
  const managementRef=useRef(saved?.managementObservations??[]);
  const [reviewTrade,setReviewTrade]=useState(null),[reviewBusy,setReviewBusy]=useState(false);
  const reviewOpeningRef=useRef(false);
  const [reviewNotice,setReviewNotice]=useState(null);
  const [strategySelection,setStrategySelection]=useState(()=>({strategy:session.selectedStrategy??null,policy:session.strategyPolicy??'fixed',answers:session.selectedStrategy&&!session.strategyVersionChanged?saved?.strategyChecklist?.answers??[]:[]}));
  const strategySelectionRef=useRef(strategySelection);
  const [strategyUnavailable,setStrategyUnavailable]=useState(!!session.strategySelectionUnavailable);
  const strategyUnavailableRef=useRef(!!session.strategySelectionUnavailable);
  const strategyPromptRef=useRef(false);
  const strategyOverrideRef=useRef(false),[strategyArmed,setStrategyArmed]=useState(false);
  const disarmStrategy=()=>{strategyOverrideRef.current=false;setStrategyArmed(false);};
  const updateStrategySelection=next=>{strategySelectionRef.current=next;setStrategySelection(next);disarmStrategy();};
  const clearStrategyAnswers=()=>updateStrategySelection({...strategySelectionRef.current,answers:[]});
  const [riskProfile,setRiskProfile]=useState(session.riskProfile);
  const riskProfileRef=useRef(session.riskProfile);
  const riskEventsRef=useRef(saved?.riskEvents||[]);
  const riskResultRef=useRef({rows:[],events:riskEventsRef.current,day:null});
  const [riskRows,setRiskRows]=useState([]);
  const riskReadyRef=useRef(false);
  const [riskBusy,setRiskBusy]=useState(false);
  const riskNoticeRef=useRef(null),[notice,setNotice]=useState(null);
  const acknowledgeRisk=()=>{riskNoticeRef.current=null;setNotice(null);};
  const riskOverridePending=useRef(false),[riskSavePending,setRiskSavePending]=useState(false);
  useEffect(()=>{
    const update=()=>setFullscreen(document.fullscreenElement===workspaceRef.current);
    document.addEventListener('fullscreenchange',update);
    const old=document.body.style.overflow;document.body.style.overflow='hidden';
    return()=>{document.removeEventListener('fullscreenchange',update);document.body.style.overflow=old;};
  },[]);
  const [ticker, setTicker] = useState('NQ');
  const [executionWindow,setExecutionWindow]=useState(()=>({offset:0,bars:[]}));
  const {offset:candleOffset,bars:candles}=executionWindow;
  const [marketBaseCandles, setMarketBaseCandles] = useState([]); // legacy content-hash sessions only
  const [pagedSource,setPagedSource]=useState(null);
  const [currentIndex, setCurrentIndex] = useState(80);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(60);
  const [quantity, setQuantity] = useState(1);
  const [quantityPresets, setQuantityPresets] = useState([1, 2, 3, 5, 10]);
  const [editingPresets, setEditingPresets] = useState(false);
  const [presetDraft, setPresetDraft] = useState(['1', '2', '3', '5', '10']);
  const [orderType, setOrderType] = useState('market');
  const [orderPrice, setOrderPrice] = useState('');
  const [pendingOrder, setPendingOrder] = useState(null);
  const [position, setPosition] = useState(null);
  const [closedTrades, setClosedTrades] = useState(session.trades || []);
  const closedTradesRef = useRef(session.trades || []);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [importError, setImportError] = useState('');
  const [historicalDatasets, setHistoricalDatasets] = useState([]);
  const [selectedMarketKey, setSelectedMarketKey] = useState('');
  const [historicalLoading, setHistoricalLoading] = useState(false);
  const [bufferLoading,setBufferLoading]=useState(false), [bufferError,setBufferError]=useState('');
  const pageLoaderRef=useRef(null),bufferWorkRef=useRef(null),seekingRef=useRef(false);
  const offsetRef=useRef(0);
  const totalBarsRef=useRef(0);
  const [historicalTimeframe, setHistoricalTimeframe] = useState('1m');
  const historicalStart = session.startTime;
  const historicalEnd = session.endTime;
  
  const currentIndexRef = useRef(80);
  const candlesRef = useRef(candles);
  const barAt=index=>candlesRef.current[index-offsetRef.current];
  const loadedEnd=()=>offsetRef.current+candlesRef.current.length;
  const installWindow=(offset,bars)=>{offsetRef.current=offset;candlesRef.current=bars;setExecutionWindow({offset,bars});};
  const positionRef = useRef(null);
  const pendingOrderRef = useRef(null);
  const advanceOneRef = useRef(null);
  const orderSequence = useRef(0);

  const availableMarkets = useMemo(() => practiceMarkets(getSessionMarkets(historicalDatasets,Date.parse(session.startTime),Date.parse(session.endTime)).filter(m=>!session.developmentTest||m.instrument==='MNQ'),session), [historicalDatasets,session.startTime,session.endTime]);
  const selectedMarket = useMemo(() => availableMarkets.find(market => market.key === selectedMarketKey) || null, [availableMarkets, selectedMarketKey]);
  const carriedLayout = useMemo(()=>carryPracticeLayout(priorSetup,availableMarkets,selectedMarket),[priorSetup,availableMarkets,selectedMarket]);
  const baseTimeframe = selectedMarket?.baseTimeframe || '';
  const selectedCoverage = selectedMarket?.coverage.find(range=>isRangeWithinCoverage(Date.parse(session.startTime),Date.parse(session.endTime),range)) || null;

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await authFetch('/api/market-data/datasets');
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to load historical market-data catalogue.');
        if (cancelled) return;
        const datasets = data.datasets || [];
        setHistoricalDatasets(datasets);
        const markets = practiceMarkets(getSessionMarkets(datasets,Date.parse(session.startTime),Date.parse(session.endTime)).filter(m=>!session.developmentTest||m.instrument==='MNQ'),session);
        const preferred = saved ? markets.find(m=>m.key===saved.marketKey) : preferredPracticeMarket(markets,priorSetup?.marketKey) || markets.find(m=>m.instrument===ticker) || markets[0];
        if (!preferred) throw Error('Historical data for this session is unavailable. Saved trades are preserved; replay cannot continue.');
        if (saved && !preferred.availableTimeframes.includes(saved.timeframe)) throw Error('Saved execution timeframe is unavailable.');
        setHistoricalTimeframe(saved?.timeframe || preferred.baseTimeframe);
        setSelectedMarketKey(preferred.key);setTicker(preferred.instrument);
      } catch (loadError) {
        if (!cancelled) setImportError(loadError.message || 'Unable to load historical market-data catalogue.');
      }
    };
    load();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!selectedMarket || !baseTimeframe || !historicalStart || !historicalEnd) return undefined;
    const startTime = new Date(session.startTime);
    const endTime = new Date(session.endTime);
    if (!startTime || !endTime || !Number.isFinite(startTime.getTime()) || !Number.isFinite(endTime.getTime()) || !isRangeWithinCoverage(startTime.getTime(), endTime.getTime(), selectedCoverage)) return undefined;
    let cancelled = false;
    const controller=new AbortController();
    pageLoaderRef.current=null;bufferWorkRef.current=null;totalBarsRef.current=0;seekingRef.current=false;installWindow(0,[]);setPagedSource(null);
    setBufferError('');setBufferLoading(false);
    const timer = setTimeout(async () => {
      setHistoricalLoading(true);setChartReady(false);
      setImportError('');
      try {
        let baseCandles,normalized,fingerprint,barCount,offset=0;
        // Preserve existing content-hash checkpoints. New base-resolution sessions
        // use a stable index and load only the pages required at the replay position.
        if((!saved||saved.sourceMode==='paged-v1')&&historicalTimeframe===baseTimeframe){
          const loader=await createReplayPageLoader(selectedMarket,startTime,endTime,authFetch,controller.signal,undefined,practiceBarTransform(session,selectedMarket.instrument));
          if(saved&&(loader.fingerprint!==saved.fingerprint||loader.totalBars!==saved.barCount))throw Error('Historical source has changed. Saved trades remain available, but replay cannot safely resume.');
          const page=await loader.readPageAt(saved?.index??0);
          if(cancelled)return;
          normalized=page.bars;offset=page.firstIndex;baseCandles=[];fingerprint=loader.fingerprint;barCount=loader.totalBars;
          pageLoaderRef.current=loader;setPagedSource(loader);
        }else{
          const params = new URLSearchParams({ start: startTime.toISOString(), end: endTime.toISOString(), instrument: selectedMarket.instrument, timeframe: baseTimeframe });
          params.set('sourceSymbol', selectedMarket.sourceSymbol || '__none__');
          const response = await authFetch('/api/market-data/query?' + params.toString(),{signal:controller.signal});
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || 'Unable to prepare the selected historical market data.');
          if (cancelled) return;
          baseCandles = normalizeOhlcvRows(data.bars || []);
          const transform=practiceBarTransform(session,selectedMarket.instrument);if(transform)baseCandles=baseCandles.map(transform);
          normalized = historicalTimeframe === baseTimeframe ? baseCandles : aggregateCandles(baseCandles, historicalTimeframe);
          fingerprint=data.fingerprint;barCount=normalized.length;
        }
        if (barCount < 2 || !normalized.length) throw new Error('There are not enough historical bars in this period to start replay.');
        if (!/^[a-f0-9]{64}$/.test(fingerprint || '')) throw Error('Historical source fingerprint is missing.');
        if (saved && (fingerprint !== saved.fingerprint || barCount !== saved.barCount || normalized[saved.index-offset]?.time !== saved.time))
          throw Error('Historical source has changed. Saved trades remain available, but replay cannot safely resume.');
        fingerprintRef.current=fingerprint;totalBarsRef.current=barCount;setMarketBaseCandles(baseCandles);
        installWindow(offset,normalized);
        const index=saved?.index ?? 0;
        currentIndexRef.current=index;setCurrentIndex(index);setIsPlaying(false);
        positionRef.current=saved?.position ?? null;setPosition(positionRef.current);
        pendingOrderRef.current=saved?.pendingOrder ?? null;setPendingOrder(pendingOrderRef.current);
        closedTradesRef.current=session.trades || [];setClosedTrades(closedTradesRef.current);
        orderSequence.current=saved?.orderSequence ?? 0;
        setQuantity(saved?.quantity ?? (priorSetup?.marketKey?.split('::')[0]===selectedMarket.instrument?priorSetup.quantity:1) ?? 1);setQuantityPresets(saved?.quantityPresets ?? priorSetup?.quantityPresets ?? [1,2,3,5,10]);
        setOrderType(saved?.orderType ?? 'market');setOrderPrice(saved?.orderPrice ?? '');setSpeed(restoreReplaySpeed(saved||priorSetup,timeframeSeconds(historicalTimeframe)));
        setMessage(saved ? '' : 'Select your execution market before trading.');
      } catch (loadError) {
        if (!cancelled) { pageLoaderRef.current=null;totalBarsRef.current=0;setPagedSource(null);setMarketBaseCandles([]);installWindow(0,[]); setCurrentIndex(0); currentIndexRef.current = 0; setImportError(loadError.message || 'Unable to prepare historical market data.'); }
      } finally {
        if (!cancelled) setHistoricalLoading(false);
      }
    }, 350);
    return () => { cancelled = true; controller.abort();pageLoaderRef.current=null;bufferWorkRef.current=null;seekingRef.current=false;clearTimeout(timer); };
  }, [selectedMarketKey, baseTimeframe, historicalTimeframe, historicalStart, historicalEnd, selectedCoverage, historicalDatasets.length]);
  const spec = getInstrumentSpec(ticker);
  const currentCandle = candles[currentIndex-candleOffset];
  const replayTime = currentCandle ? currentCandle.time + timeframeSeconds(historicalTimeframe) : 0;
  const currentPrice = currentCandle ? currentCandle.close : 0;
  const intervalLabel=historicalTimeframe;
  const stats = useMemo(() => calculateTradeStats(closedTrades), [closedTrades]);
  const scopedStats=useMemo(()=>buildReplayStatistics(session.priorSessions||[],closedTrades,position,ticker,session.mode!=='practice'),[session.priorSessions,closedTrades,position,ticker,session.mode]);
  const tradingDay=replayTradingDay(currentCandle?.time);
  // For practice, prior months contribute to account totals but not Today.
  const todayStats=scopedStats.day(tradingDay);
  const statisticsViews={today:todayStats,session:scopedStats.session,account:scopedStats.account};
  const displayStats=statisticsViews[statsScope];
  const views=Object.values(statisticsViews);
  const needsClosedPnl=view=>view.realizedPnl==null||Math.abs(view.realizedPnl-view.netPnl)>=.005;
  // Reserve the optional rows whenever any scope needs them, so selecting a
  // different scope does not move the entire bottom-aligned statistics card.
  const reserveClosedPnl=views.some(needsClosedPnl);
  const reserveWarning=views.some(view=>view.realizedPnl==null);
  const reserveEmpty=views.some(view=>!view.total);
  const dayLabel=tradingDay&&session.mask?.hideDates?virtualDay(Date.parse(tradingDay+'T12:00:00Z'),session.startTime,'America/New_York'):tradingDay?new Date(tradingDay+'T00:00:00Z').toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'}):'Waiting for replay';
  const unrealizedPnl = position ? calculateTradePnl(position, currentPrice, spec.pointValue) : 0;
  const capitalExhausted=!position && Math.round((session.startingBalance+stats.netPnl)*100)<=0;
  const exhaustedNow=useCallback(()=>!positionRef.current && Math.round((session.startingBalance+closedTradesRef.current.reduce((sum,t)=>sum+t.pnl,0))*100)<=0,[session.startingBalance]);
  const totalBars=totalBarsRef.current;
  const atPeriodEnd=totalBars>0 && currentIndex>=totalBars-1;
  const periodFinished=atPeriodEnd && !position && !pendingOrder;
  const atPeriodEndNow=()=>totalBarsRef.current>0 && currentIndexRef.current>=totalBarsRef.current-1;
  const chartClockBlocked=()=>{const candle=barAt(currentIndexRef.current);return !!(candle&&chartPendingRef.current?.('clock',candle.time+timeframeSeconds(historicalTimeframe)));};
  const canSeek = !riskEventsRef.current.length && session.mode!=='practice' && !atPeriodEnd && !capitalExhausted && chartReady && !savingExit && !conflictRef.current && !position && !pendingOrder && closedTrades.length === 0;

  useEffect(() => { currentIndexRef.current = currentIndex; }, [currentIndex]);
  useEffect(() => { positionRef.current = position; }, [position]);
  useEffect(() => { pendingOrderRef.current = pendingOrder; }, [pendingOrder]);

  const requestNextPage=()=>{
    const loader=pageLoaderRef.current;
    if(!loader||loadedEnd()>=loader.totalBars||exitRef.current||conflictRef.current||seekingRef.current)return Promise.resolve(false);
    if(bufferWorkRef.current)return bufferWorkRef.current;
    const end=loadedEnd(), oldOffset=offsetRef.current;
    setBufferLoading(true);
    const work=(async()=>{
      try{
        const page=await loader.readPageAt(end);
        if(pageLoaderRef.current!==loader||seekingRef.current||loadedEnd()!==end||offsetRef.current!==oldOffset)return false;
        if(page.firstIndex!==end)throw Error('Replay pages are not consecutive.');
        installWindow(oldOffset,candlesRef.current.concat(page.bars));return true;
      }catch(e){if(pageLoaderRef.current===loader){setBufferError(e.message||'Unable to load next replay page.');setIsPlaying(false);}return false;}
      finally{if(pageLoaderRef.current===loader){bufferWorkRef.current=null;setBufferLoading(false);}}
    })();
    bufferWorkRef.current=work;return work;
  };
  useEffect(()=>{
    const loader=pageLoaderRef.current;
    if(!chartReady||historicalLoading||bufferError||bufferLoading||!loader||seekingRef.current||!barAt(currentIndex))return;
    // Drop complete execution pages behind the cursor; chart history is owned
    // by a separate consumer of the same immutable indexed source.
    // The chart may have evicted the page from its cache. The descriptor's
    // absolute first index is still available independently of price data.
    const first=loader.pageFirstIndexAt(currentIndex);
    if(first>offsetRef.current)installWindow(first,candlesRef.current.slice(first-offsetRef.current));
    if(loadedEnd()>=totalBars)return;
    const threshold=Math.min(10000,Math.max(250,Math.ceil(speed*30/Math.max(1,timeframeSeconds(historicalTimeframe)))));
    if(loadedEnd()-currentIndex-1<=threshold)void requestNextPage();
  },[chartReady,historicalLoading,bufferError,bufferLoading,candles.length,currentIndex,totalBars,speed,historicalTimeframe]);

  // Evaluate after every execution and at each new simulated trading day.
  // Refs keep batched replay steps and chart menu submissions synchronous.
  const syncRisk=useCallback((time,force=false)=>{
    const profile=riskProfileRef.current;
    if(!profile||!RULES.some(([id])=>profile.rules[id].mode!=='off')){
      if(riskResultRef.current.rows.length){riskResultRef.current={rows:[],events:riskEventsRef.current,day:null};setRiskRows([]);}
      return riskResultRef.current;
    }
    const day=replayTradingDay(time);
    if(!force&&riskResultRef.current.day===day)return riskResultRef.current;
    const result=evaluateRisk(profile,session,closedTradesRef.current,positionRef.current,ticker,time,riskEventsRef.current);
    const nextNotice=riskNotice(profile,riskEventsRef.current,result,riskNoticeRef.current);
    if(nextNotice!==riskNoticeRef.current){riskNoticeRef.current=nextNotice;setNotice(nextNotice);if(nextNotice.pause)setIsPlaying(false);}
    riskEventsRef.current=result.events;riskResultRef.current=result;setRiskRows(result.rows);
    const pending=pendingOrderRef.current;
    if(pending&&result.rows.some(r=>r.locked)&&increasesExposure(positionRef.current,pending.direction)){
      pendingOrderRef.current=null;setPendingOrder(null);
      setMessage('Working entry order cancelled by your personal risk limit.');
    }
    return result;
  },[session.startingBalance,ticker]);
  useEffect(()=>{
    if(chartReady&&!historicalLoading&&currentCandle){
      syncRisk(currentCandle.time,!riskReadyRef.current);riskReadyRef.current=true;
    }else riskReadyRef.current=false;
  },[chartReady,historicalLoading,currentCandle?.time,syncRisk]);

  const commitFill = useCallback((result, reason, price) => {
    if (result.error) { setError(result.error); return; }
    const phase=result.trade?'exit':!positionRef.current&&result.position?'entry':null;
    if(phase){
      const tradeId=result.trade?.id??result.position?.id;
      try{
        const observation=concentrationRef.current?.observe(tradeId,phase);
        if(observation)concentrationQueue.current.set(tradeId+'|'+phase,observation);
      }catch{/* Optional timing evidence must never interfere with a fill. */}
    }
    positionRef.current = result.position; setPosition(result.position);
    if (result.trade) {
      closedTradesRef.current=closedTradesRef.current.concat(result.trade);
      setReviewNotice(result.trade);
      setClosedTrades(closedTradesRef.current);
      setMessage('Position closed: ' + reason + ' · ' + formatMoney(result.trade.pnl));
      // Never let an adjustment survive a flat position.
      pendingOrderRef.current = null; setPendingOrder(null);
      if(exhaustedNow()){setIsPlaying(false);setMessage('Account capital exhausted. Save and exit to review your history.');}
    } else {
      setMessage(reason + ' @ ' + formatPrice(price, spec.decimals) + ' · ' + result.position.quantity + ' open');
    }
    setError('');
    const fillTime=result.trade?.exitTime??result.position?.fills?.at(-1)?.time;
    if(Number.isFinite(fillTime))syncRisk(fillTime,true);
  }, [spec.decimals,exhaustedNow,syncRisk]);

  const closePosition = useCallback((activePosition, exitPrice, exitTime, reason) => {
    const result = applyReplayFill(activePosition, {
      direction: activePosition.direction === 'long' ? 'short' : 'long', quantity: activePosition.quantity,
    }, exitPrice, exitTime, spec, reason);
    commitFill(result, reason, exitPrice);
  }, [spec, commitFill]);

  const advanceOne = useCallback(() => {
    if (exitRef.current || conflictRef.current || strategyPromptRef.current || riskNoticeRef.current?.pause || reviewOpeningRef.current || !chartReady || exhaustedNow()) {setIsPlaying(false);return;}
    setLockedMarket(true);
    const nextIndex = currentIndexRef.current + 1;
    const nextBar = barAt(nextIndex);
    // A temporarily exhausted buffer is not the end of the historical period.
    if (!nextBar) { if(atPeriodEndNow())setIsPlaying(false);return; }
    currentIndexRef.current = nextIndex; setCurrentIndex(nextIndex);
    syncRisk(nextBar.time);
    const result = advanceReplayOrders(positionRef.current, pendingOrderRef.current, nextBar, spec);
    if (result) {
      pendingOrderRef.current = result.pendingOrder; setPendingOrder(result.pendingOrder);
      if (result.error) setError(result.error);
      else commitFill(result, result.reason, result.price);
    }
    if (nextIndex >= totalBarsRef.current - 1) {
      setIsPlaying(false);
      pendingOrderRef.current=null;setPendingOrder(null);
      if(positionRef.current)closePosition(positionRef.current,nextBar.close,nextBar.time,'End of period');
      setMessage('Period complete. Save & exit to review the results.');
    }
  }, [spec, commitFill, closePosition,chartReady,exhaustedNow,syncRisk]);

  useEffect(() => { advanceOneRef.current = advanceOne; }, [advanceOne]);

  useEffect(() => {
    if (!isPlaying) return undefined;
    let last=performance.now(), carry=0;
    const interval = setInterval(() => {
      const now=performance.now();
      if(seekingRef.current||chartClockBlocked()||!barAt(currentIndexRef.current+1)){last=now;carry=0;return;}
      const step=replayStepBudget(now-last,carry,speed,timeframeSeconds(historicalTimeframe));last=now;carry=step.carry;
      for(let i=0;i<step.count && !!barAt(currentIndexRef.current+1);i++) {
        if(exitRef.current||conflictRef.current||seekingRef.current||strategyPromptRef.current||riskNoticeRef.current?.pause||reviewOpeningRef.current)break;
        advanceOneRef.current?.();
      }
    },50);
    return () => clearInterval(interval);
  }, [isPlaying, speed, historicalTimeframe]);

  // Forward-only jump. Run the exact same execution path while a position or
  // working order exists; when flat, no bar can create an execution by itself.
  const jumpToTime = async option => {
    if(!chartReady||historicalLoading||seekingRef.current||exitRef.current||conflictRef.current||strategyPromptRef.current||reviewOpeningRef.current||riskNoticeRef.current?.pause||exhaustedNow())return;
    setIsPlaying(false);
    const loader=pageLoaderRef.current;
    const origin=barAt(currentIndexRef.current);
    if(!origin)return;
    seekingRef.current=true;setHistoricalLoading(true);
    try{
      if(bufferWorkRef.current)await bufferWorkRef.current;
      let target=-1,targetPage=null;
      if(loader){
        // Search one source page at a time, without retaining its prices.
        let next=currentIndexRef.current+1;
        while(next<loader.totalBars){
          const page=await loader.readPageAt(next);
          if(pageLoaderRef.current!==loader||exitRef.current||conflictRef.current)return;
          const bars=[origin,...page.bars.slice(next-page.firstIndex)];
          const found=nextGoToIndex(bars,0,option.time,option.timeZone);
          if(found>0){target=next+found-1;targetPage=page;break;}
          next=page.firstIndex+page.bars.length;
        }
      }else target=nextGoToIndex(candlesRef.current,currentIndexRef.current,option.time,option.timeZone);
      if(target<0){setError('No later '+option.label+' with historical data in this session.');return;}
      setLockedMarket(true);setError('');
      // With a position/order, every underlying execution bar must be processed.
      while(currentIndexRef.current<target&&(positionRef.current||pendingOrderRef.current)){
        if(exitRef.current||conflictRef.current||exhaustedNow())return;
        const next=currentIndexRef.current+1;
        if(loader&&!barAt(next)){
          const page=await loader.readPageAt(next);
          if(pageLoaderRef.current!==loader||exitRef.current||conflictRef.current)return;
          // Keep the current candle accessible until advanceOne has moved.
          const previous=barAt(currentIndexRef.current);
          installWindow(next-1,[previous,...page.bars]);
        }
        const before=currentIndexRef.current;
        advanceOneRef.current?.();
        if(currentIndexRef.current===before)return;
        if(riskNoticeRef.current?.pause){setJumpRevision(v=>v+1);return;}
      }
      if(exhaustedNow()||exitRef.current||conflictRef.current||riskNoticeRef.current?.pause)return;
      if(loader&&!barAt(target))installWindow(targetPage.firstIndex,targetPage.bars);
      currentIndexRef.current=target;setCurrentIndex(target);setJumpRevision(v=>v+1);
    }catch(e){setBufferError(e.message||'Unable to load replay data.');}
    finally{seekingRef.current=false;setHistoricalLoading(false);}
  };

  const seekToIndex=async next=>{
    if(!canSeek||historicalLoading||seekingRef.current||exitRef.current||conflictRef.current||strategyPromptRef.current||!Number.isSafeInteger(next)||next<0||next>=totalBarsRef.current)return;
    setIsPlaying(false);
    const loader=pageLoaderRef.current;
    seekingRef.current=true;setHistoricalLoading(true);
    try{
      if(bufferWorkRef.current)await bufferWorkRef.current;
      if(!barAt(next)){
        if(!loader)return;
        const page=await loader.readPageAt(next);
        if(pageLoaderRef.current!==loader||exitRef.current||conflictRef.current||positionRef.current||pendingOrderRef.current||closedTradesRef.current.length)return;
        installWindow(page.firstIndex,page.bars);
      }
      if(exitRef.current||conflictRef.current||positionRef.current||pendingOrderRef.current||closedTradesRef.current.length)return;
      if(next>0)setLockedMarket(true);
      currentIndexRef.current=next;setCurrentIndex(next);setJumpRevision(v=>v+1);
    }catch(e){setBufferError(e.message||'Unable to load replay data.');}
    finally{seekingRef.current=false;setHistoricalLoading(false);}
  };
  const handleMarketChange = event => {
    if (lockedMarket || exitRef.current || seekingRef.current || historicalLoading) return;
    const market=availableMarkets.find(item=>item.key===event.target.value);
    if(!market)return;
    setChartReady(false);setIsPlaying(false);setHistoricalLoading(true);
    installWindow(0,[]);setMarketBaseCandles([]);setPagedSource(null);currentIndexRef.current=0;setCurrentIndex(0);
    setSelectedMarketKey(market.key);setTicker(market.instrument);setHistoricalTimeframe(market.baseTimeframe);
  };
  const latestCandle = () => barAt(currentIndexRef.current);
  const changeOrderType = type => {
    setOrderType(type);
    setOrderPrice(seedReplayOrderPrice(type, latestCandle()?.close, spec));
    setError('');
  };

  const resetOrderPrice = () => {
    if (pendingOrderRef.current) return;
    setOrderPrice(seedReplayOrderPrice(orderType, latestCandle()?.close, spec));
    setError('');
  };

  const openPosition = async (direction, options = {}) => {
    if(exhaustedNow()){setError('Account capital exhausted. Create a new account to continue trading.');return;}
    if(atPeriodEndNow()){setError('This historical period has ended. Save & exit to review the results.');return;}
    const candle = latestCandle();
    if (exitRef.current || conflictRef.current || seekingRef.current || strategyPromptRef.current || reviewOpeningRef.current || !chartReady || !candle || historicalLoading) { setError('Select an available historical market and period before placing a trade.'); return; }
    if(chartClockBlocked()){setError('Wait for the charts to synchronize before placing an order.');return;}
    if (pendingOrderRef.current) return;
    const active = positionRef.current;
    const parsedQuantity = Number(options.quantity ?? quantity);
    const type = options.type ?? orderType;
    const { triggerPrice, error: orderError } = validateReplayOrderDraft(active, direction, parsedQuantity, type, options.price ?? orderPrice, candle.close, spec);
    if (orderError) { setError(orderError); return; }
    if(increasesExposure(active,direction)&&(riskOverridePending.current||syncRisk(candle.time).rows.some(r=>r.locked))){setError('Personal risk lockout: new or increased exposure is disabled.');return;}
    const adds=increasesExposure(active,direction);
    if(adds&&riskNoticeRef.current?.pause)return;
    const selection=strategySelectionRef.current;
    let acknowledged=false;
    if(adds&&strategyUnavailableRef.current){setError('Saved strategy unavailable. Choose a strategy or No strategy before adding exposure.');return;}
    if(adds&&selection.strategy){
      const assessment=evaluateChecklist(selection.strategy.definition,selection.answers);
      const mode=selection.strategy.definition.enforcement;
      if(!assessment.eligible&&mode!=='off'){
        if(mode==='lock'&&!strategyOverrideRef.current){setError('Strategy entry restricted. Complete the checklist or explicitly allow one override.');return;}
        const source=fingerprintRef.current;
        disarmStrategy();strategyPromptRef.current=true;setIsPlaying(false);
        try{
          const missing=assessment.checks.filter(c=>c.kind!=='optional'&&c.satisfied!==true).map(c=>c.label+' ('+(c.satisfied===null?'unanswered':'not satisfied')+')');
          const optional=assessment.optionalCount&&assessment.optionalPercent<selection.strategy.definition.minimumOptionalPercent?'Optional confirmation: '+Math.floor(assessment.optionalPercent*10)/10+'% / '+selection.strategy.definition.minimumOptionalPercent+'%.':'';
          acknowledged=await askConfirm({title:mode==='lock'?'Override strategy for this order?':'Strategy entry warning',message:[selection.strategy.definition.name+' · v'+selection.strategy.version,'Your selected checklist requirements are not met.',...missing,optional,'Playback is paused. Continuing records your original answers and this acknowledgement. Personal risk limits still apply.'].filter(Boolean).join('\n'),confirmLabel:mode==='lock'?'Override and submit':'Continue and submit'});
        }catch(e){setError(e.message||'Could not acknowledge checklist.');return;}
        finally{strategyPromptRef.current=false;}
        if(!acknowledged)return;
        // A confirmation may outlive the order's original chart or execution state.
        if(exitRef.current||conflictRef.current||seekingRef.current||fingerprintRef.current!==source||latestCandle()?.time!==candle.time||positionRef.current!==active||pendingOrderRef.current||strategySelectionRef.current!==selection||atPeriodEndNow()||exhaustedNow()||chartClockBlocked()){setError('Order context changed. Review the current setup and submit again.');return;}
        if(riskOverridePending.current||syncRisk(candle.time).rows.some(r=>r.locked)){setError('Personal risk lockout: new or increased exposure is disabled.');return;}
        if(riskNoticeRef.current?.pause)return;
      }
    }
    concentrationRef.current?.resume();
    setLockedMarket(true);
    const orderId='replay-' + (++orderSequence.current);
    const strategyEvidence=adds?makeEvidence(selection.strategy,selection.answers,orderId,candle.time,acknowledged):null;
    const order = { id: orderId, direction, quantity: parsedQuantity, type, triggerPrice, stopPrice: null, targetPrice: null, positionId: active?.id ?? null, ...(strategyEvidence?{strategyEvidence}:{}) };
    setQuantity(parsedQuantity); setOrderType(type); setOrderPrice(type === 'market' ? '' : String(triggerPrice));
    if (type === 'market') {
      const reason = !active ? 'Market entry' : active.direction === direction ? 'Scale in' : 'Scale out';
      const result=applyReplayFill(active,order,candle.close,candle.time,spec,reason);
      commitFill(result, reason, candle.close);
      if(adds&&!result.error)clearStrategyAnswers();
    } else {
      pendingOrderRef.current = order; setPendingOrder(order);
      if(adds)clearStrategyAnswers();
      setMessage((direction === 'long' ? 'Buy' : 'Sell') + ' ' + type.replace('_', ' ') + ' order placed at ' + formatPrice(triggerPrice, spec.decimals) + '.');
      setError('');
    }
  };

  const applyPositionLevels = (id, changes) => {
    if (exitRef.current || conflictRef.current || seekingRef.current || !chartReady || chartClockBlocked()) return;
    const active = positionRef.current, candle = latestCandle();
    if (!active || active.id !== id || !candle) return;
    const result = updateReplayLevels(active, changes, candle.close, spec);
    if (result.error) { setError(result.error); return; }
    positionRef.current = result.position; setPosition(result.position);
    setError(''); setMessage('Position levels updated.');
  };

  const moveToBreakeven = () => {
    const active = positionRef.current, candle = latestCandle();
    if (!canMoveToBreakeven(active, candle?.close, spec)) return;
    applyPositionLevels(active.id, { stopPrice: replayBreakevenPrice(active, spec) });
  };

  const modifyPendingOrder = ({ orderId, newPrice }) => {
    if (exitRef.current || conflictRef.current || seekingRef.current || !chartReady || chartClockBlocked()) return;
    const order = pendingOrderRef.current, candle = latestCandle();
    if (!order || order.id !== orderId || !candle) return;
    const price = snapReplayPrice(newPrice, spec);
    const error = validateReplayEntry(order.direction, order.type, price, candle.close)
      || validateReplayLevels(order.direction, price, order.stopPrice, order.targetPrice);
    if (error) { setError(error); return; }
    const updated = { ...order, triggerPrice: price };
    pendingOrderRef.current = updated; setPendingOrder(updated);
    setOrderPrice(String(price)); setError(''); setMessage('Pending order moved.');
  };

  const cancelPendingOrder = (id) => {
    if (exitRef.current || conflictRef.current || seekingRef.current || !chartReady || chartClockBlocked()) return;
    if (!pendingOrderRef.current || pendingOrderRef.current.id !== id) return;
    pendingOrderRef.current = null; setPendingOrder(null); setError(''); setMessage('Pending order cancelled.');
  };

  const closeFromChart = (id) => {
    if (exitRef.current || conflictRef.current || seekingRef.current || !chartReady || chartClockBlocked()) return;
    const active = positionRef.current, candle = latestCandle();
    if (active?.id === id && candle) closePosition(active, candle.close, candle.time, 'Manual close');
  };

  const chartMenuItems = (context) => {
    const candle = latestCandle();
    if (exitRef.current || conflictRef.current || seekingRef.current || !chartReady || historicalLoading || !candle || context.price == null || exhaustedNow() || chartClockBlocked()) return [];
    const price = snapReplayPrice(context.price, spec);
    if (!Number.isFinite(price) || price <= 0) return [];
    const active = positionRef.current, pending = pendingOrderRef.current;
    if (active) {
      const items = [];
      if (price !== candle.close) {
        const stopSide = active.direction === 'long' ? price < candle.close : price > candle.close;
        const field = stopSide ? 'stopPrice' : 'targetPrice';
        const label = stopSide ? 'Stop loss' : 'Take profit';
        items.push({ label: (active[field] == null ? 'Set ' : 'Move ') + label + ' @ ' + formatPrice(price, spec.decimals),
          onSelect: () => applyPositionLevels(active.id, { [field]: price }) });
      }
      if (canMoveToBreakeven(active, candle.close, spec)) items.push({ label: 'Move stop to BE', onSelect: () => {
        const current = positionRef.current;
        if (current?.id === active.id) moveToBreakeven();
      } });
      if (pending) items.push({ label: 'Cancel pending order', onSelect: () => cancelPendingOrder(pending.id) });
      items.push({ label: 'Close position at market', onSelect: () => closeFromChart(active.id) });
      return items;
    }
    if (pending) return [{ label: 'Cancel pending order', onSelect: () => cancelPendingOrder(pending.id) }];
    const selected=strategySelectionRef.current;
    if(atPeriodEndNow()||strategyPromptRef.current||riskOverridePending.current||syncRisk(candle.time).rows.some(r=>r.locked)||strategyUnavailableRef.current||(selected.strategy?.definition.enforcement==='lock'&&!evaluateChecklist(selected.strategy.definition,selected.answers).eligible&&!strategyOverrideRef.current))return [];
    // A menu opened on a previous market/session must not submit after data changes.
    const source = fingerprintRef.current, menuTime=candle.time;
    return replayOrderMenu(price, candle.close, quantityPresets, quantity,
      value => formatPrice(value, spec.decimals), order => {
        if (fingerprintRef.current===source && latestCandle()?.time===menuTime) openPosition(order.direction, order);
      });
  };

  const adjustQuantity = delta => setQuantity(value => Math.max(1, Math.min(100, Number(value) + delta)));
  const savePresets = () => {
    const values = presetDraft.map(Number);
    if (values.some(value => !Number.isInteger(value) || value < 1 || value > 100)) { setError('Each preset must be a whole number from 1 to 100.'); return; }
    setQuantityPresets(values); setQuantity(values[0]); setEditingPresets(false); setError('');
  };

  const strategyReady=chartReady&&!historicalLoading&&!savingExit&&!riskBusy&&!conflictRef.current&&!atPeriodEnd&&!capitalExhausted;
  const canEditStrategy=strategyReady&&!pendingOrder;
  const canChangeStrategy=canEditStrategy&&!position;
  const chooseStrategy=(version,policy='fixed')=>{
    if(!chartReady||historicalLoading||exitRef.current||conflictRef.current||seekingRef.current||strategyPromptRef.current||positionRef.current||pendingOrderRef.current||atPeriodEndNow()||exhaustedNow())throw Error('Choose a strategy while flat and without working orders.');
    strategyUnavailableRef.current=false;setStrategyUnavailable(false);
    updateStrategySelection({strategy:version,policy,answers:[]});setIsPlaying(false);setError('');
  };
  const editStrategyAnswer=(id,answer)=>{
    if(!canEditStrategy||pendingOrderRef.current||strategyPromptRef.current||exitRef.current||conflictRef.current)return;
    const current=strategySelectionRef.current;
    updateStrategySelection({...current,answers:setAnswer(current.answers,id,answer)});
  };
  const observeManagement=(conditionId,answer)=>{
    const active=positionRef.current,selected=strategySelectionRef.current.strategy,candle=latestCandle();
    const evidence=active?.fills?.find(f=>f.kind==='entry')?.strategyEvidence;
    if(!strategyReady||!active||!selected||!candle||exitRef.current||conflictRef.current||seekingRef.current||strategyPromptRef.current||evidence?.strategyId!==selected.id||evidence.version!==selected.version||!selected.definition.conditions.some(c=>c.id===conditionId&&c.section==='management'))return;
    const previous=managementRef.current.filter(e=>e.tradeId===active.id&&e.conditionId===conditionId).at(-1);
    if((previous?.answer??'unknown')===answer)return;
    if(managementRef.current.length>=20000){setError('Management observation limit reached for this session. Use the post-trade review instead.');return;}
    managementRef.current=[...managementRef.current,{tradeId:active.id,conditionId,answer,time:candle.time}];setManagementObservations(managementRef.current);
  };
  const strategyAssessment=strategySelection.strategy?evaluateChecklist(strategySelection.strategy.definition,strategySelection.answers):null;
  const strategyBlocked=strategyUnavailable||(strategySelection.strategy?.definition.enforcement==='lock'&&!strategyAssessment?.eligible&&!strategyArmed);

  const realizedOpenPnl=position?.realizedPnl ?? 0;
  const realized=stats.netPnl+realizedOpenPnl, balance=session.startingBalance+realized;
  const accountStart=session.accountStartingBalance??session.startingBalance, accountRealized=balance-accountStart;
  snapshotRef.current=()=>{
    const candle=latestCandle();
    if(!chartReady||historicalLoading||seekingRef.current||!candle||!fingerprintRef.current)return null;
    const layout=chartCaptureRef.current?.();if(!layout)return null;
    return {checkpoint:{version:1,marketKey:selectedMarketKey,timeframe:historicalTimeframe,fingerprint:fingerprintRef.current,
      index:currentIndexRef.current,barCount:totalBarsRef.current,time:candle.time,orderSequence:orderSequence.current,
      ...(pageLoaderRef.current?{sourceMode:'paged-v1'}:{}),...(session.mask?{maskVersion:session.mask.version}:{}),
      quantity,quantityPresets,speed,speedMode:'time',orderType,orderPrice,position:positionRef.current,pendingOrder:pendingOrderRef.current,layout,...(riskEventsRef.current.length?{riskEvents:riskEventsRef.current}:{}),...(managementRef.current.length?{managementObservations:managementRef.current}:{}),...(strategySelectionRef.current.strategy?{strategyChecklist:{strategyId:strategySelectionRef.current.strategy.id,version:strategySelectionRef.current.strategy.version,...(strategySelectionRef.current.policy!=='fixed'?{policy:strategySelectionRef.current.policy}:{}),answers:strategySelectionRef.current.answers}}:strategyUnavailableRef.current&&saved?.strategyChecklist?{strategyChecklist:saved.strategyChecklist}:{})},trades:closedTradesRef.current};
  };
  const save=async({explicit=false}={})=>{
    if(conflictRef.current)return false;
    if(saveInFlight.current){await saveInFlight.current;if(conflictRef.current)return false;}
    let payload,key;
    try{
      if(chartPendingRef.current?.()){
        if(!explicit)return false;
        await chartPendingRef.current('wait');
        if(conflictRef.current)return false;
      }
      payload=snapshotRef.current?.();if(!payload){if(explicit)setSaveError('Could not save session: chart or replay data is not ready. Try Save & exit again.');return false;}key=JSON.stringify(payload);
    }
    catch(e){setSaveError('Could not capture session: '+e.message);return false;}
    const observations=[...concentrationQueue.current.entries()];
    if(key===lastSavedRef.current&&!observations.length){setSaveError('');return true;}
    setLockedMarket(true);
    const work=(async()=>{
      try{
        const response=await authFetch('/api/backtesting/replay-sessions/'+encodeURIComponent(session.id)+'/checkpoint',{
          method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,revision:revisionRef.current,...(observations.length?{concentrationObservations:observations.map(([,value])=>value)}:{})})});
        const data=await response.json();
        if(!response.ok){if(response.status===409){conflictRef.current=true;setIsPlaying(false);}throw Error(data.error||'Save failed.');}
        revisionRef.current=data.revision;lastSavedRef.current=key;
        if(riskOverridePending.current&&JSON.stringify(payload.checkpoint.riskEvents??[])===JSON.stringify(riskEventsRef.current)){riskOverridePending.current=false;setRiskSavePending(false);}
        for(const [observationKey,value] of observations){
          if(concentrationQueue.current.get(observationKey)===value)concentrationQueue.current.delete(observationKey);
        }
        if(data.concentrationIgnored)setConcentrationWarning('Some optional concentration observations could not be saved. Trade history was saved successfully.');
        setSaveError('');return true;
      }catch(e){setSaveError(e.message||'Save failed');return false;}
    })();
    saveInFlight.current=work;
    try{return await work;}finally{if(saveInFlight.current===work)saveInFlight.current=null;}
  };
  const saveRef=useRef(save);saveRef.current=save;
  const openTradeReview=async trade=>{
    if(reviewOpeningRef.current||exitRef.current||conflictRef.current||seekingRef.current||strategyPromptRef.current||riskNoticeRef.current?.pause||positionRef.current||pendingOrderRef.current)return;
    reviewOpeningRef.current=true;setReviewBusy(true);setIsPlaying(false);
    try{if(!await saveRef.current({explicit:true}))return;setReviewTrade(trade);setReviewNotice(old=>old?.id===trade.id?null:old);}
    finally{reviewOpeningRef.current=false;setReviewBusy(false);}
  };
  const canAssignRisk=chartReady&&!historicalLoading&&!savingExit&&!riskBusy&&!conflictRef.current&&!position&&!pendingOrder&&!capitalExhausted&&!atPeriodEnd;
  const assignRisk=async profile=>{
    if(exitRef.current||conflictRef.current||seekingRef.current||positionRef.current||pendingOrderRef.current||!chartReady||atPeriodEndNow()||exhaustedNow())throw Error('Pause at a ready, flat session without working orders.');
    exitRef.current=true;setRiskBusy(true);setIsPlaying(false);
    try{
      if(!(await save({explicit:true})))throw Error('Save the current session before changing the profile.');
      const data=await riskRequest('/api/backtesting/replay-sessions/'+encodeURIComponent(session.id)+'/risk-profile','PUT',{revision:revisionRef.current,profile:{id:profile.id,version:profile.version}});
      revisionRef.current=data.revision;
      riskProfileRef.current=data.profile;setRiskProfile(data.profile);
      syncRisk(latestCandle()?.time,true);
      if(!(await save({explicit:true})))throw Error('Profile assigned, but risk evidence could not be saved. Check the save error.');
    }finally{exitRef.current=false;setRiskBusy(false);}
  };
  const overridePersonalRisk=async reason=>{
    if(exitRef.current||conflictRef.current||seekingRef.current||!chartReady)throw Error('Replay is not ready.');
    const candle=latestCandle();if(!candle)throw Error('Replay is not ready.');
    exitRef.current=true;setRiskBusy(true);setIsPlaying(false);
    try{
      const current=syncRisk(candle.time,true);
      if(!current.rows.some(r=>r.locked))return;
      riskEventsRef.current=overrideRisk(riskProfileRef.current,current,candle.time,reason);
      riskOverridePending.current=true;setRiskSavePending(true);
      syncRisk(candle.time,true);
      if(!(await save({explicit:true})))throw Error('Could not save your override. Keep this session open and retry saving.');
    }finally{exitRef.current=false;setRiskBusy(false);}
  };
  useEffect(()=>{
    if(!chartReady||(!lockedMarket&&!strategySelection.strategy))return;
    const timer=setInterval(()=>{if(!exitRef.current&&!conflictRef.current&&!saveInFlight.current)void saveRef.current();},5000);
    return()=>clearInterval(timer);
  },[chartReady,lockedMarket,strategySelection.strategy]);
  useEffect(()=>{
    const warn=e=>{if(exitRef.current)return;let dirty=true;try{const snapshot=snapshotRef.current?.();dirty=!snapshot||JSON.stringify(snapshot)!==lastSavedRef.current;}catch{}if(dirty){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
  },[]);
  const saveExit=async(nextSessionId=null)=>{
    if(savingExit||exitRef.current||seekingRef.current||strategyPromptRef.current||reviewOpeningRef.current)return;
    const navigate=async()=>{
      if(document.fullscreenElement===workspaceRef.current)try{await document.exitFullscreen();}catch{}
      if(nextSessionId)await onSwitchSession(nextSessionId);else onExit();
    };
    exitRef.current=true;setIsPlaying(false);setSavingExit(true);
    if(!chartReady&&!saveInFlight.current){
      if(await askConfirm({title:'Leave without saving?',message:'Leave this session without changing its saved state?',danger:true,confirmLabel:'Leave session'})){
        try{await navigate();return;}catch(e){setError(e.message||'Could not open session.');}
      }
      exitRef.current=false;setSavingExit(false);return;
    }
    const ok=await save({explicit:true});
    if(ok){try{await navigate();return;}catch(e){setError(e.message||'Could not open session.');}}
    exitRef.current=false;setSavingExit(false);
  };
  const restartSession=async()=>{
    if(session.mode==='practice'||atPeriodEndNow()||!chartReady||savingExit||exitRef.current||seekingRef.current||conflictRef.current||strategyPromptRef.current||exhaustedNow()||chartPendingRef.current?.())return;
    setIsPlaying(false);
    if(!(await askConfirm({title:'Restart replay session?',message:'This permanently clears its simulated trades, open position and working orders and restores the starting balance. Chart drawings are cleared; layout and indicators are kept.',danger:true,confirmLabel:'Restart session'})))return;
    if(session.mode==='practice'||atPeriodEndNow()||!chartReady||savingExit||exitRef.current||seekingRef.current||conflictRef.current||exhaustedNow())return;
    exitRef.current=true;setIsPlaying(false);setSavingExit(true);
    try{
      if(saveInFlight.current)await saveInFlight.current;
      if(conflictRef.current)throw Error('Session changed on another device.');
      const payload=snapshotRef.current?.();
      if(!payload)throw Error('Session is not ready.');
      const loader=pageLoaderRef.current;
      if(bufferWorkRef.current)await bufferWorkRef.current;
      const firstPage=loader?await loader.readPageAt(0):null;
      const checkpoint={...payload.checkpoint,index:0,time:firstPage?firstPage.bars[0].time:candlesRef.current[0].time,position:null,pendingOrder:null,orderType:'market',orderPrice:''};delete checkpoint.riskEvents;delete checkpoint.managementObservations;if(checkpoint.strategyChecklist)checkpoint.strategyChecklist={...checkpoint.strategyChecklist,answers:[]};
      checkpoint.layout=resetReplayChartLayout(checkpoint.layout);
      const response=await authFetch('/api/backtesting/replay-sessions/'+encodeURIComponent(session.id)+'/checkpoint',{
        method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:revisionRef.current,restart:true,checkpoint,trades:[]})});
      const data=await response.json();
      if(!response.ok){if(response.status===409)conflictRef.current=true;throw Error(data.error||'Restart failed.');}
      revisionRef.current=data.revision;lastSavedRef.current=JSON.stringify({checkpoint,trades:[]});
      positionRef.current=null;pendingOrderRef.current=null;closedTradesRef.current=[];concentrationQueue.current.clear();setConcentrationWarning('');riskEventsRef.current=[];riskOverridePending.current=false;setRiskSavePending(false);riskResultRef.current={rows:[],events:[],day:null};setRiskRows([]);riskReadyRef.current=false;acknowledgeRisk();managementRef.current=[];setManagementObservations([]);setReviewNotice(null);
      setPosition(null);setPendingOrder(null);setClosedTrades([]);setOrderType('market');setOrderPrice('');clearStrategyAnswers();
      if(firstPage)installWindow(0,firstPage.bars);
      currentIndexRef.current=0;setCurrentIndex(0);setLockedMarket(true);setSaveError('');
      setError('');setMessage('');
      setRestartLayout(checkpoint.layout);setChartReady(false);setChartGeneration(v=>v+1);
    }catch(e){setSaveError(e.message||'Restart failed');setError(e.message||'Restart failed');}
    finally{exitRef.current=false;setSavingExit(false);}
  };
  const toggleFullscreen=async()=>{
    try{if(document.fullscreenElement===workspaceRef.current)await document.exitFullscreen();else await workspaceRef.current.requestFullscreen();}
    catch{setError('Fullscreen is not available in this browser.');}
  };
  const statsProfitFactor = displayStats.profitFactor == null
    ? (displayStats.grossProfit > 0 ? '∞' : '—')
    : displayStats.profitFactor.toFixed(2);

  return createPortal(
    <div ref={workspaceRef} data-replay-workspace="true" className="fixed inset-0 z-[9999] bg-bg-page text-text-primary flex flex-col overflow-hidden" style={{height:'100dvh'}}>
      <header className="shrink-0 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-border bg-bg-surface px-3 py-2">
        <div className="min-w-0">
          <button type="button" disabled={savingExit||historicalLoading} onClick={()=>void saveExit()} className="w-[7.5rem] max-w-full whitespace-nowrap overflow-hidden text-ellipsis rounded-lg border border-border bg-bg-input px-3 py-1.5 text-sm font-semibold disabled:opacity-40" title="Save & exit">← {savingExit?'Saving…':'Save & exit'}</button>
        </div>
        <div className="min-w-0 overflow-x-auto">
          <div data-replay-account-group="true" className="flex w-max mx-auto items-center gap-4 whitespace-nowrap text-xs bg-bg-input border border-border rounded-lg px-3 py-1.5">
            <select aria-label="Switch replay session" disabled={savingExit||conflictRef.current} value={session.id} onChange={e=>void saveExit(e.target.value)} title={session.accountName+' · '+session.name} className="shrink-0 bg-bg-input rounded px-2 py-1 text-sm font-semibold disabled:opacity-40">
              <option value={session.id}>{session.accountName} · {session.name}</option>{sessions.filter(s=>s.id!==session.id).map(s=><option key={s.id} value={s.id}>{s.accountName} · {s.name}</option>)}
            </select>
            <div aria-hidden="true" className="self-stretch w-px bg-border"/>
            {[['Starting',accountStart],['Balance',balance],['Equity',balance+unrealizedPnl],['Realized P/L',accountRealized],['Unrealized P/L',unrealizedPnl]].map(([label,value])=><div key={label}><span className="text-text-secondary mr-2">{label}</span><strong className={label.includes('P/L')?(value<0?'text-negative':'text-positive'):'text-text-primary'}>{formatMoney(value)}</strong></div>)}
          </div>
        </div>
        <div className="flex min-w-0 justify-end items-center gap-2">
          <button type="button" onClick={toggleFullscreen} className="shrink-0 bg-bg-input border border-border rounded-lg px-2 py-1.5 text-sm" aria-label={fullscreen?'Exit fullscreen':'Fullscreen'} title={fullscreen?'Exit fullscreen':'Fullscreen'}>{fullscreen?'↙':'⛶'}</button>
        </div>
      </header>
      {concentrationWarning&&<div className="shrink-0 px-3 py-1 text-xs text-warning" role="status">{concentrationWarning} <button type="button" className="underline" onClick={()=>setConcentrationWarning('')}>Dismiss</button></div>}
      {saveError&&<div className="shrink-0 px-3 py-2 text-xs text-negative" role="alert">{saveError}</div>}
      {capitalExhausted&&<div className="shrink-0 px-3 py-2 text-xs text-negative" role="status">Account capital exhausted. Trading and restart are disabled. Save &amp; exit to review this session or create a new account.</div>}
      {periodFinished&&<div className="shrink-0 px-3 py-2 text-xs text-positive" role="status">{session.mode==='practice'?'Practice month complete. Save & exit to review the results and take a break before starting the next month.':'Backtest complete. Save & exit to review the results.'}</div>}
      {bufferError&&<div className="shrink-0 px-3 py-2 text-xs text-negative" role="alert">{bufferError} <button type="button" className="underline" onClick={()=>{setBufferError('');void requestNextPage();}}>Retry loading</button></div>}
      {importError&&<div className="shrink-0 px-3 py-2 text-xs text-negative" role="alert">{importError}</div>}
      {conflictRef.current&&<div className="shrink-0 px-3 py-2 text-xs text-negative">Session changed on another device. Saving is blocked. <button onClick={async()=>{if(await askConfirm({title:'Discard unsaved changes?',message:'Discard unsaved changes on this device and return to the session list?',danger:true,confirmLabel:'Discard changes'}))onExit();}} className="underline">Return to session list</button></div>}
      <div className="flex-1 min-h-0 grid grid-cols-[minmax(0,1fr)_300px] gap-1 overflow-hidden" inert={savingExit||conflictRef.current?true:undefined}>

        <div className="bg-bg-surface flex flex-col min-h-0 overflow-hidden min-w-0">
          <div className="shrink-0 flex items-center justify-between gap-3 px-3 py-1 border-b border-border">
            <div>
              <div className="flex items-center gap-2"><span className="text-xs text-text-secondary">Execution instrument</span><select aria-label="Execution market" value={selectedMarketKey} onChange={handleMarketChange} disabled={lockedMarket||historicalLoading||!availableMarkets.length} className="bg-bg-input rounded px-2 py-1 text-sm text-text-primary">{availableMarkets.map(m=><option key={m.key} value={m.key}>{m.label}</option>)}</select><span className="text-xs text-text-secondary">{intervalLabel} execution</span>{session.mask&&<span className="text-xs text-text-secondary" title={[session.mask.hideDates?'Historical dates hidden':'',session.mask.shiftPrices?'Price levels shifted':''].filter(Boolean).join(' · ')}>Blind practice</span>}</div>
            </div>
            <div className="text-right">
              <div className="font-mono text-text-primary text-lg">{formatPrice(currentPrice, spec.decimals)}</div>
              <div className="text-text-secondary text-[11px]">Last revealed close</div>
            </div>
          </div>
          <div className="relative flex flex-1 min-h-0 min-w-0">
          <ReplayTradeCanvasGrid
            key={(selectedMarketKey || 'loading')+'|'+chartGeneration}
            ticker={ticker} executionMarket={selectedMarket} markets={availableMarkets} historicalStart={historicalStart} historicalEnd={historicalEnd} practiceSession={session}
            fullHeight={true} captureRef={chartCaptureRef} pendingRef={chartPendingRef} restoreLayout={restartLayout || saved?.layout || carriedLayout} freshLayout={!!(!restartLayout&&!saved&&carriedLayout)} onReady={setChartReady} onRestoreError={setImportError}
            timeframe={historicalTimeframe}
            availableTimeframes={selectedMarket?.availableTimeframes}
            baseCandles={marketBaseCandles}
            pagedSource={pagedSource}
            pagedMode={!!baseTimeframe&&historicalTimeframe===baseTimeframe&&(!saved||saved.sourceMode==='paged-v1')}
            replayTime={replayTime}
            baseTimeframe={baseTimeframe}
            position={position} closedTrades={closedTrades}
            pendingOrder={pendingOrder}
            spec={spec}
            currentPrice={currentPrice}
            onGoTo={jumpToTime} jumpRevision={jumpRevision}
            chartMenuItems={chartMenuItems}
            onOrderModify={modifyPendingOrder}
            onOrderCancel={({ orderId }) => cancelPendingOrder(orderId)}
            onPositionModify={({ positionId, stopLoss, takeProfit }) => applyPositionLevels(positionId, { stopPrice: stopLoss, targetPrice: takeProfit })}
            onPositionClose={({ positionId }) => closeFromChart(positionId)}
          />
          {!chartReady && <div className="absolute inset-0 z-30 flex items-center justify-center bg-bg-page/90"><div role="status" className="text-center text-sm text-text-secondary space-y-3">{!importError&&<div className="mx-auto h-8 w-8 border-2 border-accent border-t-transparent rounded-full animate-spin"/>}<div className="font-semibold text-text-primary">{importError?'Historical replay unavailable':historicalLoading||!candles.length?'Loading historical market data…':'Restoring chart layout…'}</div><p>{importError||'Preparing the selected period. Playback will be ready when loading is complete.'}</p></div></div>}
          </div>
          <div className="shrink-0 px-3 py-2 border-t border-border space-y-1">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <ConcentrationControls controllerRef={concentrationRef} ready={chartReady&&!historicalLoading&&!savingExit&&!periodFinished&&!capitalExhausted&&!bufferError&&!conflictRef.current}
                playing={isPlaying} unsafe={!!position||!!pendingOrder} onPause={()=>{
                  if(positionRef.current||pendingOrderRef.current||exitRef.current||conflictRef.current||seekingRef.current)return false;
                  setIsPlaying(false);return true;
                }}/>
              <div className="flex flex-col items-center gap-1">
              <div className="flex items-center justify-center gap-2">
              <button type="button" onClick={async () => {
                setIsPlaying(false);
                if (!canSeek || !(await askConfirm({title:'Jump to beginning?',message:'The chart will return to the first candle.',confirmLabel:'Jump to beginning'}))) return;
                if(positionRef.current||pendingOrderRef.current||closedTradesRef.current.length||exitRef.current||conflictRef.current)return;
                setIsPlaying(false);
                void seekToIndex(0);
              }} disabled={!candles.length || !canSeek || historicalLoading || currentIndex === 0} title="Jump to beginning" aria-label="Jump to beginning" className="w-10 h-10 inline-flex items-center justify-center rounded-lg border border-border text-text-secondary hover:text-text-primary disabled:opacity-30"><span aria-hidden="true" className="text-xl leading-none tracking-[-0.12em]">||◀</span></button>
              <button type="button" onClick={() => { if (!canSeek) return; void seekToIndex(Math.max(0, currentIndexRef.current - 1)); }} disabled={!candles.length || !canSeek || historicalLoading || currentIndex === 0} title="Previous candle" aria-label="Previous candle" className="w-10 h-10 inline-flex items-center justify-center rounded-lg border border-border text-text-secondary hover:text-text-primary disabled:opacity-30"><span aria-hidden="true" className="inline-block rotate-180 text-xl leading-none">▶|</span></button>
              <button type="button" onClick={() => {if(!isPlaying)concentrationRef.current?.resume();setLockedMarket(true);setIsPlaying(value => !value);}} disabled={reviewBusy || capitalExhausted || !chartReady || !candles.length || (!isPlaying && atPeriodEnd) || !!bufferError || historicalLoading} aria-label={isPlaying ? 'Pause replay' : 'Play replay'} className="w-10 h-10 inline-flex items-center justify-center rounded-lg bg-accent text-accent-text text-sm font-semibold disabled:opacity-40">{isPlaying ? 'Ⅱ' : '▶'}</button>
              <button type="button" onClick={async () => { concentrationRef.current?.resume();setIsPlaying(false); const before=currentIndexRef.current,loader=pageLoaderRef.current; if(!barAt(before+1))await requestNextPage();if(!seekingRef.current&&!chartClockBlocked()&&before===currentIndexRef.current&&loader===pageLoaderRef.current)advanceOneRef.current?.(); }} disabled={reviewBusy || capitalExhausted || !chartReady || !candles.length || atPeriodEnd || historicalLoading || !!bufferError} title="Next candle" aria-label="Next candle" className="w-10 h-10 inline-flex items-center justify-center rounded-lg border border-border text-text-secondary hover:text-text-primary disabled:opacity-30"><span aria-hidden="true" className="text-xl leading-none">▶|</span></button>
              <button type="button" onClick={restartSession} disabled={session.mode==='practice'||atPeriodEnd||capitalExhausted||!chartReady||savingExit||historicalLoading} title="Restart session and reset its simulated trades" aria-label="Restart session" className="w-10 h-10 inline-flex items-center justify-center rounded-lg border border-border text-text-secondary hover:text-text-primary disabled:opacity-30 text-xl">↺</button>
              </div>
              <div className="text-center text-xs font-medium text-text-primary tabular-nums whitespace-nowrap">{replayTime ? practiceTimeLabel(replayTime,session) : 'Waiting for historical data'}</div>
              </div>
              <div className="justify-self-end flex flex-col items-center gap-1 text-xs text-text-secondary">
              <div className="flex items-center gap-2">
                <label htmlFor="replay-speed" title="Simulated active-market time per real second. Closed-market gaps are skipped.">Speed</label>
                <input id="replay-speed" type="range" min="0" max="100" step="any" value={replaySpeedPercent(speed)} onChange={event=>setSpeed(replaySpeedAtPercent(Number(event.target.value)))} onKeyDown={event=>{if(['ArrowLeft','ArrowDown','ArrowRight','ArrowUp'].includes(event.key)){event.preventDefault();const direction=['ArrowLeft','ArrowDown'].includes(event.key)?-1:1;setSpeed(current=>Math.max(1,Math.min(1200,current+direction*Math.max(1,Math.round(current*.05)))));}}} className="w-24 sm:w-36 accent-accent" aria-valuetext={speed+' times real time'} title="1×–1200×; logarithmic scale"/>
                <span className="text-text-primary font-semibold tabular-nums min-w-[48px] text-right">{speed}×</span>
              </div>
              <span className="text-[11px] tabular-nums whitespace-nowrap text-center" title="Theoretical duration at the selected speed. Actual playback depends on data and processing performance.">1 market hour ≈ {replayHourDuration(speed)}</span>
              </div>
            </div>
            <input
              type="range"
              min="0"
              max={Math.max(0, totalBars - 1)}
              value={currentIndex}
              disabled={!candles.length || !canSeek || historicalLoading || !!bufferError}
              onChange={event => void seekToIndex(Number(event.target.value))}
              className="w-full accent-accent disabled:opacity-40"
              aria-label="Replay position"
              aria-valuetext={replayTime ? practiceTimeLabel(replayTime,session) : undefined}
            />
            <div className="flex justify-between text-xs text-text-secondary">
              <span>{candles.length ? practiceTimeLabel(pageLoaderRef.current?.firstTime??candles[0].time,session) : ''}</span>
              <span>{candles.length ? practiceTimeLabel((pageLoaderRef.current?.lastTime??candles[candles.length - 1].time)+timeframeSeconds(historicalTimeframe),session) : ''}</span>
            </div>
            {bufferLoading&&currentIndex>=candleOffset+candles.length-1&&<div role="status" className="text-center text-xs text-text-secondary">Loading more historical data…</div>}
            {!canSeek && <div className="text-xs text-text-secondary">{session.mode==='practice'?'Virtual practice is forward-only.':atPeriodEnd?'This period is complete.':'Rewind and seeking are disabled after a simulated trade to preserve execution history.'}</div>}
          </div>
        </div>

        <div className="min-h-0 overflow-y-auto flex flex-col gap-2 bg-bg-surface">
          <div className="bg-bg-surface border border-border rounded-lg p-3 space-y-3">
            <h3 className="text-text-primary font-semibold text-sm">Order entry</h3>
            <div className={orderType === 'market' ? 'grid grid-cols-1' : 'grid grid-cols-2 gap-2'}>
              <div><label className="block text-text-secondary text-[11px] font-semibold uppercase tracking-wider mb-1">Order type</label><select aria-label="Order type" value={orderType} disabled={!!pendingOrder} onChange={event => changeOrderType(event.target.value)} className="w-full bg-bg-input border border-border rounded-lg px-2 py-2 text-sm text-text-primary"><option value="market">Market</option><option value="limit">Limit</option><option value="stop_market">Stop Market</option></select></div>
              {orderType !== 'market' && <div><label className="block text-text-secondary text-[11px] font-semibold uppercase tracking-wider mb-1">Order price</label><div className="flex items-center gap-1"><input aria-label="Order price" type="number" step={spec.tickSize} value={orderPrice} disabled={!!pendingOrder} onChange={event => { setOrderPrice(event.target.value); setError(''); }} className="w-full min-w-0 bg-bg-input border border-border rounded-lg px-2 py-2 text-sm text-text-primary" placeholder="Price" /><button type="button" aria-label="Reset to current market price" title="Reset to current market price" disabled={!!pendingOrder || historicalLoading || !currentPrice} onClick={resetOrderPrice} className="shrink-0 w-7 h-9 rounded-lg border border-border text-text-secondary hover:text-text-primary disabled:opacity-40 flex items-center justify-center"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 7v5h-5M4 17v-5h5M6 8a7 7 0 0 1 11.5-2L20 9M4 15l2.5 3A7 7 0 0 0 18 16"/></svg></button></div></div>}
            </div>
            {orderType !== 'market' && <div className="flex items-center justify-between text-xs"><span className="text-text-secondary">Current market price</span><span className="text-text-secondary tabular-nums">{currentPrice > 0 ? formatPrice(currentPrice, spec.decimals) : '—'}</span></div>}
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => adjustQuantity(-1)} disabled={!!pendingOrder || quantity <= 1} className="w-7 h-8 shrink-0 rounded-full border border-border text-text-primary disabled:opacity-40" aria-label="Decrease contracts">−</button>
              <div className="flex flex-1 justify-center gap-1 min-w-0">{quantityPresets.map((preset, index) => <button key={index} type="button" onClick={() => setQuantity(preset)} disabled={!!pendingOrder} className={"min-w-0 flex-1 h-8 px-1 rounded-full text-xs font-semibold disabled:opacity-40 " + (quantity === preset ? 'bg-accent text-accent-text' : 'bg-bg-input text-text-secondary hover:text-text-primary')}>{preset}</button>)}</div>
              <button type="button" onClick={() => adjustQuantity(1)} disabled={!!pendingOrder || quantity >= 100} className="w-7 h-8 shrink-0 rounded-full border border-border text-text-primary disabled:opacity-40" aria-label="Increase contracts">+</button>
              <button type="button" onClick={() => { setPresetDraft(quantityPresets.map(String)); setEditingPresets(value => !value); }} disabled={!!pendingOrder} className="w-6 h-8 shrink-0 rounded-lg text-text-secondary hover:text-text-primary disabled:opacity-40" title="Edit contract presets" aria-label="Edit contract presets">✎</button>
            </div>
            {editingPresets && <div className="rounded-lg border border-border bg-bg-input p-3 space-y-2"><div className="text-xs font-semibold text-text-secondary">Contract presets</div><div className="grid grid-cols-5 gap-2">{presetDraft.map((value, index) => <input key={index} type="number" min="1" max="100" step="1" value={value} onChange={event => setPresetDraft(previous => previous.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} className="min-w-0 w-full rounded border border-border bg-bg-surface px-1 py-2 text-center text-sm text-text-primary" aria-label={"Preset " + (index + 1)} />)}</div><div className="flex justify-end gap-2"><button type="button" onClick={() => setEditingPresets(false)} className="px-3 py-1.5 text-xs text-text-secondary">Cancel</button><button type="button" onClick={savePresets} className="px-3 py-1.5 rounded bg-accent text-accent-text text-xs font-semibold">Save</button></div></div>}
            <div className="grid grid-cols-2 gap-2">
              {['long', 'short'].map(direction => {
                const { error: draftError } = validateReplayOrderDraft(position, direction, quantity, orderType, orderPrice, currentPrice, spec);
                const disabled = reviewBusy || atPeriodEnd || capitalExhausted || !chartReady || !candles.length || historicalLoading || riskBusy || !!pendingOrder || !!draftError || (increasesExposure(position,direction)&&(riskSavePending||riskRows.some(r=>r.locked)||strategyBlocked));
                const action = !position ? '' : position.direction === direction ? 'Add' : quantity === position.quantity ? 'Close' : 'Reduce';
                return <button key={direction} type="button" onClick={() => openPosition(direction)} title={pendingOrder ? 'Cancel the working order before submitting another.' : draftError || undefined} disabled={disabled} className={'py-2 rounded-lg text-white text-sm font-semibold disabled:opacity-40 ' + (direction === 'long' ? 'bg-positive' : 'bg-negative')}>
                  {direction === 'long' ? 'BUY' : 'SELL'} {quantity} @ {orderType === 'stop_market' ? 'STOP' : orderType.toUpperCase()}
                  {action && <span className="block text-[10px] font-normal opacity-80">{action}</span>}
                </button>;
              })}
            </div>
            {!pendingOrder && orderType !== 'market' && <p className="text-xs text-text-secondary">{orderType === 'limit' ? 'Buy below · Sell above market' : 'Buy above · Sell below market'}{snapReplayPrice(orderPrice, spec) === currentPrice && currentPrice > 0 ? ' — adjust the order price' : ''}</p>}
            {pendingOrder && <div className="rounded-lg bg-bg-input p-3 text-xs space-y-2"><div className="flex justify-between"><span className="text-text-secondary">Pending {pendingOrder.type.replace('_', ' ')}</span><strong>{pendingOrder.direction.toUpperCase()} × {pendingOrder.quantity}</strong></div><div className="flex justify-between"><span className="text-text-secondary">Order price</span><span className="font-mono">{formatPrice(pendingOrder.triggerPrice, spec.decimals)}</span></div><button type="button" onClick={() => cancelPendingOrder(pendingOrder.id)} className="w-full py-2 rounded-lg bg-negative text-white text-sm font-semibold hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">Cancel pending order</button></div>}
            {position && <div className="space-y-2"><div className="rounded-lg bg-bg-input p-3 text-xs space-y-1"><div className="flex justify-between"><span className="text-text-secondary">Open position</span><strong className={position.direction === 'long' ? 'text-positive' : 'text-negative'}>{position.direction.toUpperCase()} × {position.quantity}</strong></div><div className="flex justify-between"><span className="text-text-secondary">Avg entry</span><span className="font-mono">{formatPrice(position.entryPrice, spec.decimals)}</span></div><div className="flex justify-between"><span className="text-text-secondary">Unrealized P/L</span><strong className={unrealizedPnl >= 0 ? 'text-positive' : 'text-negative'}>{formatMoney(unrealizedPnl)}</strong></div>{position.fills?.some(fill => fill.kind === 'exit') && <div className="flex justify-between"><span className="text-text-secondary">Realized P/L</span><strong className={realizedOpenPnl >= 0 ? 'text-positive' : 'text-negative'}>{formatMoney(realizedOpenPnl)}</strong></div>}</div>
              <div className="flex gap-2"><button type="button" onClick={() => closeFromChart(position.id)} className="flex-1 py-2 rounded-lg bg-accent text-accent-text text-sm font-semibold">Close position</button><button type="button" title="Move stop to remaining average entry (rounded to a protective tick, before fees)" disabled={!canMoveToBreakeven(position, currentPrice, spec)} onClick={moveToBreakeven} className="px-5 py-2 rounded-lg border border-border bg-bg-input text-sm font-semibold text-text-primary hover:border-accent hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40 disabled:cursor-not-allowed">BE</button></div>
            </div>}
            {error && <p className="text-xs text-negative">{error}</p>}{message && <p className="text-xs text-text-secondary">{message}</p>}
          </div>

          <ReplayStrategyPanel versionChange={session.strategyVersionChanged?{from:session.strategyPreviousVersion,to:session.selectedStrategy?.version}:null} position={position} managementObservations={managementObservations} onManagementAnswer={observeManagement} canObserve={strategyReady&&!!position} selection={strategySelection} unavailable={strategyUnavailable} canChange={canChangeStrategy} canEdit={canEditStrategy} pending={pendingOrder} armed={strategyArmed} onArm={()=>{if(!canEditStrategy||pendingOrderRef.current||strategyPromptRef.current)return;strategyOverrideRef.current=!strategyOverrideRef.current;setStrategyArmed(strategyOverrideRef.current);}} onSelect={chooseStrategy} onAnswer={editStrategyAnswer} onClear={()=>{if(canEditStrategy&&!pendingOrderRef.current)clearStrategyAnswers();}} onPause={()=>setIsPlaying(false)}/>
          <ReplayRiskPanel profile={riskProfile} rows={riskRows} pendingSave={riskSavePending} ready={chartReady&&!historicalLoading&&!riskBusy&&!conflictRef.current&&!atPeriodEnd&&!capitalExhausted} canAssign={canAssignRisk} onAssign={assignRisk} onOverride={overridePersonalRisk} onPause={()=>setIsPlaying(false)}/>
          <div className="mt-auto shrink-0 bg-bg-surface border border-border rounded-lg p-3 space-y-2">
            <h3 className="text-sm font-semibold">{session.mode==='practice'?'Practice statistics':'Backtest statistics'}</h3>
            <div className="flex rounded-lg bg-bg-input p-0.5 gap-0.5" role="group" aria-label="Statistics period">
              {['today','session','account'].map(scope=><button key={scope} type="button" aria-pressed={statsScope===scope} onClick={()=>setStatsScope(scope)} className={'flex-1 rounded-md px-2 py-1.5 text-xs font-medium '+(statsScope===scope?'bg-accent text-accent-text':'text-text-secondary hover:text-text-primary')}>{scope==='session'&&session.mode==='practice'?'Month':scope[0].toUpperCase()+scope.slice(1)}</button>)}
            </div>
            <p className="text-[10px] text-text-secondary" title={statsScope==='today'?'Trading day within this replay period; day rolls at 18:00 New York time.':undefined}>{statsScope==='today'?dayLabel+' · 18:00 ET rollover':statsScope==='session'?(session.mode==='practice'?'Current virtual month':'Current replay session'):'All sessions through current replay'}</p>
            <div className="grid grid-cols-2 gap-2">
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Closed trades</div><div className="text-xl font-semibold text-text-primary">{displayStats.total}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Win rate</div><div className="text-xl font-semibold text-text-primary">{displayStats.winRate.toFixed(1)}%</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary" title="Includes realized partial exits, excludes unrealized P/L and unmodeled costs">Realized P/L</div><div className={'text-lg font-semibold '+(displayStats.realizedPnl==null?'text-text-secondary':displayStats.realizedPnl<0?'text-negative':'text-positive')}>{displayStats.realizedPnl==null?'—':formatMoney(displayStats.realizedPnl)}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Profit factor</div><div className="text-lg font-semibold text-text-primary">{statsProfitFactor}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Average win</div><div className="text-sm font-semibold text-positive">{displayStats.wins?formatMoney(displayStats.grossProfit/displayStats.wins):'—'}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-text-secondary">Average loss</div><div className="text-sm font-semibold text-negative">{displayStats.losses?formatMoney(-displayStats.grossLoss/displayStats.losses):'—'}</div></div>
            </div>
            <div className="border-t border-border pt-2 flex justify-between text-xs"><span className="text-text-secondary">Wins / losses / BE</span><span className="text-text-primary">{displayStats.wins} / {displayStats.losses} / {displayStats.breakeven}</span></div>
            {reserveClosedPnl&&<div aria-hidden={!needsClosedPnl(displayStats)} className={'flex justify-between text-xs gap-2 '+(needsClosedPnl(displayStats)?'':'invisible')}><span className="text-text-secondary" title="Entire P/L of trades completed in this period; realized exits may have occurred on other days.">Closed trade P/L</span><strong className={displayStats.netPnl>=0?'text-positive':'text-negative'}>{formatMoney(displayStats.netPnl)}</strong></div>}
            {reserveWarning&&<p aria-hidden={displayStats.realizedPnl!=null} className={'text-xs text-text-secondary '+(displayStats.realizedPnl==null?'':'invisible')}>Daily realized P/L unavailable: saved fills could not be reconciled across trading days.</p>}
            {position&&<div className="flex justify-between text-xs gap-2"><span className="text-text-secondary">Unrealized P/L (open position)</span><strong className={unrealizedPnl>=0?'text-positive':'text-negative'}>{formatMoney(unrealizedPnl)}</strong></div>}
            {reserveEmpty&&<p aria-hidden={!!displayStats.total} className={'text-xs text-text-secondary '+(displayStats.total?'invisible':'')}>No completed trades in this period.</p>}
          </div>
        </div>
      </div>

      {reviewNotice&&!position&&!pendingOrder&&<div className="shrink-0 flex items-center justify-between gap-2 flex-wrap bg-bg-surface border-t border-border px-3 py-2 text-xs"><span>Trade ready for review · <strong>{formatMoney(reviewNotice.pnl)}</strong></span><div className="flex items-center gap-2"><button type="button" className="text-text-secondary px-2 py-1" onClick={()=>setReviewNotice(null)}>Review later</button><button type="button" className="rounded border border-border bg-bg-input px-3 py-1 text-accent disabled:opacity-40" disabled={reviewBusy||historicalLoading||savingExit||!!notice?.pause} onClick={()=>void openTradeReview(reviewNotice)}>Review now</button></div></div>}
      <div className="shrink-0 bg-bg-surface border-t border-border px-3 py-1 max-h-[30vh] overflow-auto">
        <button className="w-full text-left text-xs text-text-secondary py-1" onClick={()=>setShowDetails(v=>!v)}>{showDetails?"▾":"▸"} Trade history · {closedTrades.length} closed</button>
        {showDetails && <ReplayTradeHistory trades={closedTrades} session={session} onReview={openTradeReview} reviewDisabled={reviewBusy||!!position||!!pendingOrder||historicalLoading||savingExit||!!notice?.pause} reviewRefresh={reviewTrade}/>}
      </div>

      {reviewTrade&&<ReplayTradeReview trade={reviewTrade} session={session} queue={[...closedTrades].reverse()} observations={managementObservations} onClose={()=>setReviewTrade(null)}/>}
      <ReplayRiskNotice notice={notice} onAcknowledge={acknowledgeRisk} modalReady={!riskBusy&&!historicalLoading&&!savingExit}/>
      <div className="shrink-0 px-3 py-1 text-xs text-text-secondary">
        <p>Simulated account · one completed trade per flat position · gross P/L before fees and slippage.</p>
      </div>
    </div>, document.body
  );
};

export { ReplayDateTimePicker, toDisplayDateTimeInput, fromDisplayDateTimeInput };
export default BacktestingReplayWorkspace;
