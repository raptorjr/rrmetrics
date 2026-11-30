const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readSidebarLayout,saveSidebarLayout,toggleSidebarLayout,snapWidth}=require('./sidebarLayout');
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
