const React=require('react');
const SHOW_MS=9000;
// A trading message on the chart itself. On a phone the ticket, and its own
// message, is below the screen while the finger is on the chart.
function ChartNotice({notice,onClose,onShowTicket}){
 React.useEffect(()=>{if(!notice||notice.sticky)return;const t=setTimeout(onClose,SHOW_MS);return()=>clearTimeout(t);},[notice,onClose]);
 if(!notice)return null;
 // An uncertain order never fades: read it, dismiss it, or go to the ticket.
 if(notice.sticky)return <div role="alert" data-rr-chart-notice="sticky" className="absolute left-2 right-2 bottom-9 z-30 mx-auto max-w-md rounded-md border border-warning bg-bg-page px-3 py-2 text-xs text-text-primary shadow-lg"><p className="max-h-[30dvh] overflow-y-auto break-words">{notice.text}</p><div className="mt-1 flex justify-end gap-2">{onShowTicket&&<button type="button" onClick={onShowTicket} className="min-h-[40px] rounded-md border border-border bg-bg-input px-3">Show ticket</button>}<button type="button" onClick={onClose} className="min-h-[40px] rounded-md border border-border bg-bg-input px-3">Dismiss</button></div></div>;
 return <button type="button" onClick={onClose} aria-label={notice.text+' Dismiss'} className="absolute left-2 right-2 bottom-9 z-30 mx-auto max-w-md rounded-md border border-warning bg-bg-page px-3 py-2 text-left text-xs text-text-primary shadow-lg">{notice.text}</button>;
}
module.exports=ChartNotice;
