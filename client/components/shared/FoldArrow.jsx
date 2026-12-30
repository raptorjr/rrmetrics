const React=require('react');
// The arrow in front of something that unfolds. Inside <details> it turns by
// itself (globals.css); elsewhere pass open.
function FoldArrow({open=false,className=''}){
 return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={'rr-fold-arrow w-3.5 h-3.5 shrink-0 text-text-secondary '+(open?'rotate-90 ':'')+className}><path d="m9 18 6-6-6-6"/></svg>;
}
module.exports=FoldArrow;
