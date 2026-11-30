const helper = require('./helper.js');
const { authFetch } = helper;
const React = require('react');
const { NO_ACCOUNTS, getTradeAccountEntries } = require('./utils/accountIdentity');
const { useState, useEffect } = React;
const useAccountScope=require('./utils/useAccountScope');
const {filterAccountDomain,filterReplayAccounts,splitReplayAccounts,analyticsPage,tradingPage}=require('./utils/accountScope');
const { createRoot } = require('react-dom/client');
const { ConfirmationProvider }=require('./components/shared/AppModal');
require('./styles/globals.css');

// Context
const { SidePanelContext } = require('./utils/contexts');

// Shared components
const Icons = require('./components/shared/Icons');
const Toast = require('./components/shared/Toast');

// Layout
const Sidebar = require('./components/Sidebar');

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
const BacktestingPage = require('./components/pages/BacktestingPage');
const PracticeAccountSummary=require('./components/shared/PracticeAccountSummary');
const TradeSyncerPage = require('./components/pages/TradeSyncerPage');
const TradeZellaImportPage = require('./components/pages/TradeZellaImportPage');
const DotGrid = require('./components/shared/DotGrid');
const OnboardingFlow = require('./components/OnboardingFlow');
const { useThemeFavicon } = require('./components/shared/LogoIcon');

