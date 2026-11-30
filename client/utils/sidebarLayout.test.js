const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readSidebarLayout,saveSidebarLayout,toggleSidebarLayout,snapWidth,sidebarPreviewRect}=require('./sidebarLayout');
function store(entries={}){const data=new Map(Object.entries(entries));return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};}
test('collapse restores the previous expanded width, even after reloading',()=>{
 const storage=store({'sidebar-width':'288'});
 const expanded=readSidebarLayout(storage);assert.deepEqual(expanded,{width:288,expandedWidth:288});
 const collapsed=toggleSidebarLayout(expanded);assert.deepEqual(collapsed,{width:64,expandedWidth:288});
 saveSidebarLayout(storage,collapsed.width,collapsed.expandedWidth);
 assert.deepEqual(toggleSidebarLayout(readSidebarLayout(storage)),expanded);
});
test('existing drag widths and legacy collapse preferences are normalized safely',()=>{
 assert.equal(snapWidth(139),64);assert.equal(snapWidth(140),140);
 assert.deepEqual(readSidebarLayout(store({'sidebar-width':'64'})),{width:64,expandedWidth:240});
 assert.deepEqual(readSidebarLayout(store({'sidebar-collapsed':'true'})),{width:64,expandedWidth:240});
 assert.deepEqual(readSidebarLayout(store({'sidebar-width':'NaN','sidebar-expanded-width':'9999'})),{width:240,expandedWidth:240});
 assert.deepEqual(readSidebarLayout({getItem(){throw Error('blocked');}}),{width:240,expandedWidth:240});
});
test('floating sidebar buttons align with the collapsed row and stay within the viewport',()=>{
 const rect={left:8,right:56,top:120,bottom:160,width:48,height:40};
 assert.deepEqual(sidebarPreviewRect(rect,240,1280,720),{left:8,top:120,height:40,width:216,paddingLeft:14});
 assert.equal(sidebarPreviewRect(rect,400,200,720,true).width,184);
 assert.equal(sidebarPreviewRect(rect,240,1280,720,true).paddingLeft,13);
 assert.equal(sidebarPreviewRect({...rect,left:-64,right:-16},240,1280,720),null);
 assert.equal(sidebarPreviewRect({...rect,top:800,bottom:840},240,1280,720),null);
});
