const React=require('react');
const {useState,useRef,useEffect,useLayoutEffect,useId}=React;
const Icons=require('./Icons');

// A small sticky in-flow anchor reserves only its collapsed height. The
// expandable panel is out of flow; it never resizes the data underneath it.
function FilterBar({summary,sections,onReset}){
 const [open,setOpen]=useState(false),[maxHeight,setMaxHeight]=useState(480),[section,setSection]=useState(null);
 const root=useRef(null),trigger=useRef(null),panel=useRef(null),id=useId();
 const close=(focus=false)=>{setOpen(false);setSection(null);if(focus)trigger.current?.focus();};
 useEffect(()=>{
  if(!open)return;
  const outside=e=>{if(root.current&&!root.current.contains(e.target))close();};
  const escape=e=>{if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();close(true);}};
  document.addEventListener('pointerdown',outside);
  document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
 },[open]);
 useLayoutEffect(()=>{
  if(!open)return;
  const measure=()=>{if(trigger.current)setMaxHeight(Math.max(100,window.innerHeight-trigger.current.getBoundingClientRect().bottom-20));};
  measure();window.addEventListener('resize',measure);window.addEventListener('scroll',measure,true);
  return()=>{window.removeEventListener('resize',measure);window.removeEventListener('scroll',measure,true);};
 },[open]);
 const active=summary.filter(x=>x.active).length;
 const full=summary.map(x=>x.label).join(' · ');
 return <div ref={root} className="sticky top-2 z-[96] flex justify-center min-w-0 !mb-0 pointer-events-none">
  <button ref={trigger} type="button" aria-expanded={open} aria-controls={open?id:undefined} aria-label={'Filters: '+full} title={full}
   onClick={()=>{if(open)close();else setOpen(true);}} className={'pointer-events-auto flex items-center gap-2 rounded-full border shadow-sm bg-bg-surface max-w-full min-h-[30px] px-3 py-1 text-xs font-medium transition-colors '+(open?'border-accent':'border-border hover:border-accent')}>
   {active>0&&<span className="shrink-0 rounded-full bg-accent/15 px-1.5 text-accent" aria-label={active+' active filters'}>{active}</span>}
   <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={'w-4 h-4 shrink-0 '+(active?'text-accent':'text-text-secondary')}><path strokeLinecap="round" d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="var(--bg-surface)"/><circle cx="15" cy="12" r="2" fill="var(--bg-surface)"/><circle cx="10" cy="18" r="2" fill="var(--bg-surface)"/></svg>
   <span className="min-w-0 truncate flex items-center gap-1.5">
    {summary.slice(0,3).map((part,i)=><span key={i} className={'min-w-0 truncate '+(part.active?'text-accent':'text-text-secondary')}>{i>0&&<span className="text-text-muted mr-1.5">·</span>}{part.label}</span>)}
   </span>
   {summary.length>3&&<span className="shrink-0 text-accent">+{summary.length-3}</span>}

   {open?<Icons.ChevronUp className="w-3.5 h-3.5 shrink-0 text-text-secondary"/>:<Icons.ChevronDown className="w-3.5 h-3.5 shrink-0 text-text-secondary"/>}
  </button>
  {open&&<section ref={panel} id={id} aria-label="Filter options" style={{maxHeight}} className="pointer-events-auto absolute top-full mt-2 w-full max-w-[860px] bg-bg-surface rounded-xl border border-border shadow-2xl flex flex-col overflow-hidden">
   <div className="flex items-center justify-between px-4 py-2.5 border-b border-border shrink-0">
    <h2 className="text-sm font-semibold text-text-primary">Filters</h2>
    <button type="button" onClick={()=>{onReset();setSection(null);}} className="text-xs text-text-secondary hover:text-text-primary">Reset filters</button>
   </div>
   <div className="min-h-0 overflow-y-auto p-3 space-y-3">
    <div className="flex flex-wrap items-center gap-2">
     {sections.map(item=><button key={item.id} type="button" aria-expanded={section===item.id} aria-controls={section===item.id?id+'-section':undefined}
      className={'flex min-w-0 max-w-full items-center gap-2 px-3 min-h-[34px] rounded-lg border text-sm font-medium '+(section===item.id?'border-accent bg-accent/15 text-accent':item.active?'border-accent/60 bg-bg-input text-accent':'border-border bg-bg-input text-text-secondary hover:text-text-primary')}
      onClick={()=>setSection(old=>old===item.id?null:item.id)}><span className="truncate">{item.label}</span>{section===item.id?<Icons.ChevronUp className="w-3.5 h-3.5 shrink-0"/>:<Icons.ChevronDown className="w-3.5 h-3.5 shrink-0"/>}</button>)}
    </div>
    {sections.filter(item=>item.id===section).map(item=><div key={item.id} id={id+'-section'} className="border-t border-border pt-3 min-w-0">{typeof item.content==='function'?item.content(()=>setSection(null)):item.content}</div>)}
   </div>
   <div className="flex justify-end border-t border-border px-4 py-2 shrink-0">
    <button type="button" onClick={()=>close(true)} className="rounded-lg bg-accent text-accent-text px-4 py-1.5 text-xs font-semibold">Done</button>
   </div>
  </section>}
 </div>;
}
module.exports=FilterBar;
