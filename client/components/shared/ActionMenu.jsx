// The "…" actions menu used on Virtual Trading rows (sessions, virtual
// accounts, prop journeys and their Combines/XFAs), so every row has the same
// design. items: [{label, icon, tone, onSelect, hidden}].
const React=require('react');
const {useEffect,useLayoutEffect,useRef,useState}=React;
const {createPortal}=require('react-dom');

const ICONS={
 statistics:<path d="M3 3v18h18M7 16l4-5 4 3 5-8"/>,
 history:<path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h8"/>,
 rename:<path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15z"/>,
 delete:<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>,
 money:<path d="M12 3v18M17 7.5c0-1.9-2.2-3-5-3s-5 1.1-5 3 2.2 2.8 5 3.5 5 1.6 5 3.5-2.2 3-5 3-5-1.1-5-3"/>,
 summary:<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>,
 close:<path d="M6 6l12 12M18 6 6 18"/>,
};

function ActionMenu({label,items,disabled=false,title='Actions'}){
 const trigger=useRef(null),menu=useRef(null);
 const [open,setOpen]=useState(false),[style,setStyle]=useState({visibility:'hidden'});
 const shown=items.filter(i=>i&&!i.hidden);
 useLayoutEffect(()=>{
  if(!open)return;
  const rect=trigger.current.getBoundingClientRect(),width=176,height=menu.current.offsetHeight;
  setStyle({left:Math.max(8,Math.min(rect.right-width,window.innerWidth-width-8)),
   top:rect.bottom+height+12<=window.innerHeight?rect.bottom+4:Math.max(8,rect.top-height-4),width});
  menu.current.querySelector('button')?.focus();
 },[open]);
 useEffect(()=>{
  if(!open)return;
  const close=e=>{if(!trigger.current?.contains(e.target)&&!menu.current?.contains(e.target))setOpen(false);};
  const key=e=>{if(e.key==='Escape'){setOpen(false);trigger.current?.focus();}};
  const move=e=>{if(!(e.target instanceof Node)||!menu.current?.contains(e.target))setOpen(false);};
  document.addEventListener('pointerdown',close);document.addEventListener('keydown',key);
  window.addEventListener('scroll',move,true);window.addEventListener('resize',move);
  return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',key);window.removeEventListener('scroll',move,true);window.removeEventListener('resize',move);};
 },[open]);
 useEffect(()=>{if(disabled)setOpen(false);},[disabled]);
 if(!shown.length)return null;
 return <>
  <button ref={trigger} type="button" title={title} aria-label={label} aria-expanded={open}
   disabled={disabled} onClick={()=>{if(!open)setStyle({visibility:'hidden'});setOpen(v=>!v);}}
   className="inline-flex w-9 h-9 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-input hover:text-text-primary focus-visible:outline focus-visible:outline-2 disabled:opacity-40">
   <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>
  </button>
  {open&&createPortal(<div ref={menu} style={style} className="fixed z-[1100] rounded-lg border border-border bg-bg-surface shadow-xl p-1 text-sm" role="group" aria-label={title}>
   {shown.map(item=><button key={item.label} type="button" disabled={item.disabled} onClick={()=>{setOpen(false);item.onSelect();}}
    className={'w-full flex items-center gap-2 rounded px-3 py-2 text-left hover:bg-bg-input disabled:opacity-40 '+(item.tone==='danger'?'text-negative':item.tone==='accent'?'text-accent':'text-text-primary')}>
    {item.icon&&<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">{ICONS[item.icon]}</svg>}{item.label}
   </button>)}
  </div>,document.body)}
 </>;
}
module.exports=ActionMenu;
