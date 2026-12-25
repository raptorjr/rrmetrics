const React=require('react');
const {createPortal}=require('react-dom');
const {useLayoutEffect,useRef,useId,useContext,useState,useCallback,useEffect}=React;

const headerButton='shrink-0 inline-flex items-center justify-center w-11 h-11 rounded-lg text-text-secondary hover:text-text-primary disabled:opacity-40';
const HeaderIcon=({path})=><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>;
// A native dialog gives us modal focus trapping, Escape handling and the top
// layer (including replay fullscreen), but every visible element is app-owned.
function AppModal({title,children,onCancel,busy=false,wide=false,workspace=false,dismissOnBackdrop=false,initialFocusSelector,onBack,closeButton=false,actions}){
  const ref=useRef(null),titleId=useId(),backdropDown=useRef(false);
  const outside=e=>{const r=e.currentTarget.getBoundingClientRect();return e.target===e.currentTarget&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom);};
  useLayoutEffect(()=>{
    const dialog=ref.current,previous=document.activeElement;
    dialog.showModal();
    // React's autoFocus runs before the closed native dialog is focusable.
    // An opt-in target must receive focus after showModal, not before it.
    if(initialFocusSelector)dialog.querySelector(initialFocusSelector)?.focus({preventScroll:true});
    return ()=>{if(dialog.open)dialog.close();if(previous?.isConnected)previous.focus?.();};
  },[]);
  return createPortal(<dialog ref={ref} aria-modal="true" aria-labelledby={titleId} onCancel={e=>{e.preventDefault();if(!busy)onCancel?.();}} onPointerDown={e=>{backdropDown.current=outside(e);}} onClick={e=>{if(dismissOnBackdrop&&!busy&&backdropDown.current&&outside(e))onCancel?.();backdropDown.current=false;}}
    style={{position:'fixed',inset:0,margin:'auto',height:workspace?'calc(100dvh - 2rem)':'fit-content'}}
    className={'max-w-[calc(100%-2rem)] rounded-xl border border-border bg-bg-surface text-text-primary shadow-xl p-5 backdrop:bg-black/60 '+(workspace?'w-[1600px] max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden':'max-h-[90dvh] overflow-y-auto '+(wide?'w-[680px]':'w-[440px]'))}>
    {onBack||closeButton||actions?<div className="flex items-center gap-1 mb-3 shrink-0">
      {onBack&&<button type="button" className={headerButton+' -ml-2'} aria-label="Back" title="Back" disabled={busy} onClick={onBack}><HeaderIcon path="m15 5-7 7 7 7"/></button>}
      <h3 id={titleId} className="text-lg font-semibold min-w-0 flex-1">{title}</h3>{actions}
      {closeButton&&<button type="button" className={headerButton+' -mr-2'} aria-label="Close" title="Close" disabled={busy} onClick={()=>onCancel?.()}><HeaderIcon path="m6 6 12 12M18 6 6 18"/></button>}
    </div>:<h3 id={titleId} className="text-lg font-semibold mb-3 shrink-0">{title}</h3>}{children}
  </dialog>,document.fullscreenElement||document.body);
}
const ConfirmContext=React.createContext(null);
function ConfirmationProvider({children}){
  const [request,setRequest]=useState(null),pending=useRef(null);
  const confirm=useCallback((options)=>{
    if(pending.current)return Promise.resolve(false);
    return new Promise(resolve=>{
      pending.current=resolve;
      setRequest(typeof options==='string'?{message:options}:options);
    });
  },[]);
  const finish=answer=>{
    const resolve=pending.current;
    pending.current=null;setRequest(null);resolve?.(answer);
  };
  useEffect(()=>()=>{pending.current?.(false);pending.current=null;},[]);
  return <ConfirmContext.Provider value={confirm}>{children}{request&&<AppModal title={request.title||'Confirm action'} onCancel={()=>finish(false)}>
    <p className="text-sm text-text-secondary whitespace-pre-line">{request.message}</p>
    <div className="flex justify-end gap-2 mt-5">
      <button type="button" autoFocus className="rounded-lg border border-border bg-bg-input px-4 py-2 text-sm text-text-primary" onClick={()=>finish(false)}>Cancel</button>
      <button type="button" className={'rounded-lg px-4 py-2 text-sm font-semibold '+(request.danger?'bg-negative text-white':'bg-accent text-accent-text')} onClick={()=>finish(true)}>{request.confirmLabel||'Confirm'}</button>
    </div>
  </AppModal>}</ConfirmContext.Provider>;
}
function useConfirm(){const confirm=useContext(ConfirmContext);if(!confirm)throw Error('ConfirmationProvider is required');return confirm;}
module.exports={headerButton,AppModal,ConfirmationProvider,useConfirm};
