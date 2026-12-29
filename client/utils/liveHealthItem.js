// Draws liveHealth's result as a TradeCanvas status bar item. The item exists
// only while a problem is visible, so a healthy chart's status bar keeps no
// empty slot. Desktop shows the dot and a short word; the phone shows the dot
// alone and a tap opens the words. Hover gives the details on both.
function renderHealth(element,health,mobile,expanded){
 const dot=document.createElement('span');
 dot.className='rr-live-health-dot';
 dot.setAttribute('aria-hidden','true');
 const parts=[dot];
 if(!mobile||expanded){
  const text=document.createElement('span');
  text.textContent=mobile?health.detail:health.text;
  parts.push(text);
 }
 element.replaceChildren(...parts);
 element.dataset.rrHealth=health.level;
 element.title=health.detail;
 element.setAttribute('aria-label',health.text+': '+health.detail);
}
// `store` keeps, per widget, the item and whether the phone opened it.
function applyHealthItem(widget,health,{mobile=false,store}){
 let entry=store.get(widget);
 if(!health?.visible){
  entry?.handle?.remove();
  if(entry)store.delete(widget);
  return;
 }
 if(!entry?.handle?.element?.isConnected){
  entry={expanded:false,health,mobile};
  const handle=widget.addStatusBarItem?.({id:'rr-live-health',text:'',label:'Connection status',side:'right',onClick:()=>{
   if(!entry.mobile)return;
   entry.expanded=!entry.expanded;
   renderHealth(handle.element,entry.health,entry.mobile,entry.expanded);
  }});
  if(!handle)return;
  handle.element.classList.add('rr-live-health');
  entry.handle=handle;
  store.set(widget,entry);
 }
 entry.health=health;entry.mobile=mobile;
 renderHealth(entry.handle.element,health,mobile,entry.expanded);
}
module.exports={applyHealthItem};
