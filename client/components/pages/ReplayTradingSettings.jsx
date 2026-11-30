const React = require('react');
const InfoTooltip=require('../shared/InfoTooltip');
const { LABEL_UNITS, formatTradingAmounts, defaultMemory, RAW_CACHE_CHOICES, RETAINED_RESOLUTIONS } = require('../../utils/replayTradingDisplay');

function ReplayTradingSettings({ dialogRef, units, onChange, tagSide, onTagSideChange, showNavigation, onNavigationChange, spec, status, error, onRetry, onSave, onDiscard, chartTheme, onChartThemeChange, memory, onMemoryChange, pagedMode }) {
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
          <div className="flex items-center gap-2"><label className="text-sm font-semibold" htmlFor="replay-chart-theme">Chart theme</label><InfoTooltip text="Applies immediately and is remembered in this browser."/></div>
          <select id="replay-chart-theme" className="mt-2 w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm" value={chartTheme} onChange={e=>onChartThemeChange(e.target.value)}>
            <option value="app">Follow application</option><option value="light">Light</option><option value="dark">Dark</option>
          </select>

        </div>
        <div>
          <div className="flex items-center gap-2"><h3 className="font-semibold text-sm">Order and position labels</h3><InfoTooltip text="Choose one or more units. Currency includes all contracts. Points, ticks and percentage describe price movement. Pending entries show distance from the current market, not profit or loss. Preview changes immediately, then save for all devices."/></div>
          <div className="mt-3"><div className="flex items-center gap-2"><span id="rr-trading-tag-side" className="text-sm">Label position</span><InfoTooltip text="Move position, stop-loss, take-profit and pending order labels away from the newest candles."/></div><div role="group" aria-labelledby="rr-trading-tag-side" className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-bg-input p-1">{['left','right'].map(side=><button key={side} type="button" disabled={!ready} aria-pressed={tagSide===side} onClick={()=>onTagSideChange(side)} className={'rounded-md py-2 text-sm font-medium disabled:opacity-40 '+(tagSide===side?'bg-accent text-accent-text':'text-text-secondary hover:text-text-primary')}>{side==='left'?'Left':'Right'}</button>)}</div></div>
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
        <div className="border border-border rounded-lg p-3 bg-bg-page text-xs">
          <div className="font-medium text-text-secondary mb-2">Preview · one contract</div>
          <div className="relative overflow-hidden rounded border border-border py-2 space-y-3">
            <svg aria-hidden="true" className="absolute inset-0 w-full h-full opacity-60 pointer-events-none" viewBox="0 0 300 120" preserveAspectRatio="none">
              {[15,25,32,28,44,40,58,51,65,58,77,70,90,82].map((v,i)=><g key={i} stroke={i%3===0?'rgb(var(--negative))':'rgb(var(--positive))'} fill={i%3===0?'rgb(var(--negative))':'rgb(var(--positive))'}><line x1={70+i*15} x2={70+i*15} y1={110-v-8} y2={110-v+12}/><rect x={66+i*15} y={110-v-3} width="8" height="10"/></g>)}
            </svg>
            {[['TP',96,'rgb(var(--positive))'],['Long',24,'rgb(var(--info))'],['SL',-80,'rgb(var(--negative))']].map(([label,ticks,color])=><div key={label} className={'relative flex px-2 '+(tagSide==='left'?'justify-start':'justify-end')}><div className="absolute left-0 right-0 top-1/2 border-t" style={{borderColor:color}}/><div className="relative max-w-full rounded border bg-bg-surface px-2 py-1 text-[11px] leading-tight break-words" style={{borderColor:color}}><span className="font-semibold mr-1" style={{color}}>{label}</span>{preview(ticks)}</div></div>)}
          </div>
        </div>
        <div className="flex items-center gap-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showNavigation} disabled={!ready} onChange={e=>onNavigationChange(e.target.checked)}/>Show chart navigation controls</label><InfoTooltip text="Show or hide the zoom, scroll and reset buttons that appear when hovering near the bottom of the chart. Mouse and keyboard navigation remain available."/></div>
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
          <button type="button" disabled={!ready} className="text-sm text-text-secondary hover:text-text-primary disabled:opacity-40" onClick={() => {onChange(['currency']);onTagSideChange('right');onNavigationChange(true);onMemoryChange(defaultMemory());}}>Reset defaults</button>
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
