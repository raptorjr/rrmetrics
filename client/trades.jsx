const helper = require('./helper.js');
const { authFetch } = helper;
const {boundedRead,observeLiveResume,retryDelay,scheduleRead}=require('./utils/recovery');
const {nextReloadRevision,syncRefreshState,createSyncNotice,selectSyncNotice,automaticImportNotice}=require('./utils/tradeSyncRefresh');
const React = require('react');
const { NO_ACCOUNTS, getTradeAccountEntries } = require('./utils/accountIdentity');
const { useState, useEffect } = React;
const useAccountScope=require('./utils/useAccountScope');
const {defaultJournalFilters,updateJournalFilters}=require('./utils/journalFilterPreferences');
const useAppearance=require('./utils/useAppearance');
const useDisplayPreferences=require('./utils/useDisplayPreferences');
const {filterAccountDomain,filterReplayAccounts,splitReplayAccounts,analyticsPage,tradingPage}=require('./utils/accountScope');
const { createRoot } = require('react-dom/client');
const { ConfirmationProvider }=require('./components/shared/AppModal');
const {CsvSandboxProvider,CsvImportPage,useCsvImportRevision}=require('./components/settings/CsvSandbox');
require('./styles/globals.css');

// Context
const { SidePanelContext } = require('./utils/contexts');

// Shared components
const Icons = require('./components/shared/Icons');
const Toast = require('./components/shared/Toast');

// Layout
const Sidebar = require('./components/Sidebar');
const {readSidebarLayout,COLLAPSE_THRESHOLD}=require('./utils/sidebarLayout');

// Modal components
const TradeFormPopup = require('./components/modals/TradeFormPopup');
const CSVImportModal = require('./components/modals/CSVImportModal');
const SyncPopup = require('./components/modals/SyncPopup');

// Page components
const DashboardPage = require('./components/pages/DashboardPage');
const TradeListPage = require('./components/pages/TradeListPage');
const AnalyticsPage = require('./components/pages/AnalyticsPage');
const SettingsPage = require('./components/pages/SettingsPage');
const PreMarketPage = require('./components/pages/PreMarketPage');
const StrategyPage = require('./components/pages/StrategyPage');
const RiskManagementPage = require('./components/pages/RiskManagementPage');
const BacktestingPage = require('./components/pages/BacktestingPage');
const LivePage = require('./components/pages/LivePage');
const TradingDiagnosticsPage=require('./components/pages/TradingDiagnosticsPage');
const FrozenDemoWorkspace=require('./components/pages/FrozenDemoWorkspace');
const VirtualDashboardPage=require('./components/pages/VirtualDashboardPage');
const TradeZellaImportPage = require('./components/pages/TradeZellaImportPage');
const DotGrid = require('./components/shared/DotGrid');
const OnboardingFlow = require('./components/OnboardingFlow');
const { useThemeFavicon } = require('./components/shared/LogoIcon');

