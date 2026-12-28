const test=require('node:test');
const assert=require('node:assert/strict');
const {applyHealthItem}=require('./liveHealthItem');

// A minimal DOM: enough for the status bar item.
function fakeElement(tag){
 const el={tag,children:[],dataset:{},attributes:{},className:'',title:'',textContent:'',isConnected:true,
  classList:{add:c=>{el.className=(el.className+' '+c).trim();}},
  setAttribute:(k,v)=>{el.attributes[k]=v;},
  replaceChildren:(...c)=>{el.children=c;}};
 return el;
}
global.document={createElement:fakeElement};
function fakeWidget(){
 const w={added:0,click:null,addStatusBarItem:spec=>{
  w.added++;const element=fakeElement('button');w.click=spec.onClick;w.spec=spec;
  return {element,remove:()=>{element.isConnected=false;w.removed=(w.removed??0)+1;}};
 }};
 return w;
}
const words=el=>el.children.filter(c=>c.tag==='span'&&c.className!=='rr-live-health-dot').map(c=>c.textContent);
const problem={visible:true,level:'error',text:'Trading offline',detail:'Trading: Account stream offline'};

test('nothing is added while healthy, and the item goes once healthy again',()=>{
 const store=new WeakMap(),w=fakeWidget();
 applyHealthItem(w,{visible:false},{store});assert.equal(w.added,0);
 applyHealthItem(w,problem,{store});assert.equal(w.added,1);
 const el=store.get(w).handle.element;
 assert.equal(el.dataset.rrHealth,'error');assert.equal(el.title,'Trading: Account stream offline');
 assert.deepEqual(words(el),['Trading offline']);
 applyHealthItem(w,{...problem,level:'warning'},{store});assert.equal(w.added,1,'updated in place');assert.equal(el.dataset.rrHealth,'warning');
 applyHealthItem(w,{visible:false},{store});assert.equal(w.removed,1);assert.equal(store.has(w),false);
});

test('the phone shows the dot alone and a tap opens the details',()=>{
 const store=new WeakMap(),w=fakeWidget();
 applyHealthItem(w,problem,{mobile:true,store});
 const el=store.get(w).handle.element;
 assert.deepEqual(words(el),[]);assert.equal(el.children.length,1);
 w.click();assert.deepEqual(words(el),['Trading: Account stream offline']);
 w.click();assert.deepEqual(words(el),[]);
});

test('a widget without host items is left alone',()=>{
 const store=new WeakMap(),w={addStatusBarItem:()=>null};
 applyHealthItem(w,problem,{store});assert.equal(store.has(w),false);
});
