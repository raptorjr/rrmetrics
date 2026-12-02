const React=require('react');
const Icons=require('./Icons');

// Fixed-width anchor: the surface grows left over the header, never moves
// the icon or the layout. Result text may wrap on a narrow device.
function JournalSyncButton({notice,onSync}){
 const busy=!!notice?.busy;
 return <div className="relative w-9 h-9 shrink-0">
  <button type="button" onClick={onSync} disabled={busy||!onSync}
   aria-label="Sync broker trades" title={notice?.message||'Sync broker trades'}
   className={`absolute right-0 top-0 min-h-9 flex items-center justify-end bg-bg-surface border rounded-lg shadow-sm hover:border-accent transition-[width,color,border-color] duration-200 disabled:cursor-default ${notice?'w-[min(400px,calc(100vw-4rem))] z-20':'w-9'} ${notice?.error?'border-negative/40 text-negative':notice?'border-info/40 text-info':'border-border text-text-secondary hover:text-text-primary'}`}>
   <span role="status" aria-live="polite" className={`min-w-0 text-left text-xs break-words transition-opacity duration-200 ${notice?'flex-1 opacity-100 pl-3 py-1':'w-0 opacity-0 overflow-hidden'}`}>{notice?.message??''}</span>
   <span className="w-[34px] h-[34px] shrink-0 flex items-center justify-center">
    <Icons.RefreshCw className={`w-4 h-4 ${busy?'animate-spin':''}`} />
   </span>
  </button>
 </div>;
}
module.exports=JournalSyncButton;
