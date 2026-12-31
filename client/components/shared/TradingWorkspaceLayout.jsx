const React=require('react');
// Shared Virtual/Live workspace geometry. Hosts own lifecycle and data.
function TradingWorkspaceHeader({left,account,right,mobile=false,accountSelector,liveDesktop=false}){
 if(mobile&&accountSelector)return <header className="rr-live-mobile-header shrink-0 border-b border-border bg-bg-surface"><div data-live-header-connections>{left}</div><div data-live-header-selector>{accountSelector}</div><div data-live-header-settings>{right}</div><div data-live-header-summary>{account}</div></header>;
 return <header className={(mobile?"rr-mobile-header ":liveDesktop?"rr-live-desktop-header ":"")+"shrink-0 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-border bg-bg-surface px-3 py-2"}><div className="flex min-w-0 items-center gap-3"><div className="shrink-0">{left}</div><div className="min-w-0 max-w-[40vw] overflow-x-auto empty:hidden" data-rr-market-strip-slot/></div>{account}<div className="flex min-w-0 justify-end items-center gap-2">{right}</div></header>;
}
function TradingWorkspaceBody({chart,sidebar,mobile=false}){
 return <div className={mobile?"rr-mobile-body":"flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_300px] gap-1 overflow-auto"}><div data-rr-mobile-section="trade" className={(mobile?"rr-mobile-chart ":"min-h-[320px] lg:min-h-0 ")+"relative flex flex-col min-w-0 overflow-hidden bg-bg-surface"}>{chart}</div><aside className={mobile?"rr-mobile-ticket":"rr-desktop-ticket min-h-0 overflow-y-auto flex flex-col gap-2 p-1 bg-bg-page"}>{sidebar}</aside></div>;
}
function TradingWorkspaceHistory({title,children,mobile=false}){
 const [open,setOpen]=React.useState(false);
 const id=React.useId();
 if(mobile)return <section data-rr-mobile-section="history" className="rr-mobile-history border-t border-border bg-bg-surface"><h3 className="font-semibold px-3 pt-3">{title}</h3>{children}</section>;
 return <section className="shrink-0 flex flex-col max-h-[34vh] min-h-0 border-t border-border bg-bg-surface">
  <button type="button" className="shrink-0 flex items-center gap-2 px-3 py-2 text-sm text-left w-full" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(v=>!v)}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={"w-4 h-4 shrink-0 text-text-secondary"+(open?" rotate-90":"")}><path d="m9 18 6-6-6-6"/></svg><span>{title}</span></button>
  <div id={id} hidden={!open} className="min-h-0 overflow-auto">{children}</div>
 </section>;
}
const {mobileCameraSide}=require('../../utils/mobileTrading');
function useMobileCameraSide(mobile){
 const read=()=>mobile?mobileCameraSide({userAgent:navigator.userAgent,legacyAngle:window.orientation,screenAngle:window.screen?.orientation?.angle,screenType:window.screen?.orientation?.type}):null;
 const [side,setSide]=React.useState(read);
 React.useLayoutEffect(()=>{
  if(!mobile){setSide(null);return;}
  const update=()=>setSide(read());
  update();
  window.addEventListener('orientationchange',update);
  window.addEventListener('resize',update);
  const orientation=window.screen?.orientation;
  orientation?.addEventListener?.('change',update);
  return()=>{window.removeEventListener('orientationchange',update);window.removeEventListener('resize',update);orientation?.removeEventListener?.('change',update);};
 },[mobile]);
 return side;
}
const {keepPhoneViewHome}=require('../../utils/phoneViewHome'),tradingTrace=require('../../utils/tradingDiagnostics');
// Keeps taps where things are drawn while phone Live or Demo is shown.
function usePhoneViewHome(active){
 React.useEffect(()=>active?keepPhoneViewHome(window,fields=>tradingTrace.record('view-shift',fields)):undefined,[active]);
}
module.exports={TradingWorkspaceHeader,TradingWorkspaceBody,TradingWorkspaceHistory,useMobileCameraSide,usePhoneViewHome};
