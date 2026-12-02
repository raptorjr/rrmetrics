const React=require('react');
const {useState,useRef,useEffect,useMemo,useLayoutEffect}=React;
const Icons=require('./Icons');
const {UNKNOWN,instrumentOptions,toggleInstrument}=require('../../utils/instrumentFilter');
const names={MNQ:'Micro Nasdaq 100',NQ:'Nasdaq 100',MES:'Micro S&P 500',ES:'S&P 500',MGC:'Micro Gold',GC:'Gold',MYM:'Micro Dow',YM:'Dow',M2K:'Micro Russell 2000',RTY:'Russell 2000',MCL:'Micro Crude Oil',CL:'Crude Oil',SIL:'Micro Silver',SI:'Silver'};
const label=key=>key===UNKNOWN?'Unknown instrument':key;
function InstrumentFilter({trades,value=null,onChange,inline=false}){
 const [open,setOpen]=useState(false),[search,setSearch]=useState('');
 const root=useRef(null),trigger=useRef(null),searchInput=useRef(null),panel=useRef(null);
 const [left,setLeft]=useState(0);
 const options=useMemo(()=>instrumentOptions(trades,value),[trades,value]);
 useEffect(()=>{
  if(!open)return;
  searchInput.current?.focus();
  const outside=e=>{if(!root.current?.contains(e.target))setOpen(false);};
  const escape=e=>{if(e.key==='Escape'){setOpen(false);trigger.current?.focus();}};
  document.addEventListener('mousedown',outside);document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('mousedown',outside);document.removeEventListener('keydown',escape);};
 },[open]);
 const all=value===null;
 const summary=all?'All instruments':value.length===0?'No instruments':value.length<=2?value.map(label).join(', '):value.length+' instruments';
 useLayoutEffect(()=>{
  if(!open||!root.current||!panel.current)return;
  const position=()=>{
   if(!root.current||!panel.current)return;
   const anchor=root.current.getBoundingClientRect(),width=panel.current.offsetWidth;
   const maxLeft=Math.max(12,document.documentElement.clientWidth-width-12);
   setLeft(Math.min(Math.max(12,anchor.left),maxLeft)-anchor.left);
  };
  position();
  window.addEventListener('resize',position);
  const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(position);
  observer?.observe(root.current);
  return()=>{window.removeEventListener('resize',position);observer?.disconnect();};
 },[open,summary]);
 if(!onChange)return null;
 const query=search.trim().toLowerCase();
 const matches=options.filter(o=>(label(o.key)+' '+(Object.hasOwn(names,o.key)?names[o.key]:'')).toLowerCase().includes(query));
 return <div ref={root} className={inline?"min-w-0 w-full":"relative min-w-0 shrink-0 max-w-full"}>
  {!inline&&<button ref={trigger} type="button" aria-expanded={open} aria-label={'Instrument filter: '+summary} onClick={()=>{setOpen(v=>!v);setSearch('');}} className={'flex items-center gap-2 max-w-full px-3 h-[34px] rounded-lg border text-sm font-medium '+(all?'bg-bg-input border-border text-text-secondary hover:text-text-primary':'bg-accent/15 border-accent text-accent')}>
   <span className="truncate max-w-[190px]">{summary}</span><Icons.ChevronDown className="w-3.5 h-3.5 shrink-0"/>
  </button>}
  {(open||inline)&&<div ref={panel} style={inline?undefined:{left}} className={inline?"space-y-2":"absolute z-50 top-full mt-1 w-[min(290px,calc(100vw-48px))] bg-bg-surface rounded-xl border border-border shadow-lg p-3 space-y-3"}>
   <input ref={searchInput} type="search" aria-label="Search instruments" placeholder="Search instruments…" value={search} onChange={e=>setSearch(e.target.value)} className="w-full bg-bg-input rounded-md border border-border px-3 py-2 text-sm text-text-primary"/>
   <label className="flex items-center gap-2 text-sm font-medium text-text-primary"><input type="checkbox" className="accent-accent" checked={all} onChange={e=>onChange(e.target.checked?null:[])}/>All instruments</label>
   <div className={"border-t border-border pt-2 overflow-auto space-y-1 "+(inline?"max-h-40":"max-h-64")}>
    {matches.map(o=><label key={o.key} className="flex items-center gap-2 py-1.5 px-1 rounded hover:bg-bg-input text-sm text-text-primary">
     <input type="checkbox" className="accent-accent shrink-0" checked={all||value.includes(o.key)} onChange={()=>onChange(toggleInstrument(value,options,o.key))}/>
     <span className="flex-1 min-w-0"><span className="block font-medium break-all">{label(o.key)}</span>{Object.hasOwn(names,o.key)&&<span className="block text-xs text-text-secondary">{names[o.key]}</span>}</span>
     <span className="shrink-0 text-xs text-text-secondary">{o.count||'No trades'}</span>
    </label>)}
    {!matches.length&&<p className="text-sm text-text-secondary px-1">No matching instruments</p>}
   </div>
   {!inline&&<div className="flex items-center justify-between gap-2 border-t border-border pt-2">
    <button type="button" onClick={()=>onChange(null)} className="text-sm text-text-secondary hover:text-text-primary">Reset filter</button>
    <button type="button" onClick={()=>{setOpen(false);trigger.current?.focus();}} className="rounded-md bg-accent text-accent-text px-3 py-1.5 text-sm font-medium">Done</button>
   </div>}
  </div>}
 </div>;
}
module.exports=InstrumentFilter;
