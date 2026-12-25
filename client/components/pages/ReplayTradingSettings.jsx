const {defaultExecutionHistory,validExecutionCount}=require('../../utils/replayExecutionHistory');
const React = require('react');
const InfoTooltip=require('../shared/InfoTooltip');
const {defaultConfirmations}=require('../../utils/practiceConfirmationPreferences');
const {ChartThemeFields,OrderLabelFields,TradeHistoryFields,ConfirmationFields}=require('../settings/ChartSettingGroups');
const { defaultMemory, RAW_CACHE_CHOICES, RETAINED_RESOLUTIONS } = require('../../utils/replayTradingDisplay');

function ReplayTradingSettings({ dialogRef, units, onChange, tagSide, onTagSideChange, showNavigation, onNavigationChange, spec, status, error, onRetry, onSave, onDiscard, chartTheme, onChartThemeChange, memory, onMemoryChange, pagedMode, executionHistory, onExecutionHistoryChange, followStatistics=false, crosshairSync='time',onCrosshairSyncChange,crosshairPriceAvailable=false, practiceConfirmations=null, onPracticeConfirmationsChange }) {
  const ready = status === 'ready';
  const saving = status === 'saving';
  const validCount=validExecutionCount(executionHistory.count);
  const close = () => { if (!saving) dialogRef.current?.close(); };
  return (
    <dialog ref={dialogRef} aria-labelledby="rr-trading-settings-title"
      style={{ position:"fixed", inset:0, margin:"auto", height:"fit-content", width: 440, maxWidth: "calc(100% - 2rem)", maxHeight: "calc(100% - 2rem)" }}
      className="overflow-y-auto m-auto rounded-xl border border-border bg-bg-surface text-text-primary shadow-2xl p-0 backdrop:bg-black/60"
      onClick={event => { if (event.target === event.currentTarget) close(); }}
      onCancel={event => { if (saving) event.preventDefault(); }}
      onClose={onDiscard}>
      <div className="p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 id="rr-trading-settings-title" className="text-lg font-semibold">Settings</h2>
          <button type="button" aria-label="Close settings" disabled={saving} onClick={close} className="text-text-muted hover:text-text-primary text-xl px-2">×</button>
        </div>
        <ChartThemeFields value={chartTheme} onChange={onChartThemeChange}/>
        <OrderLabelFields units={units} onChange={onChange} tagSide={tagSide} onTagSideChange={onTagSideChange} spec={spec} ready={ready}/>
        <div className="flex items-center gap-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showNavigation} disabled={!ready} onChange={e=>onNavigationChange(e.target.checked)}/>Show chart navigation controls</label><InfoTooltip text="Show or hide the zoom, scroll and reset buttons that appear when hovering near the bottom of the chart. Mouse and keyboard navigation remain available."/></div>
        {crosshairPriceAvailable&&<div className="space-y-2 border-t border-border pt-3"><div className="flex items-center gap-2"><h3 className="font-semibold text-sm">Crosshair synchronization</h3><InfoTooltip text="Time and price mirrors the same market price on charts showing the identical symbol, independently of each chart's zoom. Different symbols mirror time only."/></div><fieldset disabled={!ready} className="space-y-2">{[['off','Off'],['time','Time only'],['both','Time and price']].map(([mode,label])=><label key={mode} className="flex items-center gap-2 text-sm"><input type="radio" name="rr-crosshair-sync" checked={crosshairSync===mode} onChange={()=>onCrosshairSyncChange(mode)}/>{label}</label>)}</fieldset></div>}
        <div className="border-t border-border pt-3"><TradeHistoryFields value={executionHistory} onChange={onExecutionHistoryChange} ready={ready} followStatistics={followStatistics}/></div>
        {practiceConfirmations&&<div className="border-t border-border pt-3"><ConfirmationFields value={practiceConfirmations} onChange={onPracticeConfirmationsChange} ready={ready} note="Unchecked actions can submit an order directly. Changes apply after Save &amp; close."/></div>}
        <details className="border border-border rounded-lg p-3">
          <summary className="font-semibold text-sm cursor-pointer">Advanced · historical data cache</summary>
          <div className="space-y-3 mt-3">
            <div><div className="flex items-center gap-2"><label className="text-sm" htmlFor="rr-raw-cache">Raw source page cache per market</label><InfoTooltip text="Up to 20,000 source bars per page. Smaller caches use less memory; execution always uses the original resolution."/></div><select id="rr-raw-cache" disabled={!ready} value={memory.rawPages} onChange={e=>onMemoryChange({...memory,rawPages:Number(e.target.value)})} className="mt-1 w-full rounded border border-border bg-bg-input px-2 py-2 text-sm">{RAW_CACHE_CHOICES.map(n=><option key={n} value={n}>{n===3?'Automatic · 3 pages':n+' '+(n===1?'page':'pages')}</option>)}</select></div>
            <div><div className="flex items-center gap-2"><label className="text-sm" htmlFor="rr-chart-cache">Minimum retained inactive chart resolution</label><InfoTooltip text="Keep up to two recently used inactive chart series at or above this timeframe for quicker switching. Active charts retain their exact history; finer data can be reloaded from disk."/></div><select id="rr-chart-cache" disabled={!ready} value={memory.retainedResolution} onChange={e=>onMemoryChange({...memory,retainedResolution:e.target.value})} className="mt-1 w-full rounded border border-border bg-bg-input px-2 py-2 text-sm">{RETAINED_RESOLUTIONS.map(tf=><option key={tf} value={tf}>{tf==='auto'?'Automatic · active charts only':tf}</option>)}</select></div>
            {!pagedMode&&<p className="text-xs text-text-secondary">These preferences apply to paged replay sessions, not legacy content-hash sessions.</p>}

          </div>
        </details>
        {status === 'loading' && <p role="status" className="text-xs text-text-muted">Loading saved settings…</p>}
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <button type="button" disabled={!ready} className="text-sm text-text-secondary hover:text-text-primary disabled:opacity-40" onClick={() => {onChange(['currency']);onTagSideChange('right');onNavigationChange(true);if(crosshairPriceAvailable)onCrosshairSyncChange('time');onMemoryChange(defaultMemory());onExecutionHistoryChange(defaultExecutionHistory());if(practiceConfirmations)onPracticeConfirmationsChange(defaultConfirmations());}}>Reset defaults</button>
          <div className="flex items-center gap-2">
            <button type="button" disabled={saving} className="text-sm text-text-secondary disabled:opacity-40" onClick={close}>Cancel</button>
            {status === 'load-error' ? <button type="button" onClick={onRetry} className="rounded-lg bg-accent text-accent-text px-4 py-2 text-sm font-semibold">Retry</button> :
              <button type="button" disabled={!ready||!validCount} className="rounded-lg bg-accent text-accent-text px-4 py-2 text-sm font-semibold disabled:opacity-40" onClick={onSave}>{saving ? 'Saving…' : 'Save & close'}</button>}
          </div>
        </div>
      </div>
    </dialog>
  );
}
module.exports = ReplayTradingSettings;
