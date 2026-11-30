const React = require('react');
const ReactDOM = require('react-dom');
const { useState, useRef, useEffect, useId } = React;
const InfoTooltip = ({ text, label='More information' }) => {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 8 });
  const button=useRef(null), popup=useRef(null);
  const id=useId();
  useEffect(()=>{
    if(!open)return;
    const dismiss=event=>{if(!button.current?.contains(event.target)&&!popup.current?.contains(event.target))setOpen(false);};
    const key=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setOpen(false);button.current?.focus();}};
    const resize=()=>setOpen(false);
    document.addEventListener('pointerdown',dismiss);
    document.addEventListener('keydown',key,true);
    window.addEventListener('resize',resize);
    window.addEventListener('scroll',resize,true);
    return ()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',key,true);window.removeEventListener('resize',resize);window.removeEventListener('scroll',resize,true);};
  },[open]);
  if(!text)return null;
  const toggle=event=>{
    event.stopPropagation();
    if(open){setOpen(false);return;}
    const rect=event.currentTarget.getBoundingClientRect();
    const width=Math.min(288,window.innerWidth-16);
    const left=Math.max(8,Math.min(rect.left,window.innerWidth-width-8));
    const below=rect.bottom+8;
    const top=below+180<=window.innerHeight?below:Math.max(8,rect.top-188);
    setPosition({top,left});setOpen(true);
  };
  return <span className="inline-flex items-center">
    <button ref={button} type="button" className="dashboard-tile-icon-button shrink-0" aria-label={label}
      aria-expanded={open} aria-controls={open?id:undefined} onClick={toggle}>?</button>
    {open&&typeof document!=='undefined'&&ReactDOM.createPortal(
      <div ref={popup} id={id} role="note" style={{position:'fixed',top:position.top,left:position.left,width:'min(18rem, calc(100vw - 16px))',zIndex:10000,maxHeight:'min(16rem, 45vh)',overflowY:'auto'}}
        className="bg-bg-input border border-border rounded-lg p-3 shadow-xl text-xs text-text-secondary leading-relaxed whitespace-pre-line normal-case font-normal tracking-normal" onClick={event=>event.stopPropagation()}>{text}</div>,
      button.current?.closest('dialog')||document.fullscreenElement||document.body)}
  </span>;
};
module.exports=InfoTooltip;
