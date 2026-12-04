const React=require('react');
// Shared Virtual/Live workspace geometry. Hosts own lifecycle and data.
function TradingWorkspaceHeader({left,account,right}){
 return <header className="shrink-0 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-border bg-bg-surface px-3 py-2"><div className="min-w-0">{left}</div>{account}<div className="flex min-w-0 justify-end items-center gap-2">{right}</div></header>;
}
function TradingWorkspaceBody({chart,sidebar}){
 return <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_300px] gap-1 overflow-auto"><div className="relative flex flex-col min-h-[320px] lg:min-h-0 min-w-0 overflow-hidden bg-bg-surface">{chart}</div><aside className="min-h-0 overflow-y-auto flex flex-col gap-2 p-1 bg-bg-page">{sidebar}</aside></div>;
}
function TradingWorkspaceHistory({title,children}){
 return <details className="shrink-0 max-h-[34vh] overflow-auto border-t border-border bg-bg-surface"><summary className="cursor-pointer px-3 py-2 text-sm">{title}</summary>{children}</details>;
}
module.exports={TradingWorkspaceHeader,TradingWorkspaceBody,TradingWorkspaceHistory};