const App = () => {
  const [currentPage, setCurrentPage] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tv_code') || params.get('tv_error') || params.get('webull_code') || params.get('wb_error')) return 'settings';
    if (params.get('tab')) return params.get('tab');
    return 'dashboard';
  });
  const [reloadTrades, setReloadTrades] = useState(false);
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
  const [syncNotification, setSyncNotification] = useState(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'dark');
  const [customColors, setCustomColors] = useState(() => {
    try { return JSON.parse(localStorage.getItem('customColors')) || {}; } catch { return {}; }
  });
  const [dailyNotes, setDailyNotes] = useState([]);
  const [strategyRules, setStrategyRules] = useState([]);
  const [sidePanelOffset, setSidePanelOffset] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => {
      const stored = localStorage.getItem('sidebar-width');
      return stored ? Number(stored) < 140 : localStorage.getItem('sidebar-collapsed') === 'true';
    }
  );
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const stored = localStorage.getItem('sidebar-width');
    return stored ? Number(stored) : (localStorage.getItem('sidebar-collapsed') === 'true' ? 64 : 240);
  });
  const [evalFilter, setEvalFilterState] = useState(() => {
    const stored = localStorage.getItem('evalFilter');
    return ['all', 'exclude', 'only'].includes(stored) ? stored : 'exclude';
  });

  const setEvalFilter = (val) => {
    setEvalFilterState(val);
    localStorage.setItem('evalFilter', val);
  };

  const scope=useAccountScope(currentPage);
  const selectedAccounts=scope.settings.trading;
  const setSelectedAccounts=value=>scope.setSelection('trading',value);
  const mode=tradingPage(currentPage)?'trading':scope.settings.mode;
  const isBacktesting=mode==='backtesting';
  const navigate=page=>{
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

  const triggerReload = () => setReloadTrades(!reloadTrades);

  // Dynamic favicon matching accent color
  useThemeFavicon(theme, customColors);

  // Apply theme to DOM and persist
  useEffect(() => {
    const root = document.documentElement;
    const hexToChannels = (hex) => {
      const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
      return [r, g, b];
    };
    const toRgbStr = (r, g, b) => `${r} ${g} ${b}`;
    const clamp = (v) => Math.min(255, Math.max(0, Math.round(v)));

    // 1. Set base theme
    const baseTheme = theme === 'custom' ? 'dark' : theme;
    root.setAttribute('data-theme', baseTheme);

    // 2. Clear non-accent overrides
    ['--bg-page', '--bg-surface', '--bg-input', '--border', '--text-primary', '--text-secondary', '--text-tertiary', '--text-muted', '--positive', '--negative'].forEach(p => root.style.removeProperty(p));

    // 3. Apply accent if set (all users)
    if (customColors.accent) {
      const [r, g, b] = hexToChannels(customColors.accent);
      root.style.setProperty('--accent', toRgbStr(r, g, b));
      // Use custom text color for accent buttons if set and not pure black/white
      if (customColors.textPrimary) {
        const tp = customColors.textPrimary.toLowerCase();
        if (tp !== '#000000' && tp !== '#ffffff') {
          const [tr, tg, tb] = hexToChannels(customColors.textPrimary);
          root.style.setProperty('--accent-text', toRgbStr(tr, tg, tb));
        } else {
          const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          root.style.setProperty('--accent-text', luminance > 0.5 ? '0 0 0' : '255 255 255');
        }
      } else {
        // Auto-compute accent-text based on luminance (WCAG relative luminance)
        const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        root.style.setProperty('--accent-text', luminance > 0.5 ? '0 0 0' : '255 255 255');
      }
    } else {
      root.style.removeProperty('--accent');
      root.style.removeProperty('--accent-text');
    }

    // 4. Apply full custom overrides (Elite custom theme only)
    if (theme === 'custom') {
      if (customColors.bgPage) {
        const [r, g, b] = hexToChannels(customColors.bgPage);
        root.style.setProperty('--bg-page', toRgbStr(r, g, b));
      }
      if (customColors.bgSurface) {
        const [r, g, b] = hexToChannels(customColors.bgSurface);
        root.style.setProperty('--bg-surface', toRgbStr(r, g, b));
        root.style.setProperty('--bg-input', toRgbStr(clamp(r + 15), clamp(g + 15), clamp(b + 15)));
        root.style.setProperty('--border', toRgbStr(clamp(r + 20), clamp(g + 20), clamp(b + 20)));
      }
      if (customColors.textPrimary) {
        const [tr, tg, tb] = hexToChannels(customColors.textPrimary);
        root.style.setProperty('--text-primary', toRgbStr(tr, tg, tb));
        const bgHex = customColors.bgPage || '#050505';
        const [br, bg2, bb] = hexToChannels(bgHex);
        const blend = (fg, bg, a) => clamp(fg * a + bg * (1 - a));
        root.style.setProperty('--text-secondary', toRgbStr(blend(tr, br, 0.6), blend(tg, bg2, 0.6), blend(tb, bb, 0.6)));
        root.style.setProperty('--text-tertiary', toRgbStr(blend(tr, br, 0.43), blend(tg, bg2, 0.43), blend(tb, bb, 0.43)));
        root.style.setProperty('--text-muted', toRgbStr(blend(tr, br, 0.25), blend(tg, bg2, 0.25), blend(tb, bb, 0.25)));
      }
      if (customColors.positive) { const [r, g, b] = hexToChannels(customColors.positive); root.style.setProperty('--positive', toRgbStr(r, g, b)); }
      if (customColors.negative) { const [r, g, b] = hexToChannels(customColors.negative); root.style.setProperty('--negative', toRgbStr(r, g, b)); }
    }

    localStorage.setItem('theme', theme);
    localStorage.setItem('customColors', JSON.stringify(customColors));
  }, [theme, customColors]);

  // Fetch theme from account on mount
  useEffect(() => {
    const fetchAccountTheme = async () => {
      try {
        const response = await authFetch('/api/account');
        const data = await response.json();
        if (data.account && data.account.theme) {
          setTheme(data.account.theme);
          if (data.account.customColors) setCustomColors(data.account.customColors);
        }
        if (data.account && data.account.onboardingCompleted === false) setShowOnboarding(true);
      } catch (err) {
        console.error('Failed to fetch account theme:', err);
      }
    };
    fetchAccountTheme();
  }, []);

  const themeDebounceRef = React.useRef(null);

  const handleThemeChange = (newTheme, newCustomColors) => {
    setTheme(newTheme);
    if (newCustomColors !== undefined) setCustomColors(newCustomColors);
    const colorsToSave = newCustomColors !== undefined ? newCustomColors : customColors;

    if (themeDebounceRef.current) clearTimeout(themeDebounceRef.current);
    themeDebounceRef.current = setTimeout(() => {
      authFetch('/api/preferences/theme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme: newTheme, customColors: colorsToSave }),
      }).catch(err => console.error('Failed to save theme:', err));
    }, 300);
  };

  useEffect(() => {
    const loadTradesFromServer = async () => {
      const response = await authFetch('/api/getTrades');
      const data = await response.json();
      setTrades(data.trades);
      if (data.accountBrokers) setAccountBrokers(data.accountBrokers);
    };
    loadTradesFromServer();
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

  useEffect(() => {
    authFetch('/api/strategy/rules')
      .then(r => r.json())
      .then(data => { if (data.rules) setStrategyRules(data.rules); })
      .catch(() => {});
  }, []);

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
    { apiBase: '/api/projectx',  brokerParam: null,                  label: 'Topstep', autoSyncOnMount: false },
  ];

  // Auto-sync brokers on mount
  useEffect(() => {
    const autoSync = async () => {
      const statuses = [];
      let anyNewTrades = false;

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
            setSyncNotification(`Syncing trades from ${label}...`);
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
              setSyncNotification(`Synced ${totalSynced} new trade${totalSynced !== 1 ? 's' : ''} from ${label}`);
              anyNewTrades = true;
            }
          }
        } catch (err) {
          console.error(`${label} auto-sync failed:`, err);
        }
      }

      if (anyNewTrades) {
        triggerReload();
        setTimeout(() => setSyncNotification(null), 4000);
      } else {
        setSyncNotification(null);
      }
      setBrokerStatuses(statuses);
    };
    autoSync();
  }, []);

  // Observe the server-side Topstep scheduler and announce only completed
  // automatic attempts. The status endpoint is read-only; it never starts a sync.
  useEffect(() => {
    let active = true;
    let checking = false;
    let initialized = false;
    const lastSeenAttempts = {};

    const checkTopstepAutoSync = async () => {
      if (checking) return;
      checking = true;
      try {
        const response = await authFetch('/api/projectx/status');
        if (!response.ok) return;
        const data = await response.json();
        if (!active) return;

        for (const connection of data.connections || []) {
          const attemptedAt = connection.autoSyncLastAttemptAt;
          if (!attemptedAt) continue;

          const previousAttempt = lastSeenAttempts[connection.connectionId];
          lastSeenAttempts[connection.connectionId] = attemptedAt;
          if (!initialized || !previousAttempt || previousAttempt === attemptedAt) continue;

          const result = connection.autoSyncLastResult || {};
          if (result.error) {
            setSyncNotification(`Topstep automatic sync failed: ${result.error}`);
          } else {
            const imported = Number(result.newTradesImported || 0);
            setSyncNotification(imported > 0
              ? `Topstep: ${imported} new trade${imported === 1 ? '' : 's'} imported`
              : 'Topstep automatic sync complete — no new trades');
            if (imported > 0) triggerReload();
          }
          setTimeout(() => {
            if (active) setSyncNotification(null);
          }, 6000);
        }
        initialized = true;
      } catch (err) {
        console.error('Failed to check Topstep automatic sync status:', err);
      } finally {
        checking = false;
      }
    };

    checkTopstepAutoSync();
    const intervalId = setInterval(checkTopstepAutoSync, 15000);
    return () => {
      active = false;
      clearInterval(intervalId);
    };
  }, []);

  const handleManualSync = async () => {
    const hasExpired = brokerStatuses.some(b =>
      (b.connections || []).some(c => c.expired)
    );
    if (hasExpired) {
      setSyncPopupOpen(true);
      return;
    }
    let anyNewTrades = false;
    for (const broker of brokerStatuses) {
      const conns = (broker.connections || []).filter(c => c.configured);
      if (conns.length === 0) continue;

      setSyncNotification(`Syncing trades from ${broker.name}...`);
      let totalSynced = 0;
      let totalNewTrades = 0;
      let syncFailed = false;

      for (const conn of conns) {
        try {
          const isTopstep = broker.name === 'Topstep';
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

      if (broker.name === 'Topstep') {
        setSyncNotification(syncFailed
          ? 'Topstep sync failed'
          : `Topstep incremental sync complete — ${totalNewTrades} new trade${totalNewTrades === 1 ? '' : 's'} imported`);
        if (totalNewTrades > 0) anyNewTrades = true;
      } else if (totalSynced > 0) {
        setSyncNotification(`Synced ${totalSynced} new trade${totalSynced !== 1 ? 's' : ''} from ${broker.name}`);
        anyNewTrades = true;
      } else if (syncFailed) {
        setSyncNotification(`Failed to sync ${broker.name}`);
      } else {
        setSyncNotification(`${broker.name} is up to date`);
      }
    }
    if (anyNewTrades) triggerReload();
    setTimeout(() => setSyncNotification(null), 4000);
  };

  const openForm = () => { setForceEditModal(true); setIsFormOpen(true); };
  const openFormWithDate = (dateKey) => { setForceEditModal(true); setPrefillDate(dateKey); setIsFormOpen(true); };
  const openEditForm = (trade) => { setForceEditModal(currentPage === 'dashboard'); setEditingTrade(trade); setIsFormOpen(true); };

  const filteredTrades=filterAccountDomain(trades,'trading',selectedAccounts,accountBrokers);
  const scopedTrades=isBacktesting?filterAccountDomain(scope.replay.trades,'backtesting',scope.settings.backtesting):filteredTrades;
  const scopedAccounts=filterReplayAccounts(scope.replay.accounts,scope.settings.backtesting);
  const {practice:scopedPractice,backtests:scopedBacktests}=splitReplayAccounts(scopedAccounts);
  const dashboardProps=isBacktesting?{trades:scopedTrades,backtesting:true,replayAccounts:scopedBacktests,evalFilter:'all',sidebarCollapsed}:{trades:filteredTrades,onOpenForm:openForm,onManualSync:handleManualSync,brokerStatuses,onOpenAddTrade:openFormWithDate,onEditTrade:openEditForm,dailyNotes,onSaveNote:handleSaveNote,onDeleteNote:handleDeleteNote,tags,strategyRules,evalFilter,setEvalFilter,sidebarCollapsed};

  const renderVirtualAnalytics=classic=>{
    if(!isBacktesting||!scopedPractice.length)return classic;
    const mixed=scopedBacktests.length>0;
    return <div className="space-y-4">
      {!mixed&&<h1 className="text-2xl font-bold text-text-primary">{currentPage==='analytics'?'Analytics':'Dashboard'}</h1>}
      <PracticeAccountSummary accounts={scopedPractice} mixed={mixed} onOpen={()=>navigate('backtesting')}/>
      {mixed&&classic}
    </div>;
  };
  const renderPage = () => {
    if(analyticsPage(currentPage)&&!scope.ready)return <div className="p-6 text-text-secondary text-sm">{scope.loadError?<><p role="alert">Could not load account preferences: {scope.loadError}</p><button className="text-accent underline mt-2" onClick={scope.retryLoad}>Retry</button></>:'Loading account preferences…'}</div>;
    if(analyticsPage(currentPage)&&isBacktesting&&(scope.replayLoading||scope.replayError))return <div className="p-6 text-text-secondary text-sm">{scope.replayError?<><p role="alert">Could not load virtual accounts: {scope.replayError}</p><button className="text-accent underline mt-2" onClick={scope.refreshReplay}>Retry</button></>:'Loading virtual accounts…'}</div>;
    switch (currentPage) {
      case 'dashboard':
        return renderVirtualAnalytics(<DashboardPage key={mode} {...dashboardProps} />);
      case 'trades':
        return (
          <TradeListPage
            trades={filteredTrades}
            triggerReload={triggerReload}
            onEdit={(trade) => { setForceEditModal(true); setEditingTrade(trade); setIsFormOpen(true); }}
           
            onOpenForm={openForm}
            tags={tags}
            strategyRules={strategyRules}
            dailyNotes={dailyNotes}
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteNote}
          />
        );
      case 'analytics':
        return renderVirtualAnalytics(<AnalyticsPage key={mode} trades={scopedTrades} backtesting={isBacktesting} evalFilter={isBacktesting?'all':evalFilter} setEvalFilter={isBacktesting?undefined:setEvalFilter} />);
      case 'strategy':
        return <StrategyPage trades={filteredTrades} evalFilter={evalFilter} setEvalFilter={setEvalFilter} />;
      case 'premarket':
        return <PreMarketPage trades={filteredTrades} />;
      case 'backtesting':
        return <BacktestingPage onStatistics={scope.ready?showStatistics:undefined} />;
      case 'settings':
        return <SettingsPage onSyncComplete={triggerReload} onNavigate={navigate} onOpenImport={() => setCsvImportOpen(true)} theme={theme} onThemeChange={handleThemeChange} customColors={customColors} tags={tags} triggerReload={triggerReload} />;
      case 'syncer':
        return <TradeSyncerPage />;
      case 'tradezella':
        return <TradeZellaImportPage triggerReload={triggerReload} />;
      default:
        return <DashboardPage key={mode} {...dashboardProps} />;
    }
  };

  return (
    <SidePanelContext.Provider value={setSidePanelOffset}>
    <DotGrid />
    <div className="flex min-h-screen relative z-[1]">
      <Sidebar
        currentPage={currentPage}
        onNavigate={navigate}
        onCollapsedChange={setSidebarCollapsed}
        onWidthChange={setSidebarWidth}
        trades={trades}
        selectedAccounts={isBacktesting?scope.settings.backtesting:selectedAccounts}
        setSelectedAccounts={isBacktesting?value=>scope.setSelection('backtesting',value):setSelectedAccounts}
        accountMode={mode} onAccountModeChange={scope.ready?changeMode:undefined}
        replayAccounts={scope.replay.accounts} accountLoading={!scope.ready||isBacktesting&&scope.replayLoading}
        accountBrokers={accountBrokers}
      />
      <main className="flex-1 min-h-screen transition-[margin] duration-200 max-lg:!ml-0" style={{ marginLeft: sidebarWidth, paddingRight: sidePanelOffset }}>
        <div className="p-6 lg:p-8">
          {syncNotification && (
            <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] flex items-center gap-2 bg-info/10 border border-info/30 rounded-lg px-4 py-3 text-info text-sm shadow-xl max-w-[min(90vw,560px)]">
              <Icons.RefreshCw className="w-4 h-4 animate-spin shrink-0" />
              <span>{syncNotification}</span>
            </div>
          )}
          {scope.saveError&&<div role="alert" className="mb-3 text-sm text-negative">Account preferences could not be saved. <button className="underline" onClick={scope.retrySave}>Retry</button></div>}
          {renderPage()}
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
          theme={theme}
          customColors={customColors}
          onThemeChange={handleThemeChange}
        />
      )}
    </div>
    </SidePanelContext.Provider>
  );
};

const init = () => {
  // Clean up any leftover OAuth hash fragments from the URL.
  if (window.location.hash) {
    window.history.replaceState(null, '', window.location.pathname);
  }
  const root = createRoot(document.getElementById('app'));
  root.render(<ConfirmationProvider><App /></ConfirmationProvider>);
};

window.onload = init;
