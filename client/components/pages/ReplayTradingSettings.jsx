const React = require('react');
const { LABEL_UNITS, formatTradingAmounts, defaultMemory, RAW_CACHE_CHOICES, RETAINED_RESOLUTIONS } = require('../../utils/replayTradingDisplay');

function ReplayTradingSettings({ dialogRef, units, onChange, tagSide, onTagSideChange, spec, status, error, onRetry, onSave, onDiscard, chartTheme, onChartThemeChange, memory, onMemoryChange, pagedMode }) {
  const entry = spec.basePrice;
  const ready = status === 'ready';
  const saving = status === 'saving';
  const close = () => { if (!saving) dialogRef.current?.close(); };
  const preview = (ticks) => formatTradingAmounts({
    side: 'buy', entryPrice: entry, currentPrice: entry + ticks * spec.tickSize, openQuantity: 1,
  }, spec, units);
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
        <div>
          <label className="block text-sm font-semibold" htmlFor="replay-chart-theme">Chart theme</label>
          <select id="replay-chart-theme" className="mt-2 w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm" value={chartTheme} onChange={e=>onChartThemeChange(e.target.value)}>
            <option value="app">Follow application</option><option value="light">Light</option><option value="dark">Dark</option>
          </select>
          <p className="text-xs text-text-secondary mt-1">Applies immediately and is remembered in this browser.</p>
        </div>
        <div>
          <h3 className="font-semibold text-sm">Order and position labels</h3>
          <p className="text-xs text-text-muted mt-1">Choose one or more units. Preview changes immediately, then save them for all your devices.</p>
          <div className="mt-3"><label htmlFor="rr-trading-tag-side" className="block text-sm">Label position</label><select id="rr-trading-tag-side" value={tagSide} disabled={!ready} onChange={e=>onTagSideChange(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm"><option value="right">Right side</option><option value="left">Left side</option></select><p className="text-xs text-text-secondary mt-1">Move position, stop-loss, take-profit and pending order labels away from the newest candles.</p></div>
          <div className="mt-3 space-y-2">
            {LABEL_UNITS.map(unit => (
              <label key={unit.id} className="flex items-center gap-3 text-sm cursor-pointer">
                <input type="checkbox" checked={units.includes(unit.id)}
                  disabled={!ready || (units.length === 1 && units.includes(unit.id))}
                  onChange={event => {
                    const checked = event.currentTarget.checked;
                    onChange(previous => {
                      if (!checked && previous.length === 1) return previous;
                      return checked ? [...new Set([...previous, unit.id])] : previous.filter(id => id !== unit.id);
                    });
                  }} />
                {unit.label}
              </label>
            ))}
          </div>
        </div>
        <div className="border border-border rounded-lg p-3 space-y-2 bg-bg-page text-xs">
          <div className="font-medium text-text-secondary">Preview · one contract</div>
          <div className="flex flex-wrap items-center gap-2"><span className="text-emerald-400 font-semibold">TP</span><span>{preview(96)}</span></div>
          <div className="flex flex-wrap items-center gap-2"><span className="text-blue-400 font-semibold">Long</span><span>{preview(24)}</span></div>
          <div className="flex flex-wrap items-center gap-2"><span className="text-red-400 font-semibold">SL</span><span>{preview(-80)}</span></div>
        </div>
        <p className="text-xs text-text-muted">Currency includes all contracts. Points, ticks and percentage describe price movement. Pending entries show distance from the current market, not profit or loss.</p>
        <details className="border border-border rounded-lg p-3">
          <summary className="font-semibold text-sm cursor-pointer">Advanced · historical data cache</summary>
          <div className="space-y-3 mt-3">
            <div><label className="block text-sm" htmlFor="rr-raw-cache">Raw source page cache per market</label><select id="rr-raw-cache" disabled={!ready} value={memory.rawPages} onChange={e=>onMemoryChange({...memory,rawPages:Number(e.target.value)})} className="mt-1 w-full rounded border border-border bg-bg-input px-2 py-2 text-sm">{RAW_CACHE_CHOICES.map(n=><option key={n} value={n}>{n===3?'Automatic · 3 pages':n+' '+(n===1?'page':'pages')}</option>)}</select><p className="text-xs text-text-secondary mt-1">Up to 20,000 source bars per page. A smaller cache uses less memory; execution always uses the original resolution.</p></div>
            <div><label className="block text-sm" htmlFor="rr-chart-cache">Minimum retained inactive chart resolution</label><select id="rr-chart-cache" disabled={!ready} value={memory.retainedResolution} onChange={e=>onMemoryChange({...memory,retainedResolution:e.target.value})} className="mt-1 w-full rounded border border-border bg-bg-input px-2 py-2 text-sm">{RETAINED_RESOLUTIONS.map(tf=><option key={tf} value={tf}>{tf==='auto'?'Automatic · active charts only':tf}</option>)}</select><p className="text-xs text-text-secondary mt-1">Keep up to two recently used inactive chart series at or above this timeframe for quicker switching. Active charts keep their exact timeframe history; finer data can always be reloaded from disk.</p></div>
            {!pagedMode&&<p className="text-xs text-text-secondary">These preferences apply to paged replay sessions, not legacy content-hash sessions.</p>}
            <p className="text-xs text-text-secondary">Saved for all devices. Imported source files and indicator calculations are not changed.</p>
          </div>
        </details>
        {status === 'loading' && <p role="status" className="text-xs text-text-muted">Loading saved settings…</p>}
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <button type="button" disabled={!ready} className="text-sm text-text-secondary hover:text-text-primary disabled:opacity-40" onClick={() => {onChange(['currency']);onTagSideChange('right');onMemoryChange(defaultMemory());}}>Reset defaults</button>
          <div className="flex items-center gap-2">
            <button type="button" disabled={saving} className="text-sm text-text-secondary disabled:opacity-40" onClick={close}>Cancel</button>
            {status === 'load-error' ? <button type="button" onClick={onRetry} className="rounded-lg bg-accent text-accent-text px-4 py-2 text-sm font-semibold">Retry</button> :
              <button type="button" disabled={!ready} className="rounded-lg bg-accent text-accent-text px-4 py-2 text-sm font-semibold disabled:opacity-40" onClick={onSave}>{saving ? 'Saving…' : 'Save & close'}</button>}
          </div>
        </div>
      </div>
    </dialog>
  );
}
module.exports = ReplayTradingSettings;
