const React = require('react');
const { useState, useEffect, useCallback, useLayoutEffect, useRef } = React;
const {useConfirm}=require('../shared/AppModal');
const { authFetch } = require('../../helper.js');
const { TAG_COLOR_PRESETS } = require('../../utils/tagConstants');
const Icons = require('../shared/Icons');
const { useBrokerConnection, TRADOVATE_BROKERS, BROKER_CONFIGS } = require('../../hooks/useBrokerConnection');
const AccountManagementPanel = require('../settings/AccountManagementPanel');
const {TopstepCsvImportEntry,NamedCsvImportEntry,GenericCsvProviderSettings}=require('../settings/CsvSandbox');
const {FileSpreadsheet}=require('lucide-react');
const TradeZellaImportPage = require('./TradeZellaImportPage');
const HistoricalFuturesProviderPanel = require('../settings/HistoricalFuturesProviderPanel');
const ThemeSettings=require('../settings/ThemeSettings');
const {AlertSettingsPage}=require('../settings/AlertSettings');
const HistoryCollectionPanel=require('../settings/HistoryCollectionPanel');
const EconomicCalendarSettings=require('../settings/EconomicCalendarSettings');
const {providerCategories}=require('../../utils/providerCategories');
const {useStreamAuthority,refreshStreamAuthority}=require('../../utils/streamAuthority');
const {liveRequest}=require('../../utils/liveAccess');

const TIME_ZONE_OPTIONS = (() => {
  try {
    if (typeof Intl.supportedValuesOf === 'function') {
      return [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])].sort((a, b) => a.localeCompare(b));
    }
  } catch {}
  return ['UTC', 'Europe/London', 'Europe/Oslo', 'Europe/Stockholm', 'Europe/Berlin', 'Europe/Paris', 'America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];
})();

// Helper: relative time string from ISO date
const relativeTime = (iso) => {
  if (!iso) return null;
  const timestamp = new Date(iso).getTime();
  if (!Number.isFinite(timestamp)) return null;
  const diffMs = timestamp - Date.now();
  const mins = Math.ceil(Math.abs(diffMs) / 60000);
  if (mins < 1) return diffMs > 0 ? 'in less than a min' : 'just now';
  const suffix = diffMs > 0 ? 'from now' : 'ago';
  if (mins < 60) return diffMs > 0 ? `in ${mins} min` : `${mins} min ago`;
  const hrs = Math.ceil(mins / 60);
  if (hrs < 24) return diffMs > 0 ? `in ${hrs}h` : `${hrs}h ago`;
  const days = Math.ceil(hrs / 24);
  return diffMs > 0 ? `in ${days}d` : `${days}d ago`;
};

