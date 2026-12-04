const React=require('react');
// Shared Virtual/Live workspace geometry. Hosts own lifecycle and data.
function TradingWorkspaceHeader({left,account,right}){
 return <header className="shrink-0 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-border bg-bg-surface px-3 py-2"><div className="min-w-0">{left}</div>{account}<div className="flex min-w-0 justify-end items-center gap-2">{right}</div></header>;
}
function TradingWorkspaceBody({chart,sidebar}){
 return <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_300px] gap-1 overflow-auto"><div className="relative flex flex-col min-h-[320px] lg:min-h-0 min-w-0 overflow-hidden bg-bg-surface">{chart}</div><aside className="min-h-0 overflow-y-auto flex flex-col gap-2 p-1 bg-bg-page">{sidebar}</aside></div>;
}
function TradingWorkspaceHistory({title,children}){
 const [open,setOpen]=React.useState(false);
 const id=React.useId();
 return <section className="shrink-0 flex flex-col max-h-[34vh] min-h-0 border-t border-border bg-bg-surface">
  <button type="button" className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 text-sm text-left" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(v=>!v)}><span>{title}</span><span aria-hidden="true">{open?'▾':'▸'}</span><span className="text-xs text-text-secondary ml-1">{open?'Collapse':'Expand'}</span></button>
  <div id={id} hidden={!open} className="min-h-0 overflow-auto">{children}</div>
 </section>;
}
module.exports={TradingWorkspaceHeader,TradingWorkspaceBody,TradingWorkspaceHistory};