const {reportStartup}=require('./utils/liveStartup');
const {mobileTradingView,initialTradingPage}=require('./utils/mobileTrading');
const App = () => {
  const [mobileView]=useState(()=>mobileTradingView(window.location.search,window.matchMedia('(max-width: 767px), (max-width: 1024px) and (pointer: coarse)').matches));
  const [currentPage, setCurrentPage] = useState(()=>initialTradingPage(window.location.search,mobileView));
  const mobileLive=mobileView&&['live','demo'].includes(currentPage);
  // Phone Live and Demo are pinned over the page, so page alerts float above them.
  const pageAlertClass=mobileLive?'fixed left-3 right-3 bottom-[calc(env(safe-area-inset-bottom,0px)+12px)] z-[95] rounded-lg border border-negative/30 bg-bg-surface px-4 py-3 text-sm text-negative shadow-xl':'mb-3 text-sm text-negative';
  const [pendingDeviceRequests,setPendingDeviceRequests]=useState(0);
  // A remote passkey revocation or fixed session expiry also locks an open
  // tab, including pages whose data reads do not use authFetch.
  useEffect(()=>{
    if(window.location.protocol!=='https:')return;
    let active=true, running=false, enabled=false;
    const check=async()=>{
      if(!active||running)return;
      running=true;
      try{
        const {response,data}=await boundedRead('device',null,8000,async signal=>{
          const response=await fetch('/api/device/status',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:'{}',signal});
          return {response,data:response.ok?await response.json():null};
        });
        if(!active)return;
        if(response.ok){
          enabled=enabled||data.enabled===true;
          setPendingDeviceRequests(data.authenticated&&Number.isSafeInteger(data.pendingRequests)?data.pendingRequests:0);
          if(enabled&&data.authenticated!==true)window.location.replace('/device-access');
        }else if(enabled&&(response.status===401||response.status===403))window.location.replace('/device-access');
      }catch{}finally{running=false;}
    };
    const onVisible=()=>{if(document.visibilityState==='visible')void check();};
    void check();
    const interval=setInterval(check,15000);
    window.addEventListener('focus',check);document.addEventListener('visibilitychange',onVisible);
    return()=>{active=false;clearInterval(interval);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',onVisible);};
  },[]);
  const [reloadTrades, setReloadTrades] = useState(0);
  const [trades, setTrades] = useState([]);
  const [accountBrokers, setAccountBrokers] = useState({});
  const [tags, setTags] = useState([]);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTrade, setEditingTrade] = useState(null);
  const [forceEditModal, setForceEditModal] = useState(false);
  const [prefillDate, setPrefillDate] = useState(null);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [syncPopupOpen, setSyncPopupOpen] = useState(false);
  const [brokerStatuses, setBrokerStatuses] = useState([]);
  const [toast, setToast] = useState(null);
  const [autoSyncNotice, setAutoSyncNotice] = useState(null);
  const [manualSyncNotice, setManualSyncNotice] = useState(null);
  const manualSyncLock=React.useRef(false);
  const syncNotification=selectSyncNotice(autoSyncNotice,manualSyncNotice);
  // Expiry belongs to the displayed result, never to an earlier attempt.
  // Busy notices stay visible until the corresponding operation completes.
  useEffect(()=>{
    if(!autoSyncNotice||autoSyncNotice.busy)return;
    const timer=setTimeout(()=>setAutoSyncNotice(old=>old===autoSyncNotice?null:old),autoSyncNotice.duration);
    return ()=>clearTimeout(timer);
  },[autoSyncNotice]);
  useEffect(()=>{
    if(!manualSyncNotice||manualSyncNotice.busy)return;
    const timer=setTimeout(()=>setManualSyncNotice(old=>old===manualSyncNotice?null:old),manualSyncNotice.duration);
    return ()=>clearTimeout(timer);
  },[manualSyncNotice]);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const appearance=useAppearance();
  const displayPreferences=useDisplayPreferences();
  const [dailyNotes, setDailyNotes] = useState([]);
  const [strategyRules, setStrategyRules] = useState([]);
  const [sidePanelOffset, setSidePanelOffset] = useState(0);
  const [sidebarCollapsed,setSidebarCollapsed]=useState(()=>readSidebarLayout(localStorage).width<COLLAPSE_THRESHOLD);
  const [sidebarWidth,setSidebarWidth]=useState(()=>readSidebarLayout(localStorage).width);
  const scope=useAccountScope(currentPage);
  const legacyFilters=React.useMemo(defaultJournalFilters,[]);
  const journalFilters=scope.settings.journalFilters||legacyFilters;
  const updateFilters=fn=>scope.update(old=>updateJournalFilters(old,fn,legacyFilters));
  const evalFilter=journalFilters.evaluation;
  const setEvalFilter=value=>updateFilters(old=>({...old,evaluation:value}));
  useEffect(()=>{
    if(scope.ready&&!scope.settings.journalFilters)updateFilters(old=>old);
  },[scope.ready,scope.settings.journalFilters]);
  const selectedAccounts=scope.settings.trading;
  const setSelectedAccounts=value=>scope.setSelection('trading',value);
  const mode=tradingPage(currentPage)?'trading':scope.settings.mode;
  const isBacktesting=mode==='backtesting';
  const instrumentSelection=scope.settings.instruments?.[mode]??null;
  const setInstrumentSelection=value=>scope.update(old=>({...old,instruments:{trading:null,backtesting:null,...old.instruments,[mode]:value}}));
  const setPeriodFor=(domain,value)=>updateFilters(old=>({...old,periods:{...old.periods,[domain]:value}}));
  const filterProps={instrumentSelection,onInstrumentChange:setInstrumentSelection,period:journalFilters.periods[mode],setPeriod:value=>setPeriodFor(mode,value)};
  const practicePeriodProps={period:journalFilters.periods.practice,setPeriod:value=>setPeriodFor('practice',value)};
  const tradeFilterProps={tradeFilters:journalFilters.trades,setTradeFilters:fn=>updateFilters(old=>({...old,trades:typeof fn==='function'?fn(old.trades):fn}))};
  // Once opened, Live belongs to the lifetime of this RR browser tab,
  // not the currently selected journal page or account domain.
  const [liveVisited,setLiveVisited]=useState(currentPage==='live');
  const [virtualVisited,setVirtualVisited]=useState(currentPage==='backtesting');
  useEffect(()=>{if(currentPage==='backtesting')setVirtualVisited(true);},[currentPage]);
  const navigate=page=>{
    if(page==='live')setLiveVisited(true);
    if(page==='backtesting')setVirtualVisited(true);
    if(tradingPage(page))scope.setMode('trading');
    setCurrentPage(page);
  };
  const changeMode=next=>{
    if(next==='backtesting'){setIsFormOpen(false);setEditingTrade(null);setPrefillDate(null);}
    scope.setMode(next);
    if(next==='backtesting'&&!analyticsPage(currentPage))setCurrentPage('dashboard');
  };
  const showStatistics=id=>{setIsFormOpen(false);setEditingTrade(null);setPrefillDate(null);scope.selectReplay(id);setCurrentPage('dashboard');};
  useEffect(()=>{
    if(!scope.ready||!trades?.length||!selectedAccounts.length||selectedAccounts.includes(NO_ACCOUNTS))return;
    const entries=getTradeAccountEntries(trades,accountBrokers);
    const keys=new Set(entries.map(a=>a.key));
    const cleaned=[...new Set(selectedAccounts.flatMap(value=>{
      if(keys.has(value)||value.includes('::'))return [value];
      const matches=entries.filter(a=>a.name===value).map(a=>a.key);
      return matches.length?matches:[value];
    }))];
    if(cleaned.length!==selectedAccounts.length||cleaned.some((v,i)=>v!==selectedAccounts[i]))setSelectedAccounts(cleaned.length?cleaned:[NO_ACCOUNTS]);
  },[scope.ready,trades,accountBrokers,selectedAccounts]);

  const triggerReload = React.useCallback(() => setReloadTrades(nextReloadRevision), []);
  // Browser CSV imports can complete while any RR page is open.
  const csvRevision=useCsvImportRevision(),lastCsvRevision=React.useRef(csvRevision);
  useEffect(()=>{if(lastCsvRevision.current!==csvRevision){lastCsvRevision.current=csvRevision;triggerReload();}},[csvRevision,triggerReload]);

  useThemeFavicon(appearance.theme.mode,appearance.theme.colors);
  // Onboarding and appearance use independent profile-scoped preferences.
  useEffect(()=>{
    let alive=true;
    authFetch('/api/account').then(response=>response.json()).then(data=>{
      if(alive&&data.account?.onboardingCompleted===false)setShowOnboarding(true);
    }).catch(err=>console.error('Failed to fetch account:',err));
    return()=>{alive=false;};
  },[]);

  useEffect(() => {
    let active=true;
    const controller=new AbortController();
    let failures=0,timer;
    const loadTradesFromServer = async () => {
      try {
        const data=await boundedRead('trades',controller.signal,30000,async signal=>{
          const response=await authFetch('/api/getTrades',{signal,cache:'no-store'});
          if(!response.ok)throw Object.assign(Error('Journal trades unavailable.'),{status:response.status});
          return response.json();
        });
        if(!Array.isArray(data.trades))throw Error('Invalid trades response');
        if(!active)return;
        setTrades(data.trades);
        if (data.accountBrokers) setAccountBrokers(data.accountBrokers);
      } catch(err) {
        const delay=retryDelay(failures++,err);
        if(active&&delay!==null)timer=scheduleRead(loadTradesFromServer,delay,err);
      }
    };
    void loadTradesFromServer();
    return()=>{active=false;timer?.();controller.abort();};
  }, [reloadTrades]);

  useEffect(() => {
    const loadTags = async () => {
      try {
        const response = await authFetch('/api/getTags');
        const data = await response.json();
        setTags(data.tags || []);
      } catch (err) {
        console.error('Failed to fetch tags:', err);
      }
    };
    loadTags();
  }, [reloadTrades]);

  const refreshStrategyRules=React.useCallback(()=>{
    authFetch('/api/strategy/rules')
      .then(r => r.json())
      .then(data => { if (data.rules) setStrategyRules(data.rules); })
      .catch(() => {});
  }, []);
  useEffect(()=>{refreshStrategyRules();},[refreshStrategyRules]);

  useEffect(() => {
    const loadDailyNotes = async () => {
      try {
        const response = await authFetch('/api/getDailyNotes');
        const data = await response.json();
        setDailyNotes(data.notes || []);
      } catch (err) {
        console.error('Failed to fetch daily notes:', err);
      }
    };
    loadDailyNotes();
  }, [reloadTrades]);

  const handleSaveNote = async (date, content) => {
    try {
      const response = await authFetch('/api/saveDailyNote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, content }),
      });
      const data = await response.json();
      if (!data.error) {
        setDailyNotes(prev => {
          const filtered = prev.filter(n => n.date !== date);
          return [...filtered, data];
        });
      }
    } catch (err) {
      console.error('Failed to save note:', err);
    }
  };

  const handleDeleteNote = async (date) => {
    try {
      await authFetch('/api/removeDailyNote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date }),
      });
      setDailyNotes(prev => prev.filter(n => n.date !== date));
    } catch (err) {
      console.error('Failed to delete note:', err);
    }
  };

  // All broker types to auto-sync: { apiBase, brokerParam (optional), label }
  const SYNC_BROKERS = [
    { apiBase: '/api/tradovate', brokerParam: 'tradovate',           label: 'Tradovate' },
    { apiBase: '/api/tradovate', brokerParam: 'ninjatrader',         label: 'NinjaTrader' },
    { apiBase: '/api/tradovate', brokerParam: 'alpha_futures',       label: 'Alpha Futures' },
    { apiBase: '/api/tradovate', brokerParam: 'apex_trader_funding', label: 'Apex Trader Funding' },
    { apiBase: '/api/webull',    brokerParam: null,                  label: 'Webull' },
    { apiBase: '/api/robinhood', brokerParam: null,                  label: 'Robinhood' },
    // Topstep has its own server-side scheduler. Do not sync it again from the
    // browser on every application mount or page refresh.
    { apiBase: '/api/projectx',  brokerParam: null,                  label: 'TopstepX', autoSyncOnMount: false },
  ];

  // Auto-sync brokers on mount
  useEffect(() => {
    const autoSync = async () => {
      const statuses = [];
      let anyNewTrades = false;
      let startupResult=null;
      let startupBusy=null;

      for (const { apiBase, brokerParam, label, autoSyncOnMount = true } of SYNC_BROKERS) {
        try {
          const statusUrl = brokerParam
            ? `${apiBase}/status?broker=${brokerParam}`
            : `${apiBase}/status`;
          const statusRes = await authFetch(statusUrl);
          const statusData = await statusRes.json();
          const conns = statusData.connections || [];
          const configuredConns = conns.filter(c => c.configured);

          if (conns.length === 0) continue;

          statuses.push({ name: label, apiBase, brokerParam, connections: conns, ...statusData });

          if (configuredConns.length > 0 && autoSyncOnMount) {
            startupBusy=createSyncNotice(`Syncing trades from ${label}...`,{busy:true});
            setAutoSyncNotice(startupBusy);
            let totalSynced = 0;

            for (const conn of configuredConns) {
              try {
                const syncRes = await authFetch(`${apiBase}/sync`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ connectionId: conn.connectionId }),
                });
                const syncData = await syncRes.json();
                totalSynced += syncData.synced || 0;
              } catch (err) {
                console.error(`Auto-sync failed for ${label} connection ${conn.connectionId}:`, err);
              }
            }

            if (totalSynced > 0) {
              startupResult=createSyncNotice(`Synced ${totalSynced} new trade${totalSynced !== 1 ? 's' : ''} from ${label}`);
              anyNewTrades = true;
            }
          }
        } catch (err) {
          console.error(`${label} auto-sync failed:`, err);
        }
      }

      if (anyNewTrades) triggerReload();
      if(startupBusy)setAutoSyncNotice(old=>old===startupBusy?startupResult:old);
      setBrokerStatuses(statuses);
    };
    autoSync();
  }, []);

  // Observe local journal changes. Normal automatic imports are silent;
  // only failures/discrepancies need attention. Never call the provider here.
  useEffect(() => {
    let active = true;
    let checking = false;
    let previous = null;

    const checkTopstepAutoSync = async () => {
      if (checking) return;
      checking = true;
      try {
        const data=await boundedRead('journal-status',null,10000,async signal=>{
          const response=await authFetch('/api/projectx/journal-status',{signal});
          return response.ok?response.json():null;
        });
        if(!data)return;
        if (!active) return;

        if(!Array.isArray(data.connections))return;
        const observed=syncRefreshState(previous,data.connections);
        previous=observed.next;
        if(observed.refresh)triggerReload();
        for(const result of observed.notifications){
          const notice=automaticImportNotice(result);
          if(notice)setAutoSyncNotice(notice);
        }
      } catch {
        // Next local status interval retries. Never retry a provider import.
      } finally {
        checking = false;
      }
    };

    checkTopstepAutoSync();
    const intervalId = setInterval(checkTopstepAutoSync, 2000);
    const stopResume=observeLiveResume(document,window,()=>{triggerReload();void checkTopstepAutoSync();});
    return () => {
      active = false;
      clearInterval(intervalId);
      stopResume();
    };
  }, [triggerReload]);

  const handleManualSync = async () => {
    if(manualSyncLock.current)return;
    const hasExpired = brokerStatuses.some(b =>
      (b.connections || []).some(c => c.expired)
    );
    if (hasExpired) {
      setSyncPopupOpen(true);
      return;
    }
    manualSyncLock.current=true;
    try {
    for (const broker of brokerStatuses) {
      const conns = (broker.connections || []).filter(c => c.configured);
      if (conns.length === 0) continue;

      setManualSyncNotice(createSyncNotice(`Syncing trades from ${broker.name}...`,{busy:true}));
      let totalSynced = 0;
      let totalNewTrades = 0;
      let syncFailed = false;

      for (const conn of conns) {
        try {
          const isTopstep = broker.name === 'TopstepX';
          const res = await authFetch(`${broker.apiBase}/sync`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(isTopstep
              ? { connectionId: conn.connectionId, forceIncremental: true }
              : { connectionId: conn.connectionId }),
          });
          const data = await res.json();
          if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
          if (isTopstep) {
            totalNewTrades += Number(data.newTradesImported || 0);
          } else {
            totalSynced += Number(data.synced || 0);
          }
        } catch (err) {
          console.error(`Manual sync failed for ${broker.name} connection ${conn.connectionId}:`, err);
          syncFailed = true;
        }
      }

      if (broker.name === 'TopstepX') {
        setManualSyncNotice(createSyncNotice(syncFailed
          ? 'TopstepX sync failed'
          : `TopstepX incremental sync complete — ${totalNewTrades} new trade${totalNewTrades === 1 ? '' : 's'} imported`,{error:syncFailed}));
      } else if (totalSynced > 0) {
        setManualSyncNotice(createSyncNotice(`Synced ${totalSynced} new trade${totalSynced !== 1 ? 's' : ''} from ${broker.name}`));
      } else if (syncFailed) {
        setManualSyncNotice(createSyncNotice(`Failed to sync ${broker.name}`,{error:true}));
      } else {
        setManualSyncNotice(createSyncNotice(`${broker.name} is up to date`));
      }
    }
    // Refresh even for zero imports: the browser may have missed earlier syncs.
    triggerReload();
    } finally { manualSyncLock.current=false; }
  };

  const openForm = () => { setForceEditModal(true); setIsFormOpen(true); };
  const openFormWithDate = (dateKey) => { setForceEditModal(true); setPrefillDate(dateKey); setIsFormOpen(true); };
  const openEditForm = (trade) => { setForceEditModal(currentPage === 'dashboard'); setEditingTrade(trade); setIsFormOpen(true); };

  const filteredTrades=filterAccountDomain(trades,'trading',selectedAccounts,accountBrokers);
  const scopedTrades=isBacktesting?filterAccountDomain(scope.replay.trades,'backtesting',scope.settings.backtesting):filteredTrades;
  const scopedAccounts=filterReplayAccounts(scope.replay.accounts,scope.settings.backtesting);
  const {practice:scopedPractice,backtests:scopedBacktests}=splitReplayAccounts(scopedAccounts);
  const dashboardProps=isBacktesting?{trades:scopedTrades,backtesting:true,replayAccounts:scopedBacktests,evalFilter:'all',sidebarCollapsed}:{trades:filteredTrades,onManualSync:handleManualSync,brokerStatuses,syncNotification,onEditTrade:openEditForm,dailyNotes,onSaveNote:handleSaveNote,onDeleteNote:handleDeleteNote,tags,strategyRules,evalFilter,setEvalFilter,sidebarCollapsed};

  const renderVirtualAnalytics=classic=>{
    if(!isBacktesting||!scopedPractice.length)return classic;
    const mixed=scopedBacktests.length>0;
    return <div className="space-y-4">
      <VirtualDashboardPage {...filterProps} practicePeriodProps={practicePeriodProps} key={currentPage} accounts={scopedPractice} rawPeriods={scope.replay.practicePeriods||[]} mixed={mixed} analytics={currentPage==='analytics'} classic={classic} sidebarCollapsed={sidebarCollapsed}/>
    </div>;
  };
  const renderPage = () => {
    if((analyticsPage(currentPage)||currentPage==='trades')&&!scope.ready)return <div className="p-6 text-text-secondary text-sm">{scope.loadError?<><p role="alert">Could not load account preferences: {scope.loadError}</p><button className="text-accent underline mt-2" onClick={scope.retryLoad}>Retry</button></>:'Loading account preferences…'}</div>;
    if(analyticsPage(currentPage)&&isBacktesting&&(scope.replayLoading||scope.replayError))return <div className="p-6 text-text-secondary text-sm">{scope.replayError?<><p role="alert">Could not load virtual accounts: {scope.replayError}</p><button className="text-accent underline mt-2" onClick={scope.refreshReplay}>Retry</button></>:'Loading virtual accounts…'}</div>;
    switch (currentPage) {
      case 'dashboard':
        return renderVirtualAnalytics(<DashboardPage key={mode} {...dashboardProps} {...filterProps} />);
      case 'trades':
        return (
          <TradeListPage
            {...filterProps} {...tradeFilterProps}
            trades={filteredTrades}
            triggerReload={triggerReload}
            onEdit={(trade) => { setForceEditModal(true); setEditingTrade(trade); setIsFormOpen(true); }}
           
            tags={tags}
            strategyRules={strategyRules}
            dailyNotes={dailyNotes}
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteNote}
          />
        );
      case 'analytics':
        return renderVirtualAnalytics(<AnalyticsPage {...filterProps} key={mode} trades={scopedTrades} backtesting={isBacktesting} evalFilter={isBacktesting?'all':evalFilter} setEvalFilter={isBacktesting?undefined:setEvalFilter} />);
      case 'strategy':
        return <StrategyPage trades={filteredTrades} evalFilter={evalFilter} setEvalFilter={setEvalFilter} onRulesChanged={refreshStrategyRules} />;
      case 'risk-management':
        return <RiskManagementPage />;
      case 'premarket':
        return <PreMarketPage trades={filteredTrades} />;
      case 'demo': return <FrozenDemoWorkspace mobile={mobileView}/>;
      case 'live':
        return null; // Stable Live host is rendered independently below.
      case 'backtesting':
        return null; // Stable Virtual host is rendered independently below.
      case 'settings':
        return <SettingsPage onSyncComplete={triggerReload} onNavigate={navigate} appearance={appearance} displayPreferences={displayPreferences} tags={tags} triggerReload={triggerReload} />;
      case 'csv-import':
        return <CsvImportPage triggerReload={triggerReload} />;
      case 'trading-diagnostics':
        return <TradingDiagnosticsPage />;
      case 'tradezella':
        return <TradeZellaImportPage triggerReload={triggerReload} />;
      default:
        return <DashboardPage key={mode} {...dashboardProps} {...filterProps} />;
    }
  };

  // Live reports its own progress; every other page is usable from here.
  useEffect(()=>{if(currentPage!=='live'&&!displayPreferences.loading)reportStartup('done');},[currentPage,displayPreferences.loading]);

  const dashboardSyncVisible=currentPage==='dashboard'&&!isBacktesting&&scope.ready&&!displayPreferences.loading&&brokerStatuses.length>0;
  return (
    <SidePanelContext.Provider value={setSidePanelOffset}>
    <DotGrid />
    <div className={`flex ${mobileLive?'':'min-h-screen'} relative z-[1]`}>
      {!mobileLive&&<Sidebar
        currentPage={currentPage}
        onNavigate={navigate}
        onCollapsedChange={setSidebarCollapsed}
        onWidthChange={setSidebarWidth}
        trades={trades}
        selectedAccounts={isBacktesting?scope.settings.backtesting:selectedAccounts}
        setSelectedAccounts={isBacktesting?value=>scope.setSelection('backtesting',value):setSelectedAccounts}
        accountMode={mode} onAccountModeChange={scope.ready?changeMode:undefined}
        replayAccounts={scope.replay.accounts} replayPeriods={scope.replay.practicePeriods||[]} practicePeriod={practicePeriodProps.period} onPracticePeriodChange={practicePeriodProps.setPeriod} accountLoading={!scope.ready||isBacktesting&&scope.replayLoading}
        accountBrokers={accountBrokers}
        pendingDeviceRequests={pendingDeviceRequests}
      />}
      <main className={`flex-1 min-w-0 ${mobileLive?'':'min-h-screen'} transition-[margin] duration-200 max-lg:!ml-0`} style={{ marginLeft: mobileLive?0:sidebarWidth, paddingRight: mobileLive?0:sidePanelOffset }}>
        <div className={['live','backtesting','demo'].includes(currentPage)?'p-0':'p-6 lg:p-8'}>
          {syncNotification&&!dashboardSyncVisible && (
            <div role="status" style={toast?{bottom:112}:undefined} className={`fixed bottom-4 right-4 z-[95] pointer-events-none flex items-center gap-2 bg-bg-surface border rounded-lg px-4 py-3 text-sm shadow-xl max-w-[min(90vw,560px)] ${syncNotification.error?'border-negative/30 text-negative':'border-info/30 text-info'}`}>
              <Icons.RefreshCw className={`w-4 h-4 shrink-0 ${syncNotification.busy?'animate-spin':''}`} />
              <span className="break-words min-w-0">{syncNotification.message}</span>
            </div>
          )}
          {scope.saveError&&<div role="alert" className={pageAlertClass}>Account preferences could not be saved. <button className="underline" onClick={scope.retrySave}>Retry</button></div>}
          {displayPreferences.loading?<div role="status" className="p-6 text-sm text-text-secondary">Loading display preferences…</div>:<>{displayPreferences.error&&!displayPreferences.ready&&<div role="alert" className={pageAlertClass}>{displayPreferences.error} <button type="button" className="underline" onClick={displayPreferences.retry}>Retry</button></div>}{renderPage()}</>}
          {liveVisited&&<div hidden={currentPage!=='live'||displayPreferences.loading}><LivePage visible={currentPage==='live'&&!displayPreferences.loading} mobile={mobileView}/></div>}
          {(virtualVisited||currentPage==='backtesting')&&<div data-virtual-host hidden={currentPage!=='backtesting'||displayPreferences.loading} inert={currentPage!=='backtesting'||displayPreferences.loading?true:undefined}><BacktestingPage visible={currentPage==='backtesting'&&!displayPreferences.loading} onStatistics={scope.ready?showStatistics:undefined}/></div>}
        </div>
      </main>

      <TradeFormPopup
        isOpen={isFormOpen}
        onClose={() => { setIsFormOpen(false); setEditingTrade(null); setPrefillDate(null); }} onBack={() => { setIsFormOpen(false); setEditingTrade(null); }}
        forceModal={forceEditModal}
        triggerReload={triggerReload}
        editingTrade={editingTrade}
        prefillDate={prefillDate}
        tags={tags}
        strategyRules={strategyRules}
        trades={trades}
        sidebarCollapsed={sidebarCollapsed}
      />
      <CSVImportModal isOpen={csvImportOpen} onClose={() => setCsvImportOpen(false)} triggerReload={triggerReload} onDuplicatesSkipped={(n) => setToast({ message: `${n} trade${n !== 1 ? 's were' : ' was'} already in your journal and ${n !== 1 ? 'were' : 'was'} not added again.` })} />
      <SyncPopup isOpen={syncPopupOpen} onClose={() => setSyncPopupOpen(false)} triggerReload={triggerReload} />
      <Toast toast={toast} onClose={() => setToast(null)} />

      {showOnboarding && (
        <OnboardingFlow
          onComplete={() => setShowOnboarding(false)}
          appearance={appearance}
        />
      )}
    </div>
    </SidePanelContext.Provider>
  );
};

// Keep the recovery screen outside the React tree. A failing render must
// not leave trading controls visible or require clearing browser storage.
class StartupBoundary extends React.Component {
  constructor(props){super(props);this.state={failed:false};}
  static getDerivedStateFromError(){return {failed:true};}
  componentDidCatch(){window.rrStartup?.fail();}
  componentDidMount(){if(!this.state.failed)window.rrStartup?.ready();}
  render(){return this.state.failed?null:this.props.children;}
}

const init = () => {
  try{
    // Clean up any leftover OAuth hash fragments from the URL.
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname+window.location.search);
    }
    const root = createRoot(document.getElementById('app'));
    root.render(<StartupBoundary><ConfirmationProvider><CsvSandboxProvider><App /></CsvSandboxProvider></ConfirmationProvider></StartupBoundary>);
  }catch(e){window.rrStartup?.fail();}
};

// The bundle is deferred. Do not wait for fonts, images or window.load,
// which may be delayed indefinitely in a suspended or slow mobile PWA.
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
else init();
