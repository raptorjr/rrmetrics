const React=require('react');
const SHOW_MS=9000;
// A trading message on the chart itself. On a phone the ticket, and its own
// message, is below the screen while the finger is on the chart.
function ChartNotice({notice,onClose}){
 React.useEffect(()=>{if(!notice)return;const t=setTimeout(onClose,SHOW_MS);return()=>clearTimeout(t);},[notice,onClose]);
 if(!notice)return null;
 return <button type="button" onClick={onClose} aria-label={notice.text+' Dismiss'} className="absolute left-2 right-2 bottom-9 z-30 mx-auto max-w-md rounded-md border border-warning bg-bg-page px-3 py-2 text-left text-xs text-text-primary shadow-lg">{notice.text}</button>;
}
module.exports=ChartNotice;
