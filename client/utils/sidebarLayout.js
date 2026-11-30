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
// The preview is positioned against the actual collapsed link, not the
// sidebar's scroll container. Preserve icon alignment and clamp to viewport.
function sidebarPreviewRect(rect,expandedWidth,viewportWidth,viewportHeight,active=false){
 if(rect.right<=0||rect.bottom<=0||rect.top>=viewportHeight||rect.left<0||rect.left>=viewportWidth-8)return null;
 const width=Math.min(Math.max(184,normalizeWidth(expandedWidth)-24),viewportWidth-rect.left-8);
 if(width<=rect.width)return null;
 return {left:rect.left,top:rect.top,height:rect.height,width,paddingLeft:Math.max(0,(rect.width-20-(active?2:0))/2)};
}
module.exports={sidebarPreviewRect,MIN_WIDTH,COLLAPSE_THRESHOLD,DEFAULT_WIDTH,MAX_WIDTH,normalizeWidth,snapWidth,readSidebarLayout,saveSidebarLayout,toggleSidebarLayout};
