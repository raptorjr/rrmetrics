// Width is a device-specific layout preference, not a profile setting.
const MIN_WIDTH=64, COLLAPSE_THRESHOLD=140, DEFAULT_WIDTH=240, MAX_WIDTH=400;
function normalizeWidth(value,fallback=DEFAULT_WIDTH){
 if(value==null||value==='')return fallback;
 const n=Number(value);
 return Number.isFinite(n)&&n>=MIN_WIDTH&&n<=MAX_WIDTH?Math.round(n):fallback;
}
function snapWidth(value){const width=normalizeWidth(value);return width<COLLAPSE_THRESHOLD?MIN_WIDTH:width;}
function readSidebarLayout(storage){
 try{
  const stored=storage.getItem('sidebar-width');
  const width=snapWidth(normalizeWidth(stored,storage.getItem('sidebar-collapsed')==='true'?MIN_WIDTH:DEFAULT_WIDTH));
  const saved=normalizeWidth(storage.getItem('sidebar-expanded-width'));
  return {width,expandedWidth:width>=COLLAPSE_THRESHOLD?width:saved>=COLLAPSE_THRESHOLD?saved:DEFAULT_WIDTH};
 }catch{return {width:DEFAULT_WIDTH,expandedWidth:DEFAULT_WIDTH};}
}
function saveSidebarLayout(storage,width,expandedWidth){
 try{storage.setItem('sidebar-width',String(snapWidth(width)));storage.setItem('sidebar-expanded-width',String(expandedWidth));}catch{}
}
function toggleSidebarLayout(layout){
 const width=snapWidth(layout.width);
 return width===MIN_WIDTH?{width:layout.expandedWidth,expandedWidth:layout.expandedWidth}:{width:MIN_WIDTH,expandedWidth:width};
}
module.exports={MIN_WIDTH,COLLAPSE_THRESHOLD,DEFAULT_WIDTH,MAX_WIDTH,normalizeWidth,snapWidth,readSidebarLayout,saveSidebarLayout,toggleSidebarLayout};
