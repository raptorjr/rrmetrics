const React=require('react');
const {AppModal}=require('./AppModal');
// Shared quick picker: choosing a value does not itself change a chart.
function TimeframeQuickPicker({favorites,value,onSelect,onCancel,busy=false,error='',emptyMessage='No favourite timeframes. Add favourites using the chart toolbar.'}){
 return <AppModal title="Timeframe" onCancel={onCancel} busy={busy} dismissOnBackdrop initialFocusSelector={'button[aria-pressed="true"]:not(:disabled)'}>
  <div className="rr-mobile-tf-grid">{favorites.map(tf=><button key={tf} type="button" aria-pressed={tf===value} disabled={busy} onClick={()=>onSelect(tf)}>{tf}</button>)}</div>
  {!favorites.length&&<p className="text-sm text-text-secondary">{emptyMessage}</p>}
  {busy&&<p role="status">Changing timeframe…</p>}{error&&<p role="alert">{error}</p>}
 </AppModal>;
}
module.exports=TimeframeQuickPicker;
