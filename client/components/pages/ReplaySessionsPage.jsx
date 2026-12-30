const {RiskProfileSelect,riskRequest}=require('../shared/RiskProfileManager');
const {profileKey}=require('../../utils/personalRisk');
const React = require('react');
const { useEffect, useState, useRef, useLayoutEffect } = React;
const { createPortal } = require('react-dom');
const { authFetch } = require('../../helper');
const { replaySessionRangeChoices, getSessionMarkets } = require('../../utils/historicalReplay');
const Workspace = require('./BacktestingReplayWorkspace').default;
const MultiMarketPreviewWorkspace=require('./MultiMarketPreviewWorkspace');
const PersistentMultiMarketWorkspace=require('./PersistentMultiMarketWorkspace');
const {usePersistentMultiMarket}=require('../../utils/persistentMultiMarketWorkspace');
const ReplayTradeHistory = require('../shared/ReplayTradeHistory');
const {AppModal}=require('../shared/AppModal');
const InfoTooltip=require('../shared/InfoTooltip');
const {PropJourneyDialog,PropJourneyRow,usePropJourneyActions,accountSummary,accountLabel}=require('./PropJourneys');
const {groupReplaySessions,sessionDefaultName,practiceAccountAction,practiceContinuation,accountIsCollapsed}=require('../../utils/replayAccountPresentation');
const { ReplayDateTimePicker, toDisplayDateTimeInput, fromDisplayDateTimeInput } = require('./BacktestingReplayWorkspace');
const { getDateFormat, getTimeFormat, getDisplayTimeZone, formatDateEST, formatTimeEST } = require('../../utils/dateUtils');
const money = n => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
const input = 'w-full bg-bg-input border border-border rounded-lg px-3 py-2 text-sm text-text-primary';
const primary = 'bg-accent text-accent-text px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40';
const secondary = 'bg-bg-input border border-border text-text-primary px-3 py-2 rounded-lg text-sm disabled:opacity-40';
async function request(url, options) {
  const response = await authFetch(url, options);
  const data = await response.json();
  if (!response.ok) throw Error(data.error || 'Request failed.');
  return data;
}
async function compatibleReplaySession(session){
 if(session.checkpoint?.version!==1)return session;
 const {session:compatible}=await request('/api/backtesting/replay-sessions/'+encodeURIComponent(session.id)+'/upgrade-execution',{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:session.revision})});
 return compatible;
}
function SessionActions({session,disabled,onAction,onStatistics,onHistory}){
  const trigger=useRef(null),menu=useRef(null);
  const [open,setOpen]=useState(false),[style,setStyle]=useState({visibility:'hidden'});
  useLayoutEffect(()=>{
    if(!open)return;
    const rect=trigger.current.getBoundingClientRect(),width=160,height=menu.current.offsetHeight;
    setStyle({left:Math.max(8,Math.min(rect.right-width,window.innerWidth-width-8)),
      top:rect.bottom+height+12<=window.innerHeight?rect.bottom+4:Math.max(8,rect.top-height-4),width});
    menu.current.querySelector('button')?.focus();
  },[open]);
  useEffect(()=>{
    if(!open)return;
    const close=e=>{if(!trigger.current?.contains(e.target)&&!menu.current?.contains(e.target))setOpen(false);};
    const key=e=>{if(e.key==='Escape'){setOpen(false);trigger.current?.focus();}};
    const move=e=>{if(!(e.target instanceof Node)||!menu.current?.contains(e.target))setOpen(false);};
    document.addEventListener('pointerdown',close);document.addEventListener('keydown',key);
    window.addEventListener('scroll',move,true);window.addEventListener('resize',move);
    return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',key);window.removeEventListener('scroll',move,true);window.removeEventListener('resize',move);};
  },[open]);
  useEffect(()=>{if(disabled)setOpen(false);},[disabled]);
  const action=kind=>{setOpen(false);onAction(kind,session);};
  return <>
    <button ref={trigger} type="button" title="Session actions" aria-label={'Actions for '+session.name} aria-expanded={open}
      disabled={disabled} onClick={()=>{if(!open)setStyle({visibility:'hidden'});setOpen(v=>!v);}}
      className="inline-flex w-9 h-9 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-input hover:text-text-primary focus-visible:outline focus-visible:outline-2 disabled:opacity-40">
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>
    </button>
    {open&&createPortal(<div ref={menu} style={style} className="fixed z-[1100] rounded-lg border border-border bg-bg-surface shadow-xl p-1 text-sm" role="group" aria-label="Session actions">
      {session.mode==='backtest'&&<button type="button" onClick={()=>action('multiMarketPreview')} className="w-full rounded px-3 py-2 text-left text-accent hover:bg-bg-input">Multi-market preview</button>}
      {session.mode!=='practice'&&onStatistics&&<button type="button" onClick={()=>{setOpen(false);onStatistics(session.accountId);}} className="w-full flex items-center gap-2 rounded px-3 py-2 text-left text-text-primary hover:bg-bg-input"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M3 3v18h18M7 16l4-5 4 3 5-8"/></svg>Statistics</button>}
      <button type="button" onClick={()=>{setOpen(false);onHistory(session.id);}} className="w-full flex items-center gap-2 rounded px-3 py-2 text-left text-text-primary hover:bg-bg-input"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h8"/></svg>Trade history</button>
      {session.mode!=='practice'&&<button type="button" onClick={()=>action('rename')} className="w-full flex items-center gap-2 rounded px-3 py-2 text-left text-text-primary hover:bg-bg-input"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15z"/></svg>Rename</button>}
      {!session.sealed&&!(session.mode==='practice'&&session.sessionCount>1)&&<button type="button" onClick={()=>action('delete')} className="w-full flex items-center gap-2 rounded px-3 py-2 text-left text-negative hover:bg-bg-input"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/></svg>Delete</button>}
    </div>,document.body)}
  </>;
}
function ReplaySessionsPage({onStatistics,visible=true}) {
  const [sessions,setSessions] = useState([]), [datasets,setDatasets] = useState([]);
  const [active,setActive] = useState(null), [creating,setCreating] = useState(false), [busy,setBusy] = useState(true);
  const [error,setError] = useState(''), [filter,setFilter] = useState('all');
  const [history,setHistory]=useState(null),[preview,setPreview]=useState(null);
  const [riskProfiles,setRiskProfiles]=useState([]),[riskChoice,setRiskChoice]=useState('unrestricted:1'),[riskLoadError,setRiskLoadError]=useState('');
  const loadRiskProfiles=()=>{setRiskLoadError('');return riskRequest().then(d=>setRiskProfiles(d.profiles)).catch(e=>{setRiskProfiles([]);setRiskLoadError(e.message);});};
  const [collapsed,setCollapsed]=useState({});
  const isCollapsed=group=>accountIsCollapsed(group,collapsed);
  const [welcome,setWelcome]=useState(false),[welcomeSeen,setWelcomeSeen]=useState(false),[welcomeBusy,setWelcomeBusy]=useState(false),[welcomeError,setWelcomeError]=useState('');
  const welcomeLock=useRef(false);
  const [mode,setMode]=useState('backtest');
  const [developmentTest,setDevelopmentTest]=useState(false),[info,setInfo]=useState('');
  const [hideDates,setHideDates]=useState(true),[shiftPrices,setShiftPrices]=useState(true);
  const [practiceAvailability,setPracticeAvailability]=useState(null);
  const [journeys,setJourneys]=useState([]),[propCreating,setPropCreating]=useState(false);
  const journeyActions=usePropJourneyActions({disabled:busy,onChanged:()=>void load(),onOpened:session=>setActive(session)});
  const [marketChoice,setMarketChoice]=useState('');
  const [name,setName] = useState(''), [description,setDescription] = useState(''), [balance,setBalance] = useState('50000');
  const [start,setStart] = useState(''), [end,setEnd] = useState('');
  const [action,setAction]=useState(null),[renameName,setRenameName]=useState(''),[actionError,setActionError]=useState(''),[actionBusy,setActionBusy]=useState(false);
  const actionLock=useRef(false),playLock=useRef(false);
  const ranges = replaySessionRangeChoices(datasets);
  const selectableRanges=ranges;
  const practice=mode==='practice';
  const automaticMarkets=practiceAvailability?.automaticMarkets;
  const marketChoices=practiceAvailability?.marketChoices||[];
  const selectedMarkets=marketChoices.find(c=>c.instruments.join(',')===marketChoice)?.instruments;
  const creationReady=practice
    ? (developmentTest?practiceAvailability?.testReady:practiceAvailability?.ready&&(!!automaticMarkets||!!selectedMarkets))
    : !!ranges.length;
  const chooseRange=range=>{setStart(toDisplayDateTimeInput(range.start));setEnd(toDisplayDateTimeInput(range.end));};
  const rangeTime=ms=>formatDateEST(new Date(ms))+' '+formatTimeEST(new Date(ms));
  const min = selectableRanges.length ? toDisplayDateTimeInput(Math.min(...selectableRanges.map(r=>r.start))) : undefined;
  const max = selectableRanges.length ? toDisplayDateTimeInput(Math.max(...selectableRanges.map(r=>r.end))) : undefined;
  const startTime = fromDisplayDateTimeInput(start), endTime = fromDisplayDateTimeInput(end);
  const eligible = startTime && endTime && endTime>startTime ? getSessionMarkets(datasets,startTime.getTime(),endTime.getTime()) : [];
  const load = async () => {
    setBusy(true);setError('');
    try {
      const [a,b,c,d] = await Promise.all([request('/api/backtesting/replay-sessions'),request('/api/market-data/datasets'),request('/api/backtesting/practice-availability'),request('/api/prop/journeys')]);
      setSessions(a.sessions);setDatasets(b.datasets || []);setPracticeAvailability(c);setJourneys(d.journeys);
    } catch(e) {setError(e.message);} finally {setBusy(false);}
  };
  // Refresh the list when revisiting it after importing data elsewhere,
  // but never reload or replace an open replay session during navigation.
  const wasVisible=useRef(visible);
  useEffect(()=>{
    if(visible&&!wasVisible.current&&!active&&!preview&&!history)void load();
    wasVisible.current=visible;
  },[visible]);
  useEffect(()=>{
    void load();void loadRiskProfiles();
    let cancelled=false;
    void request('/api/backtesting/virtual-introduction').then(({seen})=>{
      if(cancelled)return;
      setWelcomeSeen(seen===true);
      if(!seen)setWelcome(true);
    }).catch(()=>{/* Manual help remains available if the preference cannot be loaded. */});
    return()=>{cancelled=true;};
  },[]);
  const dismissWelcome=async()=>{
    if(welcomeLock.current)return;
    if(welcomeSeen){setWelcome(false);return;}
    welcomeLock.current=true;setWelcomeBusy(true);setWelcomeError('');
    try{
      await request('/api/backtesting/virtual-introduction',{method:'PUT'});
      setWelcomeSeen(true);setWelcome(false);
    }catch(e){setWelcomeError(e.message||'Could not save your preference.');}
    finally{welcomeLock.current=false;setWelcomeBusy(false);}
  };
  const openCreate = nextMode => {
    if(nextMode==='backtest' && !ranges.length){setInfo('Import historical OHLCV data under Settings → Providers → Historical Futures before creating a backtest.');return;}
    if(nextMode==='practice' && !practiceAvailability?.ready && !practiceAvailability?.testReady){setInfo('A normal virtual account requires 12 eligible historical months. Available: '+(practiceAvailability?.availableMonths??0)+'. The temporary MNQ development test requires three eligible MNQ months. Available: '+(practiceAvailability?.testMonths??0)+'. Import more historical data under Settings → Providers → Historical Futures.');return;}
    setRiskChoice('unrestricted:1');void loadRiskProfiles();
    setMode(nextMode);setMarketChoice('');setHideDates(true);setShiftPrices(true);setDevelopmentTest(!practiceAvailability?.ready&&nextMode==='practice');
    const latest=ranges[0];
    setStart(latest ? toDisplayDateTimeInput(latest.start) : '');
    setEnd(latest ? toDisplayDateTimeInput(latest.end) : '');
    setName(nextMode==='practice'?'Practice account':sessionDefaultName(null));setDescription('');setBalance('50000');setError('');setCreating(true);
  };
  const create = async e => {
    e.preventDefault(); if(busy||!creationReady||(!practice&&!eligible.length))return;
    setBusy(true);setError('');
    try {
      const {session} = await request('/api/backtesting/replay-sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:name.trim()||(practice?'Practice account':sessionDefaultName(null)),mode,description,accountName:name.trim()||(practice?'Practice account':sessionDefaultName(null)),startingBalance:Number(balance),...(riskChoice!=='unrestricted:1'?{riskProfile:{id:riskProfiles.find(p=>profileKey(p)===riskChoice)?.id,version:riskProfiles.find(p=>profileKey(p)===riskChoice)?.version}}:{}),...(practice?{developmentTest,mask:{version:1,hideDates,shiftPrices},...(!developmentTest?{requiredMarkets:automaticMarkets||selectedMarkets}:{})}:{}),...(!practice?{startTime:startTime.toISOString(),endTime:endTime.toISOString()}:{})})});
      setCreating(false);setSessions(previous=>[session,...previous.map(s=>s.accountId===session.accountId?{...s,sealed:true,canContinue:false,sessionCount:session.sessionCount,status:'completed'}:s)]);setActive(session);
    } catch(e) {setError(e.message);} finally {setBusy(false);}
  };
  const openAction=(kind,session)=>{
    if(kind==='multiMarketPreview'){if(session.mode==='backtest')setPreview(session);return;}
    setActionError('');setRenameName(session.name);setAction({kind,session});
  };
  const openAccountDelete=group=>{setActionError('');setAction({kind:'deleteAccount',group,sessions:sessions.filter(s=>s.accountId===group.id)});};
  const closeAction=()=>{
    if(actionLock.current)return;
    setAction(null);
    if(actionError)void load();
  };
  const confirmAction=async e=>{
    e.preventDefault();
    if(!action||actionLock.current)return;
    const {kind,session}=action;
    if(kind==='rename'&&!renameName.trim())return;
    actionLock.current=true;setActionBusy(true);setActionError('');
    try{
      const accountDelete=kind==='deleteAccount';
      await request('/api/backtesting/'+(accountDelete?'replay-accounts/'+encodeURIComponent(action.group.id):'replay-sessions/'+encodeURIComponent(session.id)),
        {method:kind==='rename'?'PATCH':'DELETE',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(accountDelete?{sessions:action.sessions.map(s=>({id:s.id,revision:s.revision}))}:{revision:session.revision,...(kind==='rename'?{name:renameName.trim()}: {})})});
      setAction(null);await load();
    }catch(e){setActionError(e.message);}
    finally{actionLock.current=false;setActionBusy(false);}
  };
  const resume = async id => {
    setBusy(true);setError('');
    try { const {session}=await request('/api/backtesting/replay-sessions/'+encodeURIComponent(id));if(session.sealed||session.status==='completed'||session.accountStatus==='depleted'){setHistory(session);return;}setActive(await compatibleReplaySession(session)); }
    catch(e){setError(e.message);}finally{setBusy(false);}
  };
  const playAccount=async group=>{
    const latest=group.latest,action=practiceAccountAction(latest);
    if(!action||busy||actionBusy||playLock.current)return;
    playLock.current=true;
    try{
      if(action==='resume'){await resume(latest.id);return;}
      setBusy(true);setError('');
      try{
        const {session}=await request('/api/backtesting/replay-sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(practiceContinuation(latest))});
        setSessions(previous=>[session,...previous.map(s=>s.accountId===session.accountId?{...s,sealed:true,canContinue:false,sessionCount:session.sessionCount,status:'completed'}:s)]);
        setActive(session);
      }catch(e){
        // Refresh after a failed continuation, including another device winning
        // the revision check. Do not retry a mutation automatically.
        await load();setError(e.message);
      }finally{setBusy(false);}
    }finally{playLock.current=false;}
  };
  const openHistory=async id=>{
    setBusy(true);setError('');
    try{const {session}=await request('/api/backtesting/replay-sessions/'+encodeURIComponent(id));setHistory(session);}
    catch(e){setError(e.message);}finally{setBusy(false);}
  };
  const switchSession=async id=>{
    const {session}=await request('/api/backtesting/replay-sessions/'+encodeURIComponent(id));
    if(session.sealed||session.status==='completed'||session.accountStatus==='depleted')throw Error('This session is read-only. Open its trade history from the session list.');
    setActive(await compatibleReplaySession(session));
  };
  if(preview)return <MultiMarketPreviewWorkspace visible={visible} key={preview.id} session={preview} datasets={datasets} onExit={()=>setPreview(null)}/>;
  if(active&&usePersistentMultiMarket(datasets,active))return <PersistentMultiMarketWorkspace visible={visible} key={active.id} session={active} datasets={datasets} sessions={sessions.filter(s=>s.mode===active.mode&&!s.sealed&&s.status!=='completed'&&s.accountStatus!=='depleted')} onSwitchSession={switchSession} onExit={()=>{setActive(null);void load();}}/>;
  if(active) return <Workspace visible={visible} key={active.id} session={active} sessions={sessions.filter(s=>s.mode===active.mode&&!s.sealed&&s.status!=='completed'&&s.accountStatus!=='depleted')} onSwitchSession={switchSession} onExit={()=>{setActive(null);void load();}}/>;
  if(history)return <div className="space-y-4 p-6 lg:p-8">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-text-primary">{history.name} · Trade history</h2><p className="text-sm text-text-muted">{history.accountName} · Session {history.sequence} · Saved executions, read-only · Editable reviews{history.accountStatus==='depleted'?' · Capital exhausted':''}</p></div><button type="button" className={secondary} onClick={()=>{setHistory(null);void load();}}>← Virtual Trading</button></div>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[['Session starting balance',money(history.startingBalance)],['Saved balance',money(history.balance)],['Session realized P/L',money(history.realizedPnl)],['Completed trades',history.tradeCount]].map(([label,value])=><div key={label} className="rounded-xl border border-border bg-bg-surface p-3"><div className="text-xs text-text-secondary">{label}</div><div className="text-lg font-semibold text-text-primary tabular-nums">{value}</div></div>)}</div>
    <div className="rounded-xl border border-border bg-bg-surface p-3"><p className="text-xs text-text-secondary mb-3">Balance and realized P/L include partial exits on any still-open position. The history below contains only completed trades; unrealized P/L is excluded.</p><ReplayTradeHistory trades={history.trades} session={history} showMarket={[2,3].includes(history.checkpoint?.version)}/></div>
  </div>;
  const groups=groupReplaySessions(sessions,filter);
  // Prop journeys are one entry in the list, like an account; their Combines
  // and XFAs are its child rows, in journey order.
  const journeyOf=new Map(journeys.flatMap(j=>j.accounts.map(a=>[a.accountId,j])));
  const entries=[],placed=new Set();
  for(const group of groups){
   const journey=journeyOf.get(group.id);
   if(!journey){entries.push({group});continue;}
   if(placed.has(journey.id))continue;
   placed.add(journey.id);
   entries.push({journey,children:journey.accounts.map(a=>[groups.find(g=>g.id===a.accountId),a]).filter(([g])=>g)});
  }
  const accountRows=(group,child=null,journey=null)=><React.Fragment key={group.id}>{(group.latest.mode==='practice'||group.sessionCount>1)&&<tr className="border-t border-border bg-bg-input/60 text-text-primary"><td className={"p-3 w-12"+(child?" pl-10":"")}><button type="button" aria-expanded={!isCollapsed(group)} aria-label={(isCollapsed(group)?'Expand ':'Collapse ')+group.name} onClick={()=>setCollapsed(old=>({...old,[group.id]:!accountIsCollapsed(group,old)}))} className="inline-flex items-center justify-center w-9 h-9 rounded-lg hover:bg-bg-input text-text-secondary"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={isCollapsed(group)?'m9 18 6-6-6-6':'m6 9 6 6 6-6'}/></svg></button></td><td className="p-3"><div className="flex items-center gap-3">{group.latest.mode==='practice'&&<button type="button" className="inline-flex shrink-0 items-center justify-center w-9 h-9 rounded-lg bg-bg-input border border-border text-accent hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40" disabled={busy||actionBusy||!practiceAccountAction(group.latest)} onClick={()=>playAccount(group)} title={practiceAccountAction(group.latest)==='next'?'Start next month':practiceAccountAction(group.latest)==='resume'?'Continue trading':'Account cannot continue'} aria-label={(practiceAccountAction(group.latest)==='next'?'Start next month for ':'Continue trading for ')+group.name}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M8 4.5v15l12-7.5z"/></svg></button>}<div className="min-w-0"><strong>{child?accountLabel(child):group.name}</strong><p className="text-xs text-text-secondary">{child?accountSummary(child):group.latest.mode==='practice'?(group.latest.developmentTest?'Development test · MNQ · ':'Virtual account · '):'Backtest · '}{group.sessionCount} {group.sessionCount===1?'period':'periods'}{group.latest.accountStatus==='depleted'?' · Capital exhausted':''}</p></div></div></td><td className="p-3 text-xs text-text-secondary">{child?(child.tradingDays??0)+' trading '+((child.tradingDays??0)===1?'day':'days'):'Account total'}</td><td className="p-3 font-medium">{money(group.startingBalance)}</td><td className="p-3 font-medium">{money(group.balance)}</td><td className={'p-3 font-medium '+(group.realizedPnl<0?'text-negative':'text-positive')}>{money(group.realizedPnl)}</td><td className="p-3">{group.tradeCount}</td><td className="p-3">{group.winRate.toFixed(1)}%</td><td className="p-3">{group.latest.mode==='practice'&&(group.latest.accountStatus==='depleted'?<span className="text-xs text-text-secondary">Capital exhausted</span>:practiceAccountAction(group.latest)==='next'?<div className="text-xs text-text-secondary"><div>{group.latest.name} completed</div><div>Ready for next month</div></div>:<div className="space-y-1"><div className="text-xs text-text-secondary">{group.latest.name}</div><div className="flex items-center gap-2"><div role="progressbar" aria-label={group.latest.name+' progress'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={group.latest.progress} className="w-16 h-1.5 rounded bg-bg-page"><div className="h-full rounded bg-accent" style={{width:group.latest.progress+'%'}}/></div>{group.latest.progress}%</div></div>)}</td><td className="p-3 text-right"><div className="flex items-center justify-end gap-3">{child&&journeyActions.accountActions(journey,child)}{onStatistics&&<button type="button" className="text-xs text-accent underline" onClick={()=>onStatistics(group.id)}>Statistics</button>}<button type="button" title="Delete virtual account" aria-label={'Delete '+group.name} disabled={busy||actionBusy} onClick={()=>openAccountDelete(group)} className="text-negative hover:bg-bg-input rounded-lg p-2 disabled:opacity-40"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg></button></div></td></tr>}{(group.latest.mode==='backtest'&&group.sessionCount===1||!isCollapsed(group))&&group.sessions.map(s=><tr key={s.id} className="border-t border-border text-text-primary"><td colSpan={2} className={s.mode==='backtest'&&group.sessionCount===1?'p-3':'p-3 pl-[72px]'}><div className="flex items-center gap-3"><div className="relative shrink-0 w-9">{(s.mode==='practice'||group.sessionCount>1)&&<span aria-hidden="true" className="absolute -left-5 top-1/2 -translate-y-full h-4 w-4 border-l border-b border-text-tertiary/60 rounded-bl"/>}{(s.mode!=='practice'||s.sealed||s.status==='completed'||s.accountStatus==='depleted')&&<button type="button" className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-bg-input border border-border text-accent hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40" disabled={busy} onClick={()=>resume(s.id)} title={s.sealed||s.status==='completed'||s.accountStatus==='depleted'?'Review session':(s.revision?'Resume ':'Start ')+s.name} aria-label={s.sealed||s.status==='completed'||s.accountStatus==='depleted'?'Review session':(s.revision?'Resume ':'Start ')+s.name}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">{s.sealed||s.status==='completed'||s.accountStatus==='depleted'?<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6zm10-3a3 3 0 100 6 3 3 0 000-6z" fillRule="evenodd"/>:<path d="M8 4.5v15l12-7.5z"/>}</svg></button>}</div><div className="min-w-0"><span className="text-text-secondary">{s.name}</span><p className="text-xs text-text-secondary">{s.mode==='backtest'?'Backtest · ':''}{s.sealed?'Read-only':s.status==='completed'?'Completed':'In progress'}{s.accountStatus==='depleted'?' · Capital exhausted':''}</p>{s.description&&<p className="text-xs text-text-muted max-w-[220px] truncate">{s.description}</p>}</div></div></td><td className="p-3 text-xs text-text-secondary">{s.mode==='practice'?s.name:<>{formatDateEST(s.startTime)} – {formatDateEST(s.endTime)}</>}</td><td className="p-3">{money(s.startingBalance)}</td><td className="p-3">{money(s.balance)}</td><td className={'p-3 '+(s.realizedPnl<0?'text-negative':'text-positive')}>{money(s.realizedPnl)}</td><td className="p-3">{s.tradeCount}</td><td className="p-3">{s.winRate.toFixed(1)}%</td><td className="p-3"><div className="flex items-center gap-2"><div className="w-16 h-1.5 rounded bg-bg-input"><div className="h-full rounded bg-accent" style={{width:s.progress+'%'}}/></div>{s.progress}%</div></td><td className="p-3 w-12 text-right"><SessionActions session={s} disabled={busy||actionBusy||!!action} onAction={openAction} onStatistics={onStatistics} onHistory={openHistory}/></td></tr>)}</React.Fragment>;
  return <div className="space-y-4 p-6 lg:p-8">
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><h1 className="text-2xl font-bold text-text-primary">Virtual Trading</h1><button type="button" className="dashboard-tile-icon-button shrink-0" aria-label="About Virtual Trading" onClick={()=>{setWelcomeError('');setWelcome(true);}}>?</button></div><div className="flex flex-wrap gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>openCreate('backtest')}>+ Create backtest</button><button type="button" className={secondary} disabled={busy} onClick={()=>{if(!practiceAvailability?.ready&&!practiceAvailability?.testReady){openCreate('practice');return;}setError('');setPropCreating(true);}}>+ New prop journey</button><button type="button" className={primary} disabled={busy} onClick={()=>openCreate('practice')}>+ Create account</button></div></div>
    {visible&&welcome&&!creating&&!action&&!info&&<AppModal title="Welcome to Virtual Trading" onCancel={dismissWelcome} busy={welcomeBusy}>
      <div className="space-y-4 text-sm text-text-secondary">
        <p className="italic">Practice. Refine. Evolve.</p>
        <p>Our goal is to help you develop as a trader, not just test a trading strategy.</p>
        <section className="space-y-1"><h4 className="font-semibold text-text-primary">Virtual Accounts</h4><p>Experience trading over an extended period in a simulated environment. Trade randomly selected historical months, carry your account balance forward and experience different market conditions without knowing what happens next.</p><p>Focus on consistency, discipline, risk management and developing your trading skills without risking real capital.</p></section>
        <section className="space-y-1"><h4 className="font-semibold text-text-primary">Traditional Backtesting</h4><p>Prefer to investigate a specific market period or evaluate a particular trading strategy? Traditional backtesting remains available, giving you control over the historical period you want to explore.</p></section>
        <p>Both approaches serve different purposes and can complement each other throughout your trading journey.</p>
        {welcomeError&&<p role="alert" className="text-negative">{welcomeError}</p>}
        <div className="flex justify-end gap-2">{welcomeError&&<button type="button" className={secondary} disabled={welcomeBusy} onClick={()=>setWelcome(false)}>Close for now</button>}<button type="button" autoFocus className={primary} disabled={welcomeBusy} onClick={dismissWelcome}>{welcomeBusy?'Saving…':'Get started'}</button></div>
      </div>
    </AppModal>}
    {visible&&info&&<AppModal title="Historical data required" onCancel={()=>setInfo('')}><p className="text-sm text-text-secondary">{info}</p><div className="flex justify-end mt-4"><button type="button" autoFocus className={primary} onClick={()=>setInfo('')}>OK</button></div></AppModal>}
    {error&&<div role="alert" className="text-sm text-negative">{error}</div>}
    {visible&&propCreating&&<PropJourneyDialog availability={practiceAvailability} onCancel={()=>setPropCreating(false)} onCreated={({session})=>{setPropCreating(false);setSessions(previous=>[session,...previous]);setActive(session);}}/>}
    {journeyActions.modals}
    {visible&&action&&<AppModal title={action.kind==='rename'?'Rename session':action.kind==='deleteAccount'?'Delete virtual account?':'Delete session?'} busy={actionBusy} onCancel={closeAction}><form onSubmit={confirmAction} className="space-y-4">
      {action.kind==='rename'?<label className="block text-sm text-text-secondary">Session name<input autoFocus required maxLength={120} className={input+' mt-1'} value={renameName} disabled={actionBusy} onChange={e=>setRenameName(e.target.value)}/></label>:action.kind==='deleteAccount'?<div className="text-sm space-y-2"><p>Delete <strong className="break-words">{action.group.name}</strong>?</p><p className="text-text-secondary">This permanently removes this virtual account, all {action.group.sessionCount} sessions, {action.group.tradeCount} completed trades, positions, orders and saved charts. Imported market data and other accounts are not affected.</p></div>:<div className="text-sm space-y-2"><p>Delete <strong className="break-words">{action.session.name}</strong>?</p><p className="text-text-secondary">{action.session.sessionCount===1?'This is the only session. Its virtual account will also be deleted.':'Only the latest session can be deleted. The account will return to the preceding session’s saved balance and that session can be resumed.'} This permanently removes the selected session’s trades, orders, positions and chart state. Imported market data is unaffected.</p></div>}
      {actionError&&<p role="alert" className="text-sm text-negative">{actionError}</p>}
      <div className="flex justify-end gap-2"><button autoFocus={action.kind!=='rename'} type="button" className={secondary} disabled={actionBusy} onClick={closeAction}>Cancel</button><button type="submit" disabled={actionBusy||(action.kind==='rename'&&!renameName.trim())} className={action.kind==='rename'?primary:'bg-negative text-white rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-40'}>{actionBusy?'Working…':action.kind==='rename'?'Save':action.kind==='deleteAccount'?'Delete account':'Delete session'}</button></div>
    </form></AppModal>}
    {visible&&creating&&<AppModal title={practice?'Create virtual practice account':'Create backtest'} busy={busy} wide={!practice} onCancel={()=>setCreating(false)}><form onSubmit={create} className="space-y-4">
      <label className="block text-sm text-text-secondary">{practice?'Account name':'Backtest name'}<input required className={input+' mt-1'} maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
      {practice&&<><label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={developmentTest} disabled={!practiceAvailability?.testReady||!practiceAvailability?.ready} onChange={e=>setDevelopmentTest(e.target.checked)}/>Development test — MNQ (3 months)</label>{developmentTest?<p className="text-xs text-text-secondary">Temporary test account: three eligible MNQ calendar months, reused after each cycle. Not representative of independent historical samples.</p>:null}</>}
      {practice&&!developmentTest&&practiceAvailability?.ready&&!automaticMarkets&&<section className="space-y-2 border border-border rounded-lg p-3"><div className="flex items-center gap-2"><h4 className="text-sm font-semibold">Markets available throughout the account</h4><InfoTooltip text="Not all imported markets share twelve eligible months. Other markets can still be used when they cover the selected month."/></div><p className="text-xs text-text-secondary">Choose the markets you need together.</p>{marketChoices.map(choice=><label key={choice.instruments.join(',')} className="flex gap-2 items-start rounded border border-border p-2 cursor-pointer"><input type="radio" name="practice-market-choice" checked={marketChoice===choice.instruments.join(',')} onChange={()=>setMarketChoice(choice.instruments.join(','))}/><span className="text-sm">{choice.instruments.join(', ')}<span className="block text-xs text-text-secondary">{choice.commonMonths} common eligible months</span></span></label>)}</section>}
      {practice&&<section className="space-y-2 border border-border rounded-lg p-3"><div className="flex items-center gap-2"><h4 className="text-sm font-semibold">Blind practice</h4><InfoTooltip text="Fixed for the life of this account. Day labels preserve weekdays and market times. Price masking uses a constant tick-aligned offset per instrument family/month; price differences, fills and dollar P/L are unchanged, but percentage-based indicators and returns can differ. This is a practice aid, not a security boundary."/></div><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hideDates} onChange={e=>setHideDates(e.target.checked)}/>Hide historical dates and contract codes</label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={shiftPrices} onChange={e=>setShiftPrices(e.target.checked)}/>Anonymize price levels</label></section>}
      <label className="block text-sm text-text-secondary">Description (optional)<textarea className={input+' mt-1'} maxLength={2000} rows={2} value={description} onChange={e=>setDescription(e.target.value)}/></label>
      {!practice&&<><section className="space-y-2"><div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2"><h4 className="text-sm font-semibold text-text-primary">Available historical data</h4><InfoTooltip text="Select a range to fill the dates below. You can then shorten the period."/></div><span className="text-xs text-text-secondary">{getDisplayTimeZone()}</span></div><div className="max-h-40 overflow-y-auto rounded-lg border border-border divide-y divide-border">{selectableRanges.map(range=>{const selected=startTime?.getTime()===range.start&&endTime?.getTime()===range.end;return <button key={range.key} type="button" aria-pressed={selected} onClick={()=>chooseRange(range)} className={'w-full text-left px-3 py-2 space-y-1 hover:bg-bg-input '+(selected?'bg-bg-input text-accent':'text-text-primary')}><div className="flex items-center justify-between gap-2"><strong className="text-sm">{range.sourceLabels.join(', ')}</strong><span className="text-xs text-text-secondary">{selected?'Selected':'Use range →'}</span></div><div className="text-xs text-text-secondary tabular-nums">{rangeTime(range.start)} – {rangeTime(range.end)}</div><div className="text-xs text-text-secondary">Available: {range.eligibleLabels.join(', ')}</div></button>;})}</div></section>
      {selectableRanges.length>0&&<div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><div><label className="text-xs text-text-muted">Start · {getDisplayTimeZone()}</label><ReplayDateTimePicker value={start} onChange={setStart} min={min} max={max} dateFormat={getDateFormat()} timeFormat={getTimeFormat()}/></div><div><label className="text-xs text-text-muted">End · {getDisplayTimeZone()}</label><ReplayDateTimePicker value={end} onChange={setEnd} min={min} max={max} dateFormat={getDateFormat()} timeFormat={getTimeFormat()}/></div></div>}
      <div className="text-xs text-text-secondary space-y-1"><p>{eligible.length?'Available for the entire selected period:':'Choose a period within compatible base-resolution historical coverage.'}</p>{eligible.length>0&&<div className="flex flex-wrap gap-1.5">{eligible.map(m=><span key={m.key} className="rounded border border-border bg-bg-input px-2 py-1 text-text-primary">{m.label} · {m.baseTimeframe}</span>)}</div>}{eligible.length>0&&<p>Select the execution instrument after opening the session.</p>}</div></>}
      <><label className="block text-sm text-text-secondary">Starting balance ($)<input required type="number" min=".01" max="1000000000" step=".01" className={input+' mt-1'} value={balance} onChange={e=>setBalance(e.target.value)}/></label>
      <div className="flex flex-wrap gap-2">{[5000,10000,25000,50000,100000,250000].map(n=><button key={n} type="button" className={Number(balance)===n?primary:secondary} onClick={()=>setBalance(String(n))}>{n/1000}K</button>)}</div></>
      <div className="space-y-1"><label className="text-sm text-text-secondary">Personal risk profile</label>{riskProfiles.length?<RiskProfileSelect profiles={riskProfiles} value={riskChoice} onChange={setRiskChoice} disabled={busy}/>:<p className="text-xs text-text-secondary">Unrestricted{riskLoadError?" — profile list unavailable.":" — loading optional profiles…"}</p>}<p className="text-xs text-text-secondary">Optional. Manage profiles under Risk Management. You can change the assigned profile later while flat.</p></div>
      {error&&<p role="alert" className="text-xs text-negative">{error}</p>}
      <div className="flex justify-end gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>setCreating(false)}>Cancel</button><button className={primary} disabled={busy||!creationReady||(!practice&&!eligible.length)||(!(Number(balance)>0)||!name.trim())||(riskChoice!=='unrestricted:1'&&!riskProfiles.some(p=>profileKey(p)===riskChoice))}>{practice?'Create account':'Create backtest'}</button></div>
    </form></AppModal>}
    <div className="bg-bg-surface border border-border rounded-xl overflow-hidden">
      <div className="flex gap-2 p-2 border-b border-border">{[['all','All'],['in_progress','In progress'],['completed','Completed']].map(([id,label])=><button key={id} className={'px-3 py-2 rounded text-sm '+(filter===id?'text-accent bg-bg-input':'text-text-muted')} onClick={()=>setFilter(id)}>{label}</button>)}</div>
      <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm text-left"><thead className="bg-bg-input text-text-muted text-xs"><tr>{['','Name / Type','Period','Starting balance','Balance','Realized P/L','Trades','Win %','Progress',''].map((label,i)=><th key={i} className="p-3">{label}</th>)}</tr></thead><tbody>{entries.map(e=>e.group?accountRows(e.group):<React.Fragment key={e.journey.id}><PropJourneyRow journey={e.journey} expanded={!(collapsed['journey:'+e.journey.id]??true)} onToggle={()=>setCollapsed(old=>({...old,['journey:'+e.journey.id]:!(old['journey:'+e.journey.id]??true)}))} actions={journeyActions.actions}/>{!(collapsed['journey:'+e.journey.id]??true)&&e.children.map(([g,a])=>accountRows(g,a,e.journey))}</React.Fragment>)}</tbody></table></div>
      {!entries.length&&<p className="p-6 text-center text-text-muted text-sm">{busy?'Loading sessions…':'No sessions in this view.'}</p>}
    </div>
  </div>;
}
module.exports = ReplaySessionsPage;
