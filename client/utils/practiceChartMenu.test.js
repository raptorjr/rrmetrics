const {test}=require('node:test');
const assert=require('node:assert/strict');
const {practiceChartMenu,practiceChartDraftAllowed}=require('./practiceChartMenu');
const {replayOrderMenu}=require('./backtestingReplay');
const spec={tickSize:.25,decimals:2,pointValue:2};
const fixture=(changes={})=>{
 const calls=[];
 let state={accountId:7,contractId:'CON.F.US.MNQ.H27',ready:true,entryReady:true,position:null,orders:[],price:100,spec,maxQuantity:150,presets:[1,2,5,100,150],quantity:3,canClose:true,canBreakeven:false,resizeEligible:false,...Object.fromEntries(['submit','modify','resize','cancel','close','breakeven','reject'].map(k=>[k,(...args)=>calls.push([k,...args])])),...changes};
 return {calls,menu:(price=99)=>practiceChartMenu({price},()=>state),set:changes=>{state=state?{...state,...changes}:changes;},clear:()=>{state=null;}};
};
const order={id:'7:91',providerId:91,providerType:1,providerStatus:1,direction:'long',quantity:2,rawPrice:99,fillVolume:0,parentOrderId:null};
test('Practice chart offers existing Virtual order types at the clicked price with the Practice ceiling, not the simulator ceiling',()=>{
 const f=fixture(),menu=f.menu(99.12);
 assert.deepEqual(menu.map(x=>x.label),['Market Buy','Market Sell','Limit Buy @ 99.00','Stop Sell @ 99.00']);
 menu[2].submenu.find(x=>x.label==='Limit Buy 150').onSelect();
 assert.deepEqual(f.calls,[['submit',{direction:'long',type:'limit',quantity:150,price:99}]]);
 assert.equal(replayOrderMenu(99,100,[150],1,String,()=>{})[0].submenu.length,1);
});
test('stale book, account, delivery or crossed pending price reject without calling submission; refreshed identical book is allowed',()=>{
 for(const changes of [{accountId:8},{contractId:'other'},{orders:[order]},{price:98}]){
  const f=fixture(),menu=f.menu();f.set(changes);menu[2].submenu[0].onSelect();assert.deepEqual(f.calls,[['reject','Order context changed. Reopen the chart menu.']]);
 }
 const f=fixture(),menu=f.menu();f.set({price:101,orders:[]});menu[2].submenu[0].onSelect();assert.equal(f.calls[0][0],'submit');
 for(const change of [f=>f.set({ready:false}),f=>f.clear()]){const f=fixture(),menu=f.menu();change(f);menu[0].submenu[0].onSelect();assert.equal(f.calls.length,0);}
});
test('working entry opens existing editor, supports quick quantity and cancel, never offers a second entry',()=>{
 const f=fixture({orders:[order],resizeEligible:true}),menu=f.menu();
 assert.deepEqual(menu.map(x=>x.label),['Edit Buy 2 limit @ 99.00','Change contracts · 2','Cancel Buy 2 limit @ 99.00']);
 menu[0].onSelect();menu[1].submenu.find(x=>x.label==='5 contracts').onSelect();menu[1].submenu.at(-1).onSelect();menu[2].onSelect();
 assert.deepEqual(f.calls,[['modify',order.id],['resize',order.id,5],['modify',order.id],['cancel',order.id]]);
 f.set({resizeEligible:false});assert.ok(!f.menu().some(x=>x.label.startsWith('Change contracts')));menu[1].submenu[0].onSelect();assert.equal(f.calls.at(-1)[0],'reject');
});
test('partial and linked orders cannot be resized; suspended orders are not mutable; a market reduction cannot become a pending opposite-side order',()=>{
 for(const row of [{...order,fillVolume:1},{...order,parentOrderId:9},{...order,providerStatus:8}]){
  const f=fixture({orders:[row],resizeEligible:true});assert.ok(!f.menu().some(x=>x.label.startsWith('Change contracts')));
  if(row.fillVolume>0)assert.ok(!f.menu().some(x=>x.label.startsWith('Edit')));
  if(row.providerStatus===8)assert.deepEqual(f.menu(),[]);
 }
 const f=fixture({position:{providerId:12,id:'7:12',direction:'long',quantity:2,entryPrice:100}});
 const menu=f.menu();assert.ok(!menu.some(x=>x.label.startsWith('Stop Sell')));assert.deepEqual(menu.find(x=>x.label==='Market Sell').submenu.map(x=>x.label),['Market Sell 1','Market Sell 2']);
 const base={entryReady:true,position:null,orders:[],price:100,spec,maxQuantity:150};
 assert.equal(practiceChartDraftAllowed(base,{direction:'long',type:'limit',quantity:151,price:99}),false);
 assert.equal(practiceChartDraftAllowed({...base,entryReady:false},{direction:'long',type:'limit',quantity:1,price:99}),false);
});

test('native quantity click can only open the matching unfilled entry with unchanged quantity and price',()=>{
 const {quantityClickOrder}=require('./practiceChartMenu');
 const state={ready:true,accountId:7,resizeEligible:true,position:null,orders:[order]};
 const payload={orderId:'provider:7:order:91',quantity:2,price:99};
 assert.equal(quantityClickOrder(state,payload),order);
 for(const change of [{orderId:'provider:8:order:91'},{quantity:3},{price:100}])assert.equal(quantityClickOrder(state,{...payload,...change}),null);
 for(const change of [{ready:false},{resizeEligible:false},{orders:[{...order,fillVolume:1}]},{position:{quantity:1}}])assert.equal(quantityClickOrder({...state,...change},payload),null);
});