const TradovateBrokerSection = ({ hook, expandedBroker, toggleBroker, brokerHeaderBadge, statusDot }) => {
  const { config, label, connections, connectionsUsed, connectionLimit, canUseBrokerSync,
    atConnectionLimit, syncingId, showImportPrompt, environment, setEnvironment,
    connecting, selectedAcctIds, setSelectedAcctIds, savingAccounts, isTradovateGroup,
    handleConnect, handleSync, handleSyncAll, handleDisconnect,
    handleImportNow, toggleAcctSelection, handleEnableDisable,
    handleToggleEval } = hook;

  return (
    <div className="bg-bg-surface border border-border rounded-xl overflow-hidden">
      <button
        onClick={() => toggleBroker(config.key)}
        className="w-full flex items-center justify-between p-5 hover:bg-bg-page/50 transition-colors"
      >
        <div className="flex items-center gap-3">
          <img src={config.icon} alt={label} className="w-10 h-10 rounded-lg object-contain" />
          <div className="text-left">
            <h3 className="text-text-primary font-semibold text-sm">{label}</h3>
            <p className="text-text-tertiary text-xs">{config.subtitle}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {brokerHeaderBadge(connections)}
          {expandedBroker === config.key
            ? <Icons.ChevronUp className="w-4 h-4 text-text-secondary" />
            : <Icons.ChevronDown className="w-4 h-4 text-text-secondary" />}
        </div>
      </button>

      {expandedBroker === config.key && (
        <div className="px-5 pb-5 border-t border-border pt-4 space-y-4">
          <NamedCsvImportEntry provider={config.key}/>
          {(
            <>
              {isTradovateGroup && connections.filter(c => c.configured && !c.expired).length >= 2 && (
                <button onClick={handleSyncAll} disabled={syncingId !== null} className="w-full px-4 py-2.5 bg-accent text-accent-text text-sm font-medium rounded-lg hover:brightness-110 transition-all disabled:opacity-50 flex items-center justify-center gap-2">
                  <Icons.RefreshCw className={`w-4 h-4 ${syncingId === 'all' ? 'animate-spin' : ''}`} />
                  {syncingId === 'all' ? 'Syncing all...' : 'Sync All Connections'}
                </button>
              )}

              {connections.map(conn => (
                <div key={conn.connectionId} className="bg-bg-page/50 border border-border rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${statusDot(conn)}`}></span>
                      <span className="text-sm text-text-primary font-medium">
                        {label} <span className="capitalize">{conn.environment}</span>
                      </span>
                      {conn.label && <span className="text-xs text-text-secondary">— {conn.label}</span>}
                    </div>
                    <span className={`text-xs px-2 py-0.5 rounded-full ${
                      conn.configured && !conn.expired ? 'bg-positive/10 text-positive' :
                      conn.expired ? 'bg-warning/10 text-warning' : 'bg-text-secondary/10 text-text-secondary'
                    }`}>
                      {conn.configured && !conn.expired ? 'Active' : conn.expired ? 'Expired' : 'Inactive'}
                    </span>
                  </div>

                  {conn.accounts && conn.accounts.length > 0 && conn.configured && !conn.expired && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-text-secondary">Accounts</span>
                        {conn.selectedAccounts && conn.selectedAccounts.length > 0 && conn.selectedAccounts.length < conn.accounts.length && (
                          <span className="text-xs text-text-muted">{conn.selectedAccounts.length} of {conn.accounts.length} enabled</span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {conn.accounts.map(acct => {
                          const isEnabled = !conn.selectedAccounts || conn.selectedAccounts.length === 0 || conn.selectedAccounts.includes(acct.id);
                          const isSelected = selectedAcctIds.includes(acct.id);
                          return (
                            <button key={acct.id} onClick={() => toggleAcctSelection(acct.id)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer border ${
                                isSelected ? 'bg-accent/15 border-accent text-accent ring-1 ring-accent/30'
                                  : isEnabled ? 'bg-bg-surface border-border text-text-primary hover:border-accent/50'
                                    : 'bg-bg-surface/30 border-border/50 text-text-muted hover:border-border'
                              }`}>
                              <span className={`w-2 h-2 rounded-full ${isEnabled ? (acct.active ? 'bg-positive' : 'bg-warning') : 'bg-text-muted/30'}`}></span>
                              {acct.name}
                              {acct.balance != null && (
                                <span className={`text-[10px] font-mono ${isEnabled ? 'text-text-secondary' : 'text-text-muted/60'}`}>
                                  ${acct.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                      {selectedAcctIds.length > 0 && (
                        <div className="flex items-center gap-2">
                          <button onClick={() => handleEnableDisable(conn.connectionId, true)} disabled={savingAccounts === conn.connectionId}
                            className="px-3 py-1.5 bg-positive/10 text-positive text-xs font-medium rounded-lg hover:bg-positive/20 transition-colors disabled:opacity-50">
                            {savingAccounts === conn.connectionId ? 'Saving...' : `Enable (${selectedAcctIds.length})`}
                          </button>
                          <button onClick={() => handleEnableDisable(conn.connectionId, false)} disabled={savingAccounts === conn.connectionId}
                            className="px-3 py-1.5 bg-negative/10 text-negative text-xs font-medium rounded-lg hover:bg-negative/20 transition-colors disabled:opacity-50">
                            {savingAccounts === conn.connectionId ? 'Saving...' : `Disable (${selectedAcctIds.length})`}
                          </button>
                          <button onClick={() => setSelectedAcctIds([])} className="px-2 py-1.5 text-text-muted text-xs hover:text-text-secondary transition-colors">Clear</button>
                        </div>
                      )}
                    </div>
                  )}

                  {conn.lastSyncTime && <p className="text-xs text-text-muted">Last sync: {relativeTime(conn.lastSyncTime)}</p>}

                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-text-secondary">Eval Account</span>
                      <span className="text-[10px] text-text-muted">(marks all synced trades as eval)</span>
                    </div>
                    <button
                      onClick={() => handleToggleEval(conn.connectionId, !conn.isEval)}
                      className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer ${conn.isEval ? 'bg-accent' : 'bg-border'}`}
                    >
                      <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${conn.isEval ? 'translate-x-4' : ''}`} />
                    </button>
                  </div>

                  {showImportPrompt === conn.connectionId && (
                    <div className="bg-accent/5 border border-accent/20 rounded-lg p-3">
                      <p className="text-sm text-text-primary font-medium mb-1">Import trades</p>
                      <p className="text-xs text-text-secondary mb-3">Import all your past fills from {label}, or just today's trades.</p>
                      <div className="flex gap-2">
                        <button onClick={() => handleImportNow(conn.connectionId, false)} disabled={syncingId !== null}
                          className="flex-1 px-3 py-2 bg-accent text-accent-text text-xs font-medium rounded-lg hover:brightness-110 transition-all disabled:opacity-50">
                          {syncingId === conn.connectionId ? 'Importing...' : 'Import all trades'}
                        </button>
                        <button onClick={() => handleImportNow(conn.connectionId, true)} disabled={syncingId !== null}
                          className="flex-1 px-3 py-2 border border-border text-text-secondary text-xs font-medium rounded-lg hover:text-text-primary transition-colors disabled:opacity-50">
                          {syncingId === conn.connectionId ? 'Importing...' : "Today's trades"}
                        </button>
                      </div>
                    </div>
                  )}

                  {showImportPrompt !== conn.connectionId && (
                    <div className="flex items-center gap-2">
                      {conn.expired ? (
                        <button onClick={handleConnect} disabled={connecting}
                          className="px-3 py-1.5 bg-warning/10 text-warning text-xs font-medium rounded-lg hover:bg-warning/20 transition-colors disabled:opacity-50">
                          {connecting ? 'Reconnecting...' : 'Reconnect'}
                        </button>
                      ) : conn.configured ? (
                        <button onClick={() => handleSync(conn.connectionId)} disabled={syncingId !== null}
                          className="px-3 py-1.5 bg-accent text-accent-text text-xs font-medium rounded-lg hover:brightness-110 transition-all disabled:opacity-50 flex items-center gap-1.5">
                          <Icons.RefreshCw className={`w-3.5 h-3.5 ${syncingId === conn.connectionId ? 'animate-spin' : ''}`} />
                          {syncingId === conn.connectionId ? 'Syncing...' : 'Sync Now'}
                        </button>
                      ) : null}
                      <button onClick={() => handleDisconnect(conn.connectionId)}
                        className="px-3 py-1.5 text-text-secondary text-xs font-medium hover:text-negative hover:bg-negative/10 rounded-lg transition-colors">
                        Disconnect
                      </button>
                    </div>
                  )}
                </div>
              ))}

              {connections.length === 0 ? (
                <>
                  <div className="bg-bg-page/50 rounded-lg p-3">
                    <p className="text-xs text-text-secondary leading-relaxed">Connect your {label} account to automatically sync your fills into RR Metrics.</p>
                  </div>
                  {isTradovateGroup && (
                    <div>
                      <label className="block text-xs font-medium text-text-secondary mb-1">Environment</label>
                      <select value={environment} onChange={(e) => setEnvironment(e.target.value)}
                        className="w-full px-3 py-2 bg-bg-input border border-border rounded-lg text-sm text-text-primary focus:outline-none focus:border-accent">
                        <option value="demo">Demo</option>
                        <option value="live">Live</option>
                      </select>
                    </div>
                  )}
                  <button onClick={handleConnect} disabled={connecting}
                    className="px-4 py-2 bg-accent text-accent-text text-sm font-medium rounded-lg hover:brightness-110 transition-all disabled:opacity-50">
                    {connecting ? 'Connecting...' : `Connect with ${label}`}
                  </button>
                </>
              ) : (
                <div className="flex items-center justify-between pt-2 border-t border-border">
                  <span/>
                  <div className="flex items-center gap-3">
                    {isTradovateGroup && (
                      <select value={environment} onChange={(e) => setEnvironment(e.target.value)}
                        className="px-2 py-1.5 bg-bg-input border border-border rounded-lg text-xs text-text-primary focus:outline-none focus:border-accent">
                        <option value="demo">Demo</option>
                        <option value="live">Live</option>
                      </select>
                    )}
                    <button onClick={handleConnect} disabled={connecting || atConnectionLimit}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-bg-input border border-border text-text-primary text-xs font-medium rounded-lg hover:border-accent transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      title={atConnectionLimit ? 'Connection limit reached' : `Add another ${label} connection`}>
                      <Icons.Plus className="w-3.5 h-3.5" />
                      Connect Another
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

const RobinhoodBrokerSection = ({ hook, expandedBroker, toggleBroker, brokerHeaderBadge, statusDot }) => {
  const { config, label, connections, connectionsUsed, connectionLimit, canUseBrokerSync,
    atConnectionLimit, syncingId, showImportPrompt, connecting,
    credentials, setCredentials,
    handleConnect, handleSync, handleDisconnect,
    handleImportNow } = hook;

  return (
    <div className="bg-bg-surface border border-border rounded-xl overflow-hidden">
      <button
        onClick={() => toggleBroker(config.key)}
        className="w-full flex items-center justify-between p-5 hover:bg-bg-page/50 transition-colors"
      >
        <div className="flex items-center gap-3">
          <img src={config.icon} alt={label} className="w-10 h-10 rounded-lg object-contain" />
          <div className="text-left">
            <h3 className="text-text-primary font-semibold text-sm">{label}</h3>
            <p className="text-text-tertiary text-xs">{config.subtitle}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {brokerHeaderBadge(connections)}
          {expandedBroker === config.key
            ? <Icons.ChevronUp className="w-4 h-4 text-text-secondary" />
            : <Icons.ChevronDown className="w-4 h-4 text-text-secondary" />}
        </div>
      </button>

      {expandedBroker === config.key && (
        <div className="px-5 pb-5 border-t border-border pt-4 space-y-4">
          {(
            <>
              {connections.map(conn => (
                <div key={conn.connectionId} className="bg-bg-page/50 border border-border rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${statusDot(conn)}`}></span>
                      <span className="text-sm text-text-primary font-medium">{label}</span>
                      {conn.label && <span className="text-xs text-text-secondary">— {conn.label}</span>}
                    </div>
                    <span className={`text-xs px-2 py-0.5 rounded-full ${
                      conn.configured && !conn.expired ? 'bg-positive/10 text-positive' :
                      conn.expired ? 'bg-warning/10 text-warning' : 'bg-text-secondary/10 text-text-secondary'
                    }`}>
                      {conn.configured && !conn.expired ? 'Active' : conn.expired ? 'Expired' : 'Inactive'}
                    </span>
                  </div>

                  {conn.lastSyncTime && <p className="text-xs text-text-muted">Last sync: {relativeTime(conn.lastSyncTime)}</p>}

                  {showImportPrompt === conn.connectionId && (
                    <div className="bg-accent/5 border border-accent/20 rounded-lg p-3">
                      <p className="text-sm text-text-primary font-medium mb-1">Import trades</p>
                      <p className="text-xs text-text-secondary mb-3">Import your past trades from {label}.</p>
                      <button onClick={() => handleImportNow(conn.connectionId, false)} disabled={syncingId !== null}
                        className="w-full px-3 py-2 bg-accent text-accent-text text-xs font-medium rounded-lg hover:brightness-110 transition-all disabled:opacity-50">
                        {syncingId === conn.connectionId ? 'Importing...' : 'Import all trades'}
                      </button>
                    </div>
                  )}

                  {showImportPrompt !== conn.connectionId && (
                    <div className="flex items-center gap-2">
                      {conn.expired ? (
                        <button onClick={handleConnect} disabled={connecting}
                          className="px-3 py-1.5 bg-warning/10 text-warning text-xs font-medium rounded-lg hover:bg-warning/20 transition-colors disabled:opacity-50">
                          {connecting ? 'Reconnecting...' : 'Reconnect'}
                        </button>
                      ) : conn.configured ? (
                        <button onClick={() => handleSync(conn.connectionId)} disabled={syncingId !== null}
                          className="px-3 py-1.5 bg-accent text-accent-text text-xs font-medium rounded-lg hover:brightness-110 transition-all disabled:opacity-50 flex items-center gap-1.5">
                          <Icons.RefreshCw className={`w-3.5 h-3.5 ${syncingId === conn.connectionId ? 'animate-spin' : ''}`} />
                          {syncingId === conn.connectionId ? 'Syncing...' : 'Sync Now'}
                        </button>
                      ) : null}
                      <button onClick={() => handleDisconnect(conn.connectionId)}
                        className="px-3 py-1.5 text-text-secondary text-xs font-medium hover:text-negative hover:bg-negative/10 rounded-lg transition-colors">
                        Disconnect
                      </button>
                    </div>
                  )}
                </div>
              ))}

              {connections.length === 0 ? (
                <>
                  <div className="bg-bg-page/50 rounded-lg p-3">
                    <p className="text-xs text-text-secondary leading-relaxed">Connect your {label} account to automatically sync your trades into RR Metrics. Your credentials are used once to authenticate and are never stored.</p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-text-secondary mb-1">Email</label>
                    <input type="email" value={credentials.email} onChange={(e) => setCredentials(prev => ({ ...prev, email: e.target.value }))}
                      placeholder="your@email.com"
                      className="w-full px-3 py-2 bg-bg-input border border-border rounded-lg text-sm text-text-primary focus:outline-none focus:border-accent placeholder:text-text-muted" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-text-secondary mb-1">Password</label>
                    <input type="password" value={credentials.password} onChange={(e) => setCredentials(prev => ({ ...prev, password: e.target.value }))}
                      placeholder="Enter your password"
                      className="w-full px-3 py-2 bg-bg-input border border-border rounded-lg text-sm text-text-primary focus:outline-none focus:border-accent placeholder:text-text-muted" />
                  </div>
                  <button onClick={() => handleConnect({ email: credentials.email, password: credentials.password })}
                    disabled={connecting || !credentials.email || !credentials.password}
                    className="w-full px-4 py-2 bg-accent text-accent-text text-sm font-medium rounded-lg hover:brightness-110 transition-all disabled:opacity-50"
                    style={{ backgroundColor: connecting ? undefined : '#00C805' }}>
                    {connecting ? 'Connecting...' : `Connect with ${label}`}
                  </button>
                </>
              ) : (
                <div className="flex items-center justify-between pt-2 border-t border-border">
                  <span/>
                  <button onClick={handleConnect} disabled={connecting || atConnectionLimit}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-bg-input border border-border text-text-primary text-xs font-medium rounded-lg hover:border-accent transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    title={atConnectionLimit ? 'Connection limit reached' : `Add another ${label} connection`}>
                    <Icons.Plus className="w-3.5 h-3.5" />
                    Connect Another
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

const SettingsPage = ({ onSyncComplete, onNavigate, appearance, displayPreferences, tags, triggerReload }) => {
  const askConfirm=useConfirm();
  const [activeTab, setActiveTab] = useState(()=>new URLSearchParams(location.search).get('settings')==='notifications'?'notifications':'providers');
  const [providerFilter,setProviderFilter]=useState('All');
  const [message, setMessage] = useState(null);
  const {timeFormat,dateFormat,timeZone,developerTools,streamVerifiedSince}=displayPreferences.settings;
  const streamAuthority=useStreamAuthority();
  useEffect(()=>{if(streamVerifiedSince!=null)void refreshStreamAuthority(()=>liveRequest('stream-shadow',null,{}));},[streamVerifiedSince]);
  const displayDisabled=!displayPreferences.ready||displayPreferences.busy;
  const handleTimeFormatChange=format=>displayPreferences.save('timeFormat',format);
  const handleDateFormatChange=format=>displayPreferences.save('dateFormat',format);
  const handleTimeZoneChange=zone=>displayPreferences.save('timeZone',zone);
  const detectedTimeZone = (() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; }
    catch { return 'UTC'; }
  })();

  // --- ProjectX multi-connection state ---
  const [pxConnections, setPxConnections] = useState([]);
  const [pxConnectionsUsed, setPxConnectionsUsed] = useState(0);
  const [pxConnectionLimit, setPxConnectionLimit] = useState(0);
  const [pxUsername, setPxUsername] = useState('');
  const [pxApiKey, setPxApiKey] = useState('');
  const [pxConnecting, setPxConnecting] = useState(false);
  const [pxSyncingId, setPxSyncingId] = useState(null);
  const [pxSyncResults, setPxSyncResults] = useState({});
  const [pxDiagnostics, setPxDiagnostics] = useState({});
  const [pxDiagnosticLoading, setPxDiagnosticLoading] = useState(null);
  const [pxAccountDrafts, setPxAccountDrafts] = useState({});
  const [pxSavingAccounts, setPxSavingAccounts] = useState(null);
  const [pxAccountSaveMessages, setPxAccountSaveMessages] = useState({});
  const [pxShowNewForm, setPxShowNewForm] = useState(false);
  // Per-connection editing state for ProjectX accounts
  const [pxEditingConnId, setPxEditingConnId] = useState(null);
  const [pxEditSelectedAccounts, setPxEditSelectedAccounts] = useState([]);
  const [pxEditCopytradeEnabled, setPxEditCopytradeEnabled] = useState(false);
  const [pxEditLeadAccount, setPxEditLeadAccount] = useState(null);
  const [pxEditMultiplier, setPxEditMultiplier] = useState(1);

  // --- Tag state ---
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(TAG_COLOR_PRESETS[0]);
  const [editingTagId, setEditingTagId] = useState(null);
  const [editTagName, setEditTagName] = useState('');
  const [editTagColor, setEditTagColor] = useState('');

  const [expandedBroker, setExpandedBroker] = useState(null);
  const providerConfigurationRef=useRef(null),requestedProviderScroll=useRef(null);
  useLayoutEffect(()=>{
    if(activeTab!=='providers'||!expandedBroker||requestedProviderScroll.current!==expandedBroker)return;
    requestedProviderScroll.current=null;
    const node=providerConfigurationRef.current;
    if(!node)return;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    node.scrollIntoView({behavior:reduced?'instant':'smooth',block:'start',inline:'nearest'});
  },[activeTab,expandedBroker]);

  // --- Broker hooks (must be top-level, not in a loop) ---
  const hookOpts = { onSyncComplete, setMessage, setExpandedBroker };
  const tradovateHook = useBrokerConnection('tradovate', hookOpts);
  const ninjatraderHook = useBrokerConnection('ninjatrader', hookOpts);
  const alphaFuturesHook = useBrokerConnection('alpha_futures', hookOpts);
  const apexHook = useBrokerConnection('apex_trader_funding', hookOpts);
  const tradeifyHook = useBrokerConnection('tradeify', hookOpts);
  const mffHook = useBrokerConnection('my_funded_futures', hookOpts);
  const lucidHook = useBrokerConnection('lucid_trading', hookOpts);
  const topOneHook = useBrokerConnection('top_one_futures', hookOpts);
  const fundednextHook = useBrokerConnection('fundednext_futures', hookOpts);
  const blueGuardianHook = useBrokerConnection('blue_guardian', hookOpts);
  const robinhoodHook = useBrokerConnection('robinhood', hookOpts);
  const webullHook = useBrokerConnection('webull', hookOpts);
  const brokerHooks = {
    tradovate: tradovateHook,
    ninjatrader: ninjatraderHook,
    alpha_futures: alphaFuturesHook,
    apex_trader_funding: apexHook,
    tradeify: tradeifyHook,
    my_funded_futures: mffHook,
    lucid_trading: lucidHook,
    top_one_futures: topOneHook,
    fundednext_futures: fundednextHook,
    blue_guardian: blueGuardianHook,
    robinhood: robinhoodHook,
    webull: webullHook,
  };

  // =============================================
  // ProjectX data fetching
  // =============================================
  const fetchPxStatus = useCallback(async () => {
    try {
      const response = await authFetch('/api/projectx/status');
      const data = await response.json();
      setPxConnections(data.connections || []);
      setPxAccountDrafts(prev => {
        const next = { ...prev };
        (data.connections || []).forEach(conn => {
          const existing = next[conn.connectionId] || { selectedAccounts: conn.selectedAccounts || [], accountSettings: {} };
          const accountSettings = { ...existing.accountSettings };
          (conn.accounts || []).forEach(account => {
            const saved = conn.accountSettings?.[String(account.id)];
            accountSettings[String(account.id)] = {
              ...(accountSettings[String(account.id)] || saved || {
                type: conn.legacyIsEval || /EV/i.test(account.name) ? 'evaluation' : 'other',
                displayName: '',
                currencyCode: 'USD',
              }),
              // Preserve the broker's original account name separately from the editable local display name.
              accountName: saved?.accountName || account.name,
              currencyCode: (accountSettings[String(account.id)] || saved)?.currencyCode || 'USD',
            };
          });
          next[conn.connectionId] = {
            selectedAccounts: existing.selectedAccounts ?? (conn.selectedAccounts || []),
            accountSettings,
          };
        });
        return next;
      });
      // Automatic sync results are surfaced as brief app-wide notifications,
      // not repeated as a persistent diagnostic panel in Settings.
      setPxConnectionsUsed(data.connectionsUsed || 0);
      setPxConnectionLimit(data.connectionLimit || 0);
    } catch (err) {
      console.error('Failed to fetch ProjectX status:', err);
    }
  }, []);

  // Fetch all broker statuses on mount
  useEffect(() => {
    Object.values(brokerHooks).forEach(h => h.fetchStatus());
    fetchPxStatus();
  }, []);

  // Keep Topstep automatic-sync timing and progress current while Settings is open.
  useEffect(() => {
    const intervalId = window.setInterval(fetchPxStatus, 15 * 1000);
    return () => window.clearInterval(intervalId);
  }, [fetchPxStatus]);

  // =============================================
  // OAuth callback detection (shared across all Tradovate-compatible brokers)
  // =============================================
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('tv_code');
    const connId = params.get('tv_conn');
    const brokerParam = params.get('tv_broker') || 'tradovate';
    const error = params.get('tv_error');

    if (code || error) {
      window.history.replaceState({}, '', window.location.pathname);
    }

    if (error) {
      const brokerLabel = TRADOVATE_BROKERS.find(b => b.key === brokerParam)?.label || 'Broker';
      setMessage({ type: 'error', text: `${brokerLabel} OAuth failed. Please try again.` });
      return;
    }

    if (!code || !connId) return;

    const hook = brokerHooks[brokerParam] || brokerHooks.tradovate;
    const brokerLabel = TRADOVATE_BROKERS.find(b => b.key === brokerParam)?.label || 'Broker';

    const exchangeCode = async () => {
      hook.setConnecting(true);
      setMessage(null);
      try {
        const response = await authFetch('/api/tradovate/exchange', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, connectionId: connId }),
        });
        const data = await response.json();
        if (data.error) {
          setMessage({ type: 'error', text: data.error });
        } else {
          const actualBroker = data.broker || brokerParam;
          setMessage({ type: 'success', text: `${brokerLabel} connected successfully!` });
          hook.setShowImportPrompt(connId);
          setExpandedBroker(actualBroker);
          hook.fetchStatus();
        }
      } catch (err) {
        setMessage({ type: 'error', text: `Failed to connect ${brokerLabel}` });
      }
      hook.setConnecting(false);
    };
    exchangeCode();
  }, []);

  // =============================================
  // Webull OAuth callback detection
  // =============================================
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('webull_code');
    const connId = params.get('webull_connection');
    const error = params.get('wb_error');

    if (code || error) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    if (error) {
      setMessage({ type: 'error', text: 'Webull OAuth failed. Please try again.' });
      return;
    }
    if (!code || !connId) return;

    const exchangeCode = async () => {
      webullHook.setConnecting(true);
      setMessage(null);
      try {
        const response = await authFetch('/api/webull/exchange', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, connectionId: connId }),
        });
        const data = await response.json();
        if (data.error) {
          setMessage({ type: 'error', text: data.error });
        } else {
          setMessage({ type: 'success', text: 'Webull connected successfully!' });
          webullHook.setShowImportPrompt(connId);
          setExpandedBroker('webull');
          webullHook.fetchStatus();
        }
      } catch (err) {
        setMessage({ type: 'error', text: 'Failed to connect Webull' });
      }
      webullHook.setConnecting(false);
    };
    exchangeCode();
  }, []);

  // =============================================
  // ProjectX handlers
  // =============================================
  const handlePxConnect = async () => {
    if (!pxUsername.trim() || !pxApiKey.trim()) {
      setMessage({ type: 'error', text: 'Username and API key are required' });
      return;
    }
    setPxConnecting(true);
    setMessage(null);
    try {
      const response = await authFetch('/api/projectx/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: pxUsername.trim(), apiKey: pxApiKey.trim() }),
      });
      const data = await response.json();
      if (data.error) {
        setMessage({ type: 'error', text: data.error });
      } else {
        setMessage({ type: 'success', text: 'Connected to TopstepX!' });
        setPxApiKey('');
        setPxUsername('');
        setPxShowNewForm(false);
        fetchPxStatus();
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to connect to TopstepX' });
    }
    setPxConnecting(false);
  };

  const handlePxSaveAccounts = async (connectionId) => {
    const draft = pxAccountDrafts[connectionId];
    if (!draft || draft.selectedAccounts.length === 0) {
      setMessage({ type: 'error', text: 'Select at least one account to sync' });
      return;
    }
    setPxSavingAccounts(connectionId);
    setPxAccountSaveMessages(prev => ({ ...prev, [connectionId]: null }));
    setMessage(null);
    try {
      const copytradeConfig = pxEditingConnId === connectionId
        ? (pxEditCopytradeEnabled && pxEditLeadAccount ? { leadAccountId: pxEditLeadAccount, multiplier: pxEditMultiplier } : null)
        : (pxConnections.find(conn => conn.connectionId === connectionId)?.copytradeConfig || null);
      const response = await authFetch('/api/projectx/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connectionId,
          selectedAccounts: draft.selectedAccounts,
          accountSettings: draft.accountSettings,
          copytradeConfig,
        }),
      });
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error || 'Could not save account settings');
      setPxAccountSaveMessages(prev => ({ ...prev, [connectionId]: { type: 'success', text: 'Settings saved. Starting initial full-history import…' } }));
      await fetchPxStatus();
      await handlePxSync(connectionId, true);
    } catch (err) {
      const errorText = err.message || 'Failed to save account settings';
      setPxAccountSaveMessages(prev => ({ ...prev, [connectionId]: { type: 'error', text: errorText } }));
      setMessage({ type: 'error', text: errorText });
    } finally {
      setPxSavingAccounts(null);
    }
  };

  const updatePxAccountDraft = (connectionId, accountId, patch) => {
    setPxAccountDrafts(prev => {
      const current = prev[connectionId] || { selectedAccounts: [], accountSettings: {} };
      const existing = current.accountSettings[String(accountId)] || { type: 'other', displayName: '' };
      return {
        ...prev,
        [connectionId]: {
          ...current,
          accountSettings: { ...current.accountSettings, [String(accountId)]: { ...existing, ...patch } },
        },
      };
    });
  };

  const togglePxAccountSync = (connectionId, accountId) => {
    setPxAccountDrafts(prev => {
      const current = prev[connectionId] || { selectedAccounts: [], accountSettings: {} };
      const selected = current.selectedAccounts.includes(accountId)
        ? current.selectedAccounts.filter(id => id !== accountId)
        : [...current.selectedAccounts, accountId];
      return { ...prev, [connectionId]: { ...current, selectedAccounts: selected } };
    });
  };

  const handlePxAutoSyncChange = async (connectionId, enabled, intervalMinutes, eventDriven) => {
    try {
      const response = await authFetch('/api/projectx/auto-sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ connectionId, enabled, intervalMinutes, ...(eventDriven!==undefined?{eventDriven}:{}) }),
      });
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error || 'Could not update automatic sync');
      await fetchPxStatus();
      setMessage({ type: 'success', text: data.message });
    } catch (err) {
      setMessage({ type: 'error', text: err?.message || 'Could not update automatic sync' });
    }
  };

  const handlePxDiagnostics = async (connectionId) => {
    setPxDiagnosticLoading(connectionId);
    setPxDiagnostics(prev => ({ ...prev, [connectionId]: { loading: true } }));
    try {
      const response = await authFetch(`/api/projectx/reconstruction-diagnostics/${encodeURIComponent(connectionId)}`);
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error || 'Diagnostic analysis failed');
      setPxDiagnostics(prev => ({ ...prev, [connectionId]: data }));
    } catch (error) {
      setPxDiagnostics(prev => ({ ...prev, [connectionId]: { error: error.message || 'Diagnostic analysis failed' } }));
    } finally {
      setPxDiagnosticLoading(null);
    }
  };

  const handlePxSync = async (connectionId, fullHistory = false) => {
    setPxSyncingId(connectionId);
    setPxSyncResults(prev => ({ ...prev, [connectionId]: { type: 'info', text: fullHistory ? 'Full historical reconciliation running. This fetches the complete available trade and order history.' : 'Incremental sync running. Checking recent trades and current positions...' } }));
    setMessage(null);
    try {
      const response = await authFetch('/api/projectx/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ connectionId, fullHistory }),
      });
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error || `Sync request failed (HTTP ${response.status})`);
      const result = {
        ...data,
        type: data.partial || data.openPositionMismatch || data.positionCheckErrors?.length || data.warnings?.length ? 'warning' : 'success',
        text: data.message || 'Sync completed, but the server did not provide a summary.',
      };
      setPxSyncResults(prev => ({ ...prev, [connectionId]: result }));
      // Detailed sync diagnostics belong in the connection panel. Do not
      // duplicate a partial-import warning as a page-wide red error banner.
      setMessage(result.type === 'success' ? { type: 'success', text: result.text } : null);
      await fetchPxStatus();
      if (onSyncComplete) onSyncComplete();
    } catch (err) {
      const errorText = err?.message || String(err) || 'Unknown sync error';
      setPxSyncResults(prev => ({ ...prev, [connectionId]: { type: 'error', text: errorText } }));
      setMessage({ type: 'error', text: `TopstepX sync failed: ${errorText}` });
    } finally {
      setPxSyncingId(null);
    }
  };
  const handlePxClear = async (connectionId) => {
    const confirmed = await askConfirm({title:'Clear Topstep history?',message:'Clear all imported Topstep trades and raw execution history for this connection? Your Topstep login and selected accounts will be kept. This cannot be undone.',danger:true,confirmLabel:'Clear history'});
    if (!confirmed) return;

    setMessage(null);
    try {
      const response = await authFetch('/api/projectx/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ connectionId }),
      });
      const data = await response.json();
      if (!response.ok || data.error) {
        setMessage({ type: 'error', text: data.error || 'Failed to clear imported data' });
      } else {
        setMessage({
          type: 'success',
          text: `Cleared ${data.deletedPositions} imported trades and ${data.deletedRawLegs} raw execution records. Your connection is still active.`,
        });
        fetchPxStatus();
        if (onSyncComplete) onSyncComplete();
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to clear imported data' });
    }
  };

  const handlePxDisconnect = async (connectionId) => {
    if (!(await askConfirm({title:'Disconnect TopstepX?',message:'Disconnect this TopstepX connection?',danger:true,confirmLabel:'Disconnect'}))) return;
    setMessage(null);
    try {
      const response = await authFetch(`/api/projectx/connections/${connectionId}`, { method: 'DELETE' });
      const data = await response.json();
      if (data.error) {
        setMessage({ type: 'error', text: data.error });
      } else {
        setMessage({ type: 'success', text: 'Connection removed' });
        if (pxEditingConnId === connectionId) setPxEditingConnId(null);
        fetchPxStatus();
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to disconnect' });
    }
  };


  const startEditingPxConnection = (conn) => {
    setPxEditingConnId(conn.connectionId);
    setPxEditSelectedAccounts(conn.selectedAccounts || []);
    if (conn.copytradeConfig) {
      setPxEditCopytradeEnabled(true);
      setPxEditLeadAccount(conn.copytradeConfig.leadAccountId);
      setPxEditMultiplier(conn.copytradeConfig.multiplier || 1);
    } else {
      setPxEditCopytradeEnabled(false);
      setPxEditLeadAccount(null);
      setPxEditMultiplier(1);
    }
  };

  const togglePxEditAccount = (accountId) => {
    setPxEditSelectedAccounts(prev =>
      prev.includes(accountId)
        ? prev.filter(id => id !== accountId)
        : [...prev, accountId]
    );
  };

  // =============================================
  // Tag handlers (unchanged)
  // =============================================
  const handleCreateTag = async () => {
    if (!newTagName.trim()) return;
    try {
      const response = await authFetch('/api/makeTag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newTagName.trim(), color: newTagColor }),
      });
      const data = await response.json();
      if (data.error) {
        setMessage({ type: 'error', text: data.error });
      } else {
        setNewTagName('');
        setNewTagColor(TAG_COLOR_PRESETS[0]);
        if (triggerReload) triggerReload();
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to create tag' });
    }
  };

  const handleEditTag = async (tagId) => {
    if (!editTagName.trim()) return;
    try {
      const response = await authFetch('/api/updateTag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ _id: tagId, name: editTagName.trim(), color: editTagColor }),
      });
      const data = await response.json();
      if (data.error) {
        setMessage({ type: 'error', text: data.error });
      } else {
        setEditingTagId(null);
        if (triggerReload) triggerReload();
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to update tag' });
    }
  };

  const handleDeleteTag = async (tagId) => {
    if (!(await askConfirm({title:'Delete tag?',message:'This tag will be removed from all trades.',danger:true,confirmLabel:'Delete tag'}))) return;
    try {
      const response = await authFetch('/api/removeTag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ _id: tagId }),
      });
      const data = await response.json();
      if (data.error) {
        setMessage({ type: 'error', text: data.error });
      } else {
        if (triggerReload) triggerReload();
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to delete tag' });
    }
  };

  // =============================================
  // UI helpers
  // =============================================
  const tabs = [
    { id: 'providers', label: 'Providers' },
    { id: 'accounts', label: 'Account Management' },
    { id: 'tags', label: 'Tags' },
    { id: 'preferences', label: 'Preferences' },
    { id: 'security', label: 'Security' },
    { id: 'notifications', label: 'Alerts' },
    { id: 'economic-calendar', label: 'Economic Calendar' },
  ];

  const toggleBroker = (id) => {
    const next=expandedBroker===id?null:id;
    requestedProviderScroll.current=next;
    setExpandedBroker(next);
  };

  // Status dot color for a connection
  const statusDot = (conn) => {
    if (conn.configured && !conn.expired) return 'bg-positive';
    if (conn.expired) return 'bg-warning';
    return 'bg-negative';
  };

  // Badge for broker accordion header based on connections
  const brokerHeaderBadge = (connections) => {
    const configured = connections.filter(c => c.configured && !c.expired).length;
    const expired = connections.filter(c => c.expired).length;
    if (configured > 0 && expired === 0) {
      return (
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-positive/10 text-positive">
          {configured} Connected
        </div>
      );
    }
    if (configured > 0 && expired > 0) {
      return (
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-warning/10 text-warning">
          {configured} Connected, {expired} Expired
        </div>
      );
    }
    if (expired > 0) {
      return (
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-warning/10 text-warning">
          {expired} Expired
        </div>
      );
    }
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-text-secondary/10 text-text-secondary">
        Not Connected
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-text-primary">Settings</h1>
        <p className="text-text-secondary text-sm mt-1">Manage your account and integrations</p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 bg-bg-input rounded-lg p-1 w-fit">
        {tabs.map(tab => (
          <button
            key={tab.id}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              activeTab === tab.id
                ? 'bg-bg-surface text-text-primary'
                : 'text-text-secondary hover:text-text-primary'
            }`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Providers tab */}
      {activeTab === 'providers' && (
        <div className="space-y-6">
          {/* Message */}
          {message && (
            <div className={`p-3 rounded-lg text-sm ${
              message.type === 'error'
                ? 'bg-negative/10 border border-negative/30 text-negative'
                : 'bg-positive/10 border border-positive/30 text-positive'
            }`}>
              {message.text}
            </div>
          )}

          <div role="group" aria-label="Provider category" className="flex flex-wrap gap-1 bg-bg-input rounded-lg p-1 w-fit">
            {['All','Prop Firms','Market Data','Brokers'].map(category=><button type="button" key={category} aria-pressed={providerFilter===category} className={'px-4 py-2 rounded-md text-sm font-medium '+(providerFilter===category?'bg-bg-surface text-text-primary':'text-text-secondary hover:text-text-primary')} onClick={()=>{setProviderFilter(category);setExpandedBroker(null);requestedProviderScroll.current=null;}}>{category}</button>)}
          </div>

          {/* Unified broker and prop-firm grid */}
          {(() => {
            const providers = [
              ...TRADOVATE_BROKERS,
              { key: 'projectx', label: 'TopstepX', icon: '/assets/img/topstep.png', subtitle: 'Prop trading firm' },
              { key: 'generic_csv', label: 'Generic CSV', icon: null, subtitle: 'Completed-trade CSV import', importProvider: true },
              { key: 'tradezella', label: 'TradeZella', icon: null, subtitle: 'Trading journal CSV import', importProvider: true },
              { key: 'historical_futures', label: 'Historical Futures', icon: null, subtitle: 'Historical OHLCV market data', importProvider: true },
              { key: 'robinhood', label: 'Robinhood', icon: BROKER_CONFIGS.robinhood.icon, subtitle: BROKER_CONFIGS.robinhood.subtitle, comingSoon: true },
              { key: 'webull', label: 'Webull', icon: BROKER_CONFIGS.webull.icon, subtitle: BROKER_CONFIGS.webull.subtitle, comingSoon: true },
            ];

            const getProviderStatus = (provider) => {
              if (provider.importProvider) return { configured: 0, expired: 0 };
              if (provider.key === 'projectx') {
                return {
                  configured: pxConnections.filter(c => c.configured && !c.expired).length,
                  expired: pxConnections.filter(c => c.expired).length,
                };
              }
              const conns = brokerHooks[provider.key]?.connections || [];
              return {
                configured: conns.filter(c => c.configured && !c.expired).length,
                expired: conns.filter(c => c.expired).length,
              };
            };

            const sortedProviders = providers
              .filter(provider=>providerFilter==='All'||providerCategories(provider).includes(providerFilter))
              .map(provider => ({ ...provider, ...getProviderStatus(provider) }))
              .sort((a, b) => {
                const aConnected = a.configured > 0 ? 1 : 0;
                const bConnected = b.configured > 0 ? 1 : 0;
                return bConnected - aConnected || a.label.localeCompare(b.label);
              });

            return (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                  {sortedProviders.map(provider => {
                    const isExpanded = expandedBroker === provider.key;
                    return (
                      <button
                        key={provider.key}
                        onClick={() => toggleBroker(provider.key)}
                        disabled={provider.comingSoon}
                        aria-expanded={isExpanded}
                        aria-controls={isExpanded?'provider-configuration':undefined}
                        className={`bg-bg-surface border rounded-xl p-4 flex flex-col items-center gap-2 text-center transition-all ${
                          provider.comingSoon ? 'opacity-75 cursor-not-allowed border-border' :
                          isExpanded ? 'border-accent ring-1 ring-accent/20 cursor-pointer' : 'border-border hover:border-accent/40 hover:bg-bg-page/50 cursor-pointer'
                        }`}
                      >
                        {provider.icon ? <img src={provider.icon} alt={provider.label} className="w-10 h-10 rounded-lg object-contain" /> : provider.key === 'generic_csv' ? <div className="w-10 h-10 rounded-lg bg-bg-page border border-border flex items-center justify-center text-text-secondary"><FileSpreadsheet size={23} aria-hidden="true"/></div> : provider.key === 'tradezella' ? <div className="w-10 h-10 rounded-lg bg-[#6d4aff]/15 border border-[#8b72ff]/30 flex items-center justify-center text-[#a895ff] font-bold text-sm tracking-tight">TZ</div> : provider.key === 'historical_futures' ? <div className="w-10 h-10 rounded-lg bg-accent/10 border border-accent/20 flex items-center justify-center text-accent font-bold text-sm tracking-tight">HF</div> : <div className="w-10 h-10 rounded-lg bg-bg-page border border-border flex items-center justify-center text-text-secondary font-semibold text-sm">{provider.label.slice(0, 2).toUpperCase()}</div>}
                        <span className="text-text-primary font-semibold text-sm leading-tight">{provider.label}</span>
                        {provider.importProvider ? (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-text-secondary/10 text-text-secondary">{provider.key === 'historical_futures' ? 'Market Data' : 'CSV Import'}</span>
                        ) : provider.comingSoon ? (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-accent/10 text-accent font-medium">Coming Soon</span>
                        ) : provider.configured > 0 ? (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-positive/10 text-positive font-medium">
                            {provider.configured} Connected{provider.expired > 0 ? `, ${provider.expired} Expired` : ''}
                          </span>
                        ) : provider.expired > 0 ? (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-warning/10 text-warning font-medium">{provider.expired} Expired</span>
                        ) : (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-text-secondary/10 text-text-secondary">Not Connected</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {expandedBroker&&sortedProviders.some(p=>p.key===expandedBroker)&&<section id="provider-configuration" ref={providerConfigurationRef} aria-label="Provider configuration" className="scroll-mt-4">
                {expandedBroker && expandedBroker !== 'projectx' && expandedBroker !== 'tradezella' && brokerHooks[expandedBroker] && (
                  <div className="mt-3">
                    <TradovateBrokerSection
                      hook={brokerHooks[expandedBroker]}
                      expandedBroker={expandedBroker}
                      toggleBroker={toggleBroker}
                      brokerHeaderBadge={brokerHeaderBadge}
                      statusDot={statusDot}
                    />
                  </div>
                )}
                {expandedBroker === 'generic_csv' && <GenericCsvProviderSettings/>}
                {expandedBroker === 'tradezella' && (
                  <div className="mt-3 bg-bg-surface border border-border rounded-xl overflow-hidden">
                    <div className="flex items-center gap-3 p-5">
                      <div className="w-10 h-10 rounded-lg bg-[#6d4aff]/15 border border-[#8b72ff]/30 flex items-center justify-center text-[#a895ff] font-bold text-sm tracking-tight">TZ</div>
                      <div>
                        <h3 className="text-text-primary font-semibold text-sm">TradeZella</h3>
                        <p className="text-text-tertiary text-xs">Trading journal CSV import</p>
                      </div>
                    </div>
                    <div className="px-5 pb-5 border-t border-border pt-4">
                      <TradeZellaImportPage triggerReload={triggerReload} />
                    </div>
                  </div>
                )}
                {expandedBroker === 'historical_futures' && (
                  <div className="mt-3">
                    <div className="bg-bg-surface border border-border rounded-xl overflow-hidden">
                      <div className="flex items-center gap-3 p-5">
                        <div className="w-10 h-10 rounded-lg bg-accent/10 border border-accent/20 flex items-center justify-center text-accent font-bold text-sm tracking-tight">HF</div>
                        <div>
                          <h3 className="text-text-primary font-semibold text-sm">Historical Futures</h3>
                          <p className="text-text-tertiary text-xs">Source-owned historical OHLCV datasets</p>
                        </div>
                      </div>
                      <div className="px-5 pb-5 border-t border-border pt-4">
                        <HistoricalFuturesProviderPanel />
                      </div>
                    </div>
                  </div>
                )}
                {expandedBroker === 'projectx' && (
                  <div className="mt-3">
                    <div className="bg-bg-surface border border-border rounded-xl overflow-hidden">
                      <div className="flex items-center justify-between p-5">
                        <div className="flex items-center gap-3">
                          <img src="/assets/img/topstep.png" alt="TopstepX" className="w-10 h-10 rounded-lg object-contain" />
                          <div className="text-left">
                            <h3 className="text-text-primary font-semibold text-sm">TopstepX</h3>
                            <p className="text-text-tertiary text-xs">Prop trading firm</p>
                          </div>
                        </div>
                        {brokerHeaderBadge(pxConnections)}
                      </div>
                      <div className="px-5 pb-5 border-t border-border pt-4 space-y-4">
                        <TopstepCsvImportEntry /> 
                        {(
                          <>
                            {pxConnections.map(conn => (
                              <div key={conn.connectionId} className="bg-bg-page/50 border border-border rounded-lg p-4 space-y-3">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-2.5">
                                    <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${statusDot(conn)}`}></span>
                                    <span className="text-sm text-text-primary font-medium">TopstepX <span className="capitalize">{conn.environment}</span></span>
                                    {conn.label && <span className="text-xs text-text-secondary">— {conn.label.replace(/^TopstepX — /,'')}</span>}
                                  </div>
                                  <span className={`text-xs px-2 py-0.5 rounded-full ${
                                    conn.configured && !conn.expired ? 'bg-positive/10 text-positive' :
                                    conn.expired ? 'bg-warning/10 text-warning' : 'bg-text-secondary/10 text-text-secondary'
                                  }`}>
                                    {conn.configured && !conn.expired ? 'Active' : conn.expired ? 'Expired' : 'Inactive'}
                                  </span>
                                </div>

                                {conn.lastSyncTime && <p className="text-xs text-text-muted">Last sync: {relativeTime(conn.lastSyncTime)}</p>}
                                <label className="flex items-start gap-2 text-xs text-text-primary">
                                  <input type="checkbox" checked={conn.liveEnabled!==false} disabled={!conn.configured}
                                    onChange={async e=>{
                                      const enabled=e.target.checked;
                                      try{
                                        const response=await authFetch('/api/projectx/live-settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({connectionId:conn.connectionId,enabled})});
                                        if(!response.ok)throw Error('Could not update Live availability.');
                                        await fetchPxStatus();
                                      }catch(error){setMessage({type:'error',text:error.message});}
                                    }} className="mt-0.5 w-4 h-4 rounded border-border text-accent focus:ring-accent"/>
                                  <span><strong>Allow in Live Trading</strong><span className="block text-[11px] text-text-muted mt-0.5">Show this connection in the Live workspace. Does not enable order execution or alter journal synchronization.</span></span>
                                </label>
                                <div className="rounded-lg bg-bg-surface/70 border border-border px-3 py-2.5 space-y-2">
                                  <label className="flex items-start gap-2 text-xs text-text-primary">
                                    <input type="checkbox" checked={!!conn.fullSyncEnabled}
                                      onChange={async (e) => {
                                        const response = await authFetch('/api/projectx/full-sync-settings', {
                                          method: 'POST', headers: { 'Content-Type': 'application/json' },
                                          body: JSON.stringify({ connectionId: conn.connectionId, enabled: e.target.checked }),
                                        });
                                        const data = await response.json();
                                        if (!response.ok || data.error) setMessage({ type: 'error', text: data.error || 'Could not update full-history refresh setting' });
                                        else { setMessage({ type: 'success', text: data.message }); await fetchPxStatus(); }
                                      }}
                                      disabled={!conn.setupCompleted || !conn.configured || conn.expired}
                                      className="mt-0.5 w-4 h-4 rounded border-border text-accent focus:ring-accent" />
                                    <span><strong>Automatically refresh complete trade history every 7 days</strong><span className="block text-[11px] text-text-muted mt-0.5">Off by default. When enabled, Topstep history and order records are fully fetched weekly. Normal syncs still check the recent 24 hours.</span></span>
                                  </label>
                                  <div className="flex items-center justify-between gap-3">
                                    <label className="flex items-center gap-2 text-xs text-text-primary font-medium">
                                      <input type="checkbox" checked={!!conn.autoSyncEnabled}
                                        onChange={(e) => handlePxAutoSyncChange(conn.connectionId, e.target.checked, conn.autoSyncIntervalMinutes || 5)}
                                        disabled={!conn.configured || conn.expired}
                                        className="w-4 h-4 rounded border-border text-accent focus:ring-accent" />
                                      Automatic sync
                                    </label>
                                    <select value={conn.autoSyncIntervalMinutes || 5}
                                      onChange={(e) => handlePxAutoSyncChange(conn.connectionId, !!conn.autoSyncEnabled, Number(e.target.value))}
                                      disabled={!conn.autoSyncEnabled}
                                      className="px-2 py-1 bg-bg-input border border-border rounded-md text-xs text-text-primary disabled:opacity-50">
                                      {[1, 5, 10, 15, 30].map(minutes => <option key={minutes} value={minutes}>{minutes} min</option>)}
                                    </select>
                                  </div>
                                  <label className="flex items-center gap-2 text-xs text-text-primary">
                                    <input type="checkbox" checked={!!conn.autoSyncEventsEnabled} disabled={!conn.autoSyncEnabled||!conn.configured||conn.expired}
                                      onChange={e=>handlePxAutoSyncChange(conn.connectionId,true,conn.autoSyncIntervalMinutes||5,e.target.checked)}
                                      className="w-4 h-4 rounded border-border text-accent focus:ring-accent"/>
                                    Import on live executions
                                  </label>
                                  {conn.autoSyncEnabled&&conn.autoSyncEventsEnabled&&<p className="text-[11px] text-text-muted">Background User Hub: {conn.autoSyncEventState==='listening'?(conn.autoSyncEventPending?'Connected · reconciling broker history, polling fallback':'Connected · execution-driven, hourly integrity check'):conn.autoSyncEventState==='connecting'?'Connecting · polling fallback':'Unavailable · polling fallback'}. The interval above is the fallback.</p>}
                                  <p className="text-[11px] text-text-muted">{conn.autoSyncEnabled ? (conn.autoSyncStartedAt ? 'Automatic sync: Syncing…' : conn.autoSyncEventsEnabled&&conn.autoSyncEventState==='listening'?'Automatic sync: waiting for executions or reconciliation':conn.autoSyncNextAt ? `Next automatic sync: ${relativeTime(conn.autoSyncNextAt)}` : 'Automatic sync is enabled') : 'Off — sync manually using Sync Now'}</p>
                                  {conn.autoSyncLastError && <p className="text-[11px] text-negative">Last automatic sync error: {conn.autoSyncLastError}</p>}
                                  {conn.autoSyncLastAttemptAt && <p className="text-[11px] text-text-muted">Last automatic attempt: {relativeTime(conn.autoSyncLastAttemptAt)}</p>}
                                  <p className="text-[11px] text-text-muted">Last complete-history import: {conn.lastFullSyncTime ? relativeTime(conn.lastFullSyncTime) : 'Not yet completed'}</p>
                                </div>

                                {developerTools===true && pxDiagnostics[conn.connectionId] && (
                                  <div className="rounded-lg border border-border bg-bg-surface/70 p-3 text-xs space-y-3">
                                    {pxDiagnostics[conn.connectionId].error ? (
                                      <p className="text-negative">{pxDiagnostics[conn.connectionId].error}</p>
                                    ) : (
                                      <>
                                        <div className="flex items-center justify-between gap-2">
                                          <div className="font-semibold text-text-primary">Read-only reconstruction diagnostics</div>
                                          <span className="text-[10px] text-text-muted">No broker API calls or database changes</span>
                                        </div>
                                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                                          {[
                                            ['Raw execution legs', pxDiagnostics[conn.connectionId].totalRawLegs],
                                            ['Accounts', pxDiagnostics[conn.connectionId].uniqueAccounts],
                                            ['Account / contract pairs', pxDiagnostics[conn.connectionId].uniqueContracts],
                                            ['Reconstructed positions', pxDiagnostics[conn.connectionId].reconstructedPositions],
                                            ['Reconstruction warnings', pxDiagnostics[conn.connectionId].warningCount],
                                            ['Affected instruments', pxDiagnostics[conn.connectionId].unsafeInstrumentCount],
                                          ].map(([label, value]) => <div key={label} className="rounded-md bg-bg-page/70 p-2"><div className="text-text-muted">{label}</div><div className="text-text-primary font-semibold text-base tabular-nums">{value ?? '—'}</div></div>)}
                                        </div>
                                        <div>
                                          <div className="font-semibold text-text-primary mb-1">Accounts in stored history</div>
                                          <div className="space-y-1">{(pxDiagnostics[conn.connectionId].accounts || []).map(account => <div key={account.accountId} className="flex justify-between gap-2 text-text-secondary"><span>{account.name} (ID {account.accountId})</span><span>{account.rawLegs} legs · {account.contracts} contracts</span></div>)}</div>
                                        </div>
                                        <div>
                                          <div className="font-semibold text-text-primary mb-1">Warnings by account, instrument and type</div>
                                          {pxDiagnostics[conn.connectionId].warningGroups?.length ? (
                                            <div className="space-y-2">{pxDiagnostics[conn.connectionId].warningGroups.map((group, index) => (
                                              <details key={index} className="rounded-md border border-border p-2">
                                                <summary className="cursor-pointer text-warning">{group.count} × {group.type} · Account {group.accountId} · {group.contractId}</summary>
                                                <div className="mt-2 space-y-2">{group.examples.map((example, i) => <div key={i} className="border-t border-border pt-2">
                                                  <div className="text-text-primary">{example.warning}</div>
                                                  {example.relatedLegs.map(leg => <div key={leg.id} className="text-[10px] text-text-muted">{leg.time} · Trade {leg.id} · Order {leg.orderId} · Fill {leg.fillId ?? '—'} · Side {leg.side} · Qty {leg.size} · Price {leg.price} · P&amp;L {leg.profitAndLoss ?? 'opening'} · {leg.voided ? 'Voided' : 'Active'}</div>)}
                                                </div>)}</div>
                                              </details>
                                            ))}</div>
                                          ) : <p className="text-positive">No reconstruction warnings found.</p>}
                                        </div>
                                      </>
                                    )}
                                  </div>
                                )}
                                {pxSyncResults[conn.connectionId] && (
                                  <div role="status" className={`rounded-lg border p-3 text-xs whitespace-pre-wrap break-words ${
                                    pxSyncResults[conn.connectionId].type === 'error'
                                      ? 'border-negative/40 bg-negative/10 text-negative'
                                      : pxSyncResults[conn.connectionId].type === 'warning'
                                        ? 'border-warning/40 bg-warning/10 text-warning'
                                        : pxSyncResults[conn.connectionId].type === 'success'
                                          ? 'border-positive/40 bg-positive/10 text-positive'
                                          : 'border-border bg-bg-surface text-text-secondary'
                                  }`}>
                                    <div className="font-semibold mb-1">
                                      {pxSyncResults[conn.connectionId].source === 'automatic'
                                        ? `Previous automatic sync result${pxSyncResults[conn.connectionId].attemptedAt ? ` · ${relativeTime(pxSyncResults[conn.connectionId].attemptedAt)}` : ''} (not currently syncing)`
                                        : pxSyncResults[conn.connectionId].type === 'error' ? 'TopstepX sync failed' :
                                          pxSyncResults[conn.connectionId].type === 'warning' ? 'TopstepX sync completed with warnings' :
                                          pxSyncResults[conn.connectionId].type === 'success' ? 'TopstepX sync complete' : 'TopstepX sync in progress'}
                                    </div>
                                    {pxSyncResults[conn.connectionId].text}
                                    {pxSyncResults[conn.connectionId].rawLegs !== undefined && (
                                      <div className="mt-2 pt-2 border-t border-current/20 space-y-1">
                                        <div>Raw execution legs: {pxSyncResults[conn.connectionId].rawLegs} · Imported positions: {pxSyncResults[conn.connectionId].synced} · Reconstructed open positions: {pxSyncResults[conn.connectionId].openPositions}</div>
                                        <div>TopstepX open positions: {pxSyncResults[conn.connectionId].brokerOpenPositions ?? '—'}</div>
                                        {pxSyncResults[conn.connectionId].reinstatedVoidedOrders > 0 && (
                                          <div>Filled orders reconciled despite voided trade legs: {pxSyncResults[conn.connectionId].reinstatedVoidedOrders}</div>
                                        )}
                                      </div>
                                    )}
                                    {pxSyncResults[conn.connectionId].warnings?.length > 0 && (
                                      <details className="mt-2 rounded-md border border-current/20 p-2">
                                        <summary className="cursor-pointer font-semibold">View {pxSyncResults[conn.connectionId].warnings.length} reconstruction warnings</summary>
                                        <ul className="list-disc pl-4 mt-2 space-y-1 max-h-72 overflow-y-auto">
                                          {pxSyncResults[conn.connectionId].warnings.map((warning, index) => <li key={index}>{warning}</li>)}
                                        </ul>
                                      </details>
                                    )}
                                    {pxSyncResults[conn.connectionId].positionCheckErrors?.length > 0 && (
                                      <div className="mt-2">
                                        <div className="font-semibold">Open-position check errors</div>
                                        <ul className="list-disc pl-4 mt-1 space-y-1">
                                          {pxSyncResults[conn.connectionId].positionCheckErrors.map((error, index) => <li key={index}>{error}</li>)}
                                        </ul>
                                      </div>
                                    )}
                                  </div>
                                )}

                                <div className="pt-2 border-t border-border space-y-3">
                                  {conn.setupCompleted ? (
                                    <div className="rounded-lg bg-bg-surface/70 border border-border p-4 space-y-2">
                                      <div className="text-sm font-medium text-text-primary">Topstep import is configured</div>
                                      <p className="text-xs text-text-secondary">Account selection, account types and currencies are locked after the initial import to protect existing journal data.</p>
                                      <p className="text-xs text-text-muted">{(conn.selectedAccounts || []).length} accounts selected · Setup saved</p>
                                      <button onClick={async () => {
                                        if (!(await askConfirm({title:'Reset Topstep setup?',message:'This deletes all imported Topstep trades and raw executions for this connection. You can then select accounts and configure them again.',danger:true,confirmLabel:'Reset setup'}))) return;
                                        try {
                                          const response = await authFetch('/api/projectx/reset-setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ connectionId: conn.connectionId }) });
                                          const data = await response.json();
                                          if (!response.ok || data.error) throw new Error(data.error || 'Could not reset setup');
                                          setPxAccountSaveMessages(prev => ({ ...prev, [conn.connectionId]: { type: 'success', text: 'Setup reset. Configure accounts and start a new initial import.' } }));
                                          await fetchPxStatus();
                                        } catch (error) { setMessage({ type: 'error', text: error.message || 'Could not reset setup' }); }
                                      }} className="px-3 py-2 border border-warning/40 text-warning text-xs font-medium rounded-lg">Reset setup &amp; start over</button>
                                    </div>
                                  ) : (
                                    <>
                                      <div className="flex items-center justify-between">
                                        <div>
                                          <h4 className="text-sm font-medium text-text-primary">Configure Topstep accounts</h4>
                                          <p className="text-xs text-text-muted">Choose accounts to import and set their account type and P&amp;L currency. These settings are locked after the initial import.</p>
                                        </div>
                                        <span className="text-xs text-text-secondary">{(pxAccountDrafts[conn.connectionId]?.selectedAccounts || []).length} selected</span>
                                      </div>
                                      {(conn.accounts || []).map(account => {
                                        const draft = pxAccountDrafts[conn.connectionId] || { selectedAccounts: [], accountSettings: {} };
                                        const accountSetting = draft.accountSettings[String(account.id)] || { type: 'other', currencyCode: 'USD' };
                                        return (
                                          <div key={account.id} className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_150px_110px] gap-2 items-center p-3 bg-bg-surface/60 border border-border rounded-lg">
                                            <label className="flex items-start gap-2 cursor-pointer min-w-0">
                                              <input type="checkbox" checked={draft.selectedAccounts.includes(account.id)}
                                                onChange={() => togglePxAccountSync(conn.connectionId, account.id)}
                                                className="mt-1 w-4 h-4 rounded border-border text-accent focus:ring-accent" />
                                              <span className="min-w-0">
                                                <span className="block text-sm font-medium text-text-primary break-words">{account.name}</span>
                                                <span className="block text-xs text-text-muted">ID {account.id}{account.balance !== undefined ? ` · ${account.balance?.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''}</span>
                                              </span>
                                            </label>
                                            <select value={accountSetting.type} onChange={e => updatePxAccountDraft(conn.connectionId, account.id, { type: e.target.value })}
                                              className="w-full px-2 py-2 bg-bg-input border border-border rounded-md text-xs text-text-primary">
                                              <option value="evaluation">Evaluation</option><option value="xfa">Express Funded (XFA)</option><option value="live_funded">Live Funded</option><option value="other">Other / Practice</option>
                                            </select>
                                            <select value={accountSetting.currencyCode || 'USD'} onChange={e => updatePxAccountDraft(conn.connectionId, account.id, { currencyCode: e.target.value })}
                                              className="w-full px-2 py-2 bg-bg-input border border-border rounded-md text-xs text-text-primary">
                                              <option value="USD">USD ($)</option><option value="EUR">EUR (€)</option><option value="GBP">GBP (£)</option><option value="CAD">CAD ($)</option><option value="AUD">AUD ($)</option><option value="CHF">CHF (Fr.)</option><option value="JPY">JPY (¥)</option>
                                            </select>
                                          </div>
                                        );
                                      })}
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <button onClick={() => startEditingPxConnection(conn)} className="px-3 py-2 border border-border text-text-secondary text-xs font-medium rounded-lg">Copy-trading options</button>
                                        <span className="text-[11px] text-text-muted">Your first action imports the complete available history for the selected accounts.</span>
                                        <div className="flex flex-col items-end gap-1">
                                          <button onClick={() => handlePxSaveAccounts(conn.connectionId)} disabled={pxSavingAccounts === conn.connectionId || !pxAccountDrafts[conn.connectionId]?.selectedAccounts?.length}
                                            className="px-4 py-2 bg-accent text-accent-text text-xs font-medium rounded-lg hover:brightness-110 transition-all disabled:opacity-50">
                                            {pxSavingAccounts === conn.connectionId || pxSyncingId === conn.connectionId ? 'Starting initial import…' : 'Save settings & start initial import'}
                                          </button>
                                          {pxAccountSaveMessages[conn.connectionId] && <div role="status" className={`text-xs ${pxAccountSaveMessages[conn.connectionId].type === 'error' ? 'text-negative' : 'text-positive'}`}>{pxAccountSaveMessages[conn.connectionId].text}</div>}
                                        </div>
                                      </div>
                                    </>
                                  )}
                                </div>

                                {!conn.setupCompleted && pxEditingConnId === conn.connectionId && (
                                  <div className="space-y-3 pt-2 border-t border-border">
                                    <div className="border border-border rounded-lg p-4 space-y-3">
                                      <label className="flex items-center gap-3 cursor-pointer">
                                        <input type="checkbox" checked={pxEditCopytradeEnabled}
                                          onChange={(e) => { setPxEditCopytradeEnabled(e.target.checked); if (!e.target.checked) { setPxEditLeadAccount(null); setPxEditMultiplier(1); } }}
                                          className="w-4 h-4 rounded border-border text-accent focus:ring-accent" />
                                        <div>
                                          <span className="text-sm text-text-primary font-medium">I am copytrading / tradesyncing</span>
                                          <p className="text-xs text-text-secondary mt-0.5">Only sync from a lead account and multiply quantity and P&L</p>
                                        </div>
                                      </label>
                                      {pxEditCopytradeEnabled && (
                                        <div className="pl-7 space-y-3">
                                          <div>
                                            <label className="block text-xs font-medium text-text-secondary mb-1">Lead Account</label>
                                            <select value={pxEditLeadAccount || ''} onChange={(e) => setPxEditLeadAccount(Number(e.target.value))}
                                              className="w-full px-3 py-2 bg-bg-input border border-border rounded-lg text-sm text-text-primary focus:outline-none focus:border-accent">
                                              <option value="">Select lead account</option>
                                              {(conn.accounts || []).filter(a => (pxAccountDrafts[conn.connectionId]?.selectedAccounts || pxEditSelectedAccounts).includes(a.id)).map(account => (
                                                <option key={account.id} value={account.id}>{account.name}</option>
                                              ))}
                                            </select>
                                          </div>
                                          <div>
                                            <label className="block text-xs font-medium text-text-secondary mb-1">Total Accounts (multiplier)</label>
                                            <input type="number" min="1" max="50" value={pxEditMultiplier}
                                              onChange={(e) => setPxEditMultiplier(Math.max(1, parseInt(e.target.value) || 1))}
                                              className="w-24 px-3 py-2 bg-bg-input border border-border rounded-lg text-sm text-text-primary focus:outline-none focus:border-accent" />
                                            <p className="text-xs text-text-muted mt-1">Quantity and P&L will be multiplied by this number</p>
                                          </div>
                                        </div>
                                      )}
                                    </div>

                                    <div className="flex gap-2">
                                      <button onClick={() => setPxEditingConnId(null)}
                                        className="px-4 py-2 text-text-secondary text-sm font-medium hover:text-text-primary transition-colors">Close copy-trading options</button>
                                    </div>
                                  </div>
                                )}

                                {conn.liveEnabled!==false&&conn.configured&&<HistoryCollectionPanel connectionId={conn.connectionId}/>}
                                {pxEditingConnId !== conn.connectionId && (
                                  <div className="flex items-center gap-2">
                                    {conn.configured && !conn.expired && conn.setupCompleted && (
                                      <>
                                        <button onClick={() => handlePxSync(conn.connectionId)} disabled={pxSyncingId !== null}
                                          className="px-3 py-1.5 bg-accent text-accent-text text-xs font-medium rounded-lg hover:brightness-110 transition-all disabled:opacity-50 flex items-center gap-1.5">
                                          <Icons.RefreshCw className={`w-3.5 h-3.5 ${pxSyncingId === conn.connectionId ? 'animate-spin' : ''}`} />
                                          {pxSyncingId === conn.connectionId ? 'Syncing...' : 'Sync Now'}
                                        </button>
                                        <button onClick={async () => { if (await askConfirm({title:'Full historical sync?',message:'Fetch all available TopstepX trade and order history for the selected accounts? This uses more API requests than a normal sync.',confirmLabel:'Start sync'})) handlePxSync(conn.connectionId, true); }} disabled={pxSyncingId !== null}
                                          className="px-3 py-1.5 text-text-secondary text-xs font-medium hover:text-text-primary hover:bg-bg-surface rounded-lg transition-colors disabled:opacity-50">Refresh complete trade history</button>
                                        {developerTools===true&&<button onClick={() => handlePxDiagnostics(conn.connectionId)} disabled={pxDiagnosticLoading !== null || pxSyncingId !== null}
                                          className="px-3 py-1.5 text-text-secondary text-xs font-medium hover:text-text-primary hover:bg-bg-surface rounded-lg transition-colors disabled:opacity-50">
                                          {pxDiagnosticLoading === conn.connectionId ? 'Analyzing stored data…' : 'Analyze stored trades'}
                                        </button>}

                                      </>
                                    )}
                                    <button onClick={() => handlePxDisconnect(conn.connectionId)}
                                      className="px-3 py-1.5 text-text-secondary text-xs font-medium hover:text-negative hover:bg-negative/10 rounded-lg transition-colors">Disconnect</button>
                                  </div>
                                )}
                              </div>
                            ))}

                            {pxConnections.length === 0 ? (
                              <>
                                <div className="bg-bg-page/50 rounded-lg p-3">
                                  <p className="text-xs text-text-secondary leading-relaxed">Connect your TopstepX account to sync trades automatically and trade in Live. You'll need a paid API subscription from Topstep ($29/month).</p>
                                </div>
                                <div className="space-y-3">
                                  <div>
                                    <label className="block text-xs font-medium text-text-secondary mb-1">Username</label>
                                    <input type="text" value={pxUsername} onChange={(e) => setPxUsername(e.target.value)} placeholder="Your TopstepX username"
                                      className="w-full px-3 py-2 bg-bg-input border border-border rounded-lg text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent" />
                                  </div>
                                  <div>
                                    <label className="block text-xs font-medium text-text-secondary mb-1">API Key</label>
                                    <input type="password" value={pxApiKey} onChange={(e) => setPxApiKey(e.target.value)} placeholder="Your TopstepX API key"
                                      className="w-full px-3 py-2 bg-bg-input border border-border rounded-lg text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent" />
                                  </div>
                                  <button onClick={handlePxConnect} disabled={pxConnecting}
                                    className="px-4 py-2 bg-accent text-accent-text text-sm font-medium rounded-lg hover:brightness-110 transition-all disabled:opacity-50">
                                    {pxConnecting ? 'Connecting...' : 'Connect'}
                                  </button>
                                </div>
                                <a href="https://help.topstep.com/en/articles/11187768-topstepx-api-access" target="_blank" rel="noopener noreferrer"
                                  className="inline-flex items-center gap-2 text-accent text-xs hover:underline">
                                  <Icons.FileText className="w-3.5 h-3.5" />How to get your API key
                                </a>
                              </>
                            ) : (
                              <div className="flex items-center justify-between pt-2 border-t border-border">
                                <span/>
                                <button onClick={() => setPxShowNewForm(true)} disabled={pxConnectionsUsed >= pxConnectionLimit && pxConnectionLimit > 0}
                                  className="flex items-center gap-1.5 px-3 py-1.5 bg-bg-input border border-border text-text-primary text-xs font-medium rounded-lg hover:border-accent transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                  title={pxConnectionsUsed >= pxConnectionLimit && pxConnectionLimit > 0 ? 'Connection limit reached' : 'Add another TopstepX connection'}>
                                  <Icons.Plus className="w-3.5 h-3.5" />Connect Another
                                </button>
                              </div>
                            )}

                            {pxConnections.length > 0 && pxShowNewForm && (
                              <div className="bg-bg-page/50 border border-border rounded-lg p-4 space-y-3">
                                <h4 className="text-sm font-medium text-text-primary">New TopstepX connection</h4>
                                <div>
                                  <label className="block text-xs font-medium text-text-secondary mb-1">Username</label>
                                  <input type="text" value={pxUsername} onChange={(e) => setPxUsername(e.target.value)} placeholder="Your TopstepX username"
                                    className="w-full px-3 py-2 bg-bg-input border border-border rounded-lg text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent" />
                                </div>
                                <div>
                                  <label className="block text-xs font-medium text-text-secondary mb-1">API Key</label>
                                  <input type="password" value={pxApiKey} onChange={(e) => setPxApiKey(e.target.value)} placeholder="Your TopstepX API key"
                                    className="w-full px-3 py-2 bg-bg-input border border-border rounded-lg text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent" />
                                </div>
                                <div className="flex gap-2">
                                  <button onClick={handlePxConnect} disabled={pxConnecting}
                                    className="px-4 py-2 bg-accent text-accent-text text-sm font-medium rounded-lg hover:brightness-110 transition-all disabled:opacity-50">
                                    {pxConnecting ? 'Connecting...' : 'Connect'}
                                  </button>
                                  <button onClick={() => setPxShowNewForm(false)}
                                    className="px-4 py-2 text-text-secondary text-sm font-medium hover:text-text-primary transition-colors">Cancel</button>
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )}
                </section>}
              </>
            );
          })()}
        </div>
      )}

      {activeTab === 'accounts' && <AccountManagementPanel triggerReload={triggerReload} />}

      {activeTab === 'notifications' && <AlertSettingsPage/>}
       {activeTab === 'economic-calendar' && <EconomicCalendarSettings/>}
      {activeTab === 'security' && <section className="rounded-xl border border-border bg-bg-surface p-5 space-y-3"><h3 className="text-sm font-semibold">Passkeys and browser access</h3><p className="text-sm text-text-secondary">Protect RR Metrics with a passkey, manage registered credentials, or lock this browser. Live and Practice use the same verified session after enrollment.</p><a href="/device-access" className="inline-flex rounded-lg border border-border bg-bg-input px-3 py-2 text-sm font-medium">Manage device access</a></section>}

      {/* Tags tab */}
      {activeTab === 'tags' && (
        <div className="space-y-6">
          {message && (
            <div className={`p-3 rounded-lg text-sm ${
              message.type === 'error'
                ? 'bg-negative/10 border border-negative/30 text-negative'
                : 'bg-positive/10 border border-positive/30 text-positive'
            }`}>
              {message.text}
            </div>
          )}

          {/* Create tag form */}
          <div className="bg-bg-surface border border-border rounded-xl p-6">
            <h3 className="text-text-primary font-semibold mb-4">Create Tag</h3>
            <div className="flex flex-wrap items-end gap-4">
              <div className="flex-1 min-w-[200px]">
                <label className="block text-xs font-medium text-text-secondary mb-1.5">Tag Name</label>
                <input
                  type="text"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  placeholder="e.g. Breakout, Scalp, News Play"
                  className="w-full px-3 py-2.5 bg-bg-input border border-border rounded-lg text-text-primary text-sm placeholder-text-muted focus:outline-none focus:border-accent transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1.5">Color</label>
                <div className="flex gap-1.5">
                  {TAG_COLOR_PRESETS.map(color => (
                    <button
                      key={color}
                      type="button"
                      className={`w-7 h-7 rounded-full border-2 transition-all ${
                        newTagColor === color ? 'border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: color }}
                      onClick={() => setNewTagColor(color)}
                    />
                  ))}
                </div>
              </div>
              <button
                type="button"
                className="px-4 py-2.5 bg-accent text-accent-text text-sm font-semibold rounded-lg hover:brightness-110 transition-all"
                onClick={handleCreateTag}
              >
                Add Tag
              </button>
            </div>
          </div>

          {/* Tag list */}
          <div className="bg-bg-surface border border-border rounded-xl p-6">
            <h3 className="text-text-primary font-semibold mb-4">Your Tags</h3>
            {(!tags || tags.length === 0) ? (
              <p className="text-text-tertiary text-sm">No tags yet. Create one above to get started.</p>
            ) : (
              <div className="space-y-2">
                {tags.map(tag => (
                  <div key={tag._id} className="flex items-center justify-between py-3 px-4 bg-bg-input border border-border rounded-lg">
                    {editingTagId === tag._id ? (
                      <div className="flex flex-wrap items-center gap-3 flex-1">
                        <input
                          type="text"
                          value={editTagName}
                          onChange={(e) => setEditTagName(e.target.value)}
                          className="px-3 py-1.5 bg-bg-surface border border-border rounded-lg text-text-primary text-sm focus:outline-none focus:border-accent transition-colors"
                        />
                        <div className="flex gap-1.5">
                          {TAG_COLOR_PRESETS.map(color => (
                            <button
                              key={color}
                              type="button"
                              className={`w-6 h-6 rounded-full border-2 transition-all ${
                                editTagColor === color ? 'border-white scale-110' : 'border-transparent'
                              }`}
                              style={{ backgroundColor: color }}
                              onClick={() => setEditTagColor(color)}
                            />
                          ))}
                        </div>
                        <button
                          type="button"
                          className="px-3 py-1.5 bg-accent text-accent-text text-xs font-semibold rounded-lg hover:brightness-110 transition-all"
                          onClick={() => handleEditTag(tag._id)}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="px-3 py-1.5 text-text-secondary text-xs hover:text-text-primary transition-colors"
                          onClick={() => setEditingTagId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-3">
                          <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: tag.color }}></span>
                          <span className="text-text-primary text-sm font-medium">{tag.name}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            className="p-1.5 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-bg-surface transition-colors"
                            onClick={() => { setEditingTagId(tag._id); setEditTagName(tag.name); setEditTagColor(tag.color); }}
                            title="Edit"
                          >
                            <Icons.Edit />
                          </button>
                          <button
                            className="p-1.5 rounded-lg text-text-tertiary hover:text-negative hover:bg-negative/10 transition-colors"
                            onClick={() => handleDeleteTag(tag._id)}
                            title="Delete"
                          >
                            <Icons.Trash />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Preferences tab */}
      {activeTab === 'preferences' && (
        <div className="bg-bg-surface border border-border rounded-xl p-6">
          <h3 className="text-text-primary font-semibold mb-4">Preferences</h3>
          <p className="mb-2 text-xs text-text-secondary">Date and time preferences are saved to your RR profile and shared across devices and addresses.</p>
          {displayPreferences.error&&<p role="alert" className="mb-2 text-xs text-negative">{displayPreferences.error} {!displayPreferences.ready&&<button className="underline" onClick={displayPreferences.retry}>Retry</button>}</p>}
          {displayPreferences.busy&&<p role="status" className="text-xs text-text-secondary">Saving preferences…</p>}

          {/* Time format */}
          <div className="flex items-center justify-between py-3 border-b border-border">
            <div>
              <div className="text-text-primary text-sm font-medium">Time format</div>
              <div className="text-text-tertiary text-xs mt-0.5">Choose how trade times are displayed throughout the app</div>
            </div>
            <div className="flex gap-1 bg-bg-input rounded-lg p-1">
              <button
                className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${timeFormat === '12h' ? 'bg-bg-surface text-text-primary' : 'text-text-secondary hover:text-text-primary'}`}
                disabled={displayDisabled}
                onClick={() => handleTimeFormatChange('12h')}
              >
                12-hour
              </button>
              <button
                className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${timeFormat === '24h' ? 'bg-bg-surface text-text-primary' : 'text-text-secondary hover:text-text-primary'}`}
                disabled={displayDisabled}
                onClick={() => handleTimeFormatChange('24h')}
              >
                24-hour
              </button>
            </div>
          </div>

          {/* Date format */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-border">
            <div>
              <div className="text-text-primary text-sm font-medium">Date format</div>
              <div className="text-text-tertiary text-xs mt-0.5">Choose how dates are entered and displayed in the trade editor</div>
            </div>
            <select
              disabled={displayDisabled}
              value={dateFormat}
              onChange={(e) => handleDateFormatChange(e.target.value)}
              className="min-w-56 max-w-full px-3 py-2 bg-bg-input border border-border rounded-lg text-sm text-text-primary focus:outline-none focus:border-accent"
            >
              <option value="auto">Automatic (browser locale)</option>
              <option value="dmy-dot">DD.MM.YYYY (19.11.2026)</option>
              <option value="dmy-slash">DD/MM/YYYY (19/11/2026)</option>
              <option value="mdy-slash">MM/DD/YYYY (11/19/2026)</option>
              <option value="ymd-dash">YYYY-MM-DD (2026-11-19)</option>
            </select>
          </div>

          {/* Time zone */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-border">
            <div>
              <div className="text-text-primary text-sm font-medium">Time zone</div>
              <div className="text-text-tertiary text-xs mt-0.5">Choose the time zone used for displayed trade dates and times</div>
            </div>
            <select
              disabled={displayDisabled}
              value={timeZone}
              onChange={(e) => handleTimeZoneChange(e.target.value)}
              className="min-w-56 max-w-full px-3 py-2 bg-bg-input border border-border rounded-lg text-sm text-text-primary focus:outline-none focus:border-accent"
            >
              <option value="auto">Automatic ({detectedTimeZone})</option>
              {TIME_ZONE_OPTIONS.map(zone => <option key={zone} value={zone}>{zone.replace(/_/g, ' ')}</option>)}
            </select>
          </div>

          {/* Developer tools */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-border">
            <div>
              <div className="text-text-primary text-sm font-medium">Show developer tools</div>
              <div className="text-text-tertiary text-xs mt-0.5">Test and diagnostic controls, such as the Automated Practice test and provider evidence</div>
            </div>
            <input type="checkbox" aria-label="Show developer tools" className="h-4 w-4" disabled={displayDisabled} checked={developerTools===true} onChange={e=>displayPreferences.save('developerTools',e.target.checked)}/>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-border">
            <div>
              <div className="text-text-primary text-sm font-medium">Verify Practice orders from the live stream</div>
              <div className="text-text-tertiary text-xs mt-0.5">Confirms a native TP/SL move from the TopstepX live stream instead of an extra REST read, which saves requests. Switches itself off at the first missed or late stream change found by the background check.</div>
              {streamVerifiedSince!=null&&streamAuthority.steppedBack&&<div role="alert" className="text-xs mt-1 text-red-500">Switched off automatically: the stream was {streamAuthority.steppedBack.outcome} for a {streamAuthority.steppedBack.kind??'change'} at {new Date(streamAuthority.steppedBack.detectedAt).toLocaleString()}. REST verification is in use. Turn this off and on again to resume.</div>}
            </div>
            <input type="checkbox" aria-label="Verify Practice orders from the live stream" className="h-4 w-4" disabled={displayDisabled} checked={streamVerifiedSince!=null} onChange={e=>displayPreferences.save('streamVerifiedSince',e.target.checked?Date.now():null)}/>
          </div>

          <div className="mt-4 pt-4 border-t border-border"><ThemeSettings appearance={appearance}/></div>
        </div>
      )}
    </div>
  );
};

// =====================================================

module.exports = SettingsPage;
