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

test('explicit preset/custom quantity action validates displayed original quantity, price and account eligibility',()=>{
 const {quantityAmendment}=require('./practiceChartMenu');
 const state={ready:true,accountId:7,resizeEligible:true,position:null,orders:[order],maxQuantity:150};
 const payload={orderId:'provider:7:order:91',quantity:2,price:99};
 assert.deepEqual(quantityAmendment(state,payload,5),{kind:'modify',orderId:91,quantity:5,expectedSize:2,expectedPrice:99});
 for(const q of [0,2,1.5,151,NaN])assert.equal(quantityAmendment(state,payload,q),null);
 assert.equal(quantityAmendment({...state,ready:false},payload,5),null);
 assert.equal(quantityAmendment({...state,orders:[{...order,rawPrice:98}]},payload,5),null);
});
test('existing protective exits get named move/edit/cancel controls, with a market-side and unchanged-book check; no new protection is fabricated',()=>{
 const position={providerId:12,id:'7:12',direction:'long',quantity:2,entryPrice:100};
 const stop={...order,id:'7:81',providerId:81,providerType:4,direction:'short',rawPrice:96,exitRole:'SL'};
 const target={...order,id:'7:82',providerId:82,providerType:1,direction:'short',rawPrice:105,exitRole:'TP'};
 const f=fixture({position,orders:[stop,target],canClose:false});
 const below=f.menu(98);
 assert.ok(below.some(x=>x.label==='Edit stop-loss @ 96.00'));
 assert.ok(below.some(x=>x.label==='Cancel take-profit @ 105.00'));
 assert.ok(!below.some(x=>x.label.startsWith('Move take-profit')));
 below.find(x=>x.label==='Move stop-loss to 98.00').onSelect();assert.deepEqual(f.calls.at(-1),['modify',stop.id,98,96]);
 const above=f.menu(104);above.find(x=>x.label==='Move take-profit to 104.00').onSelect();assert.deepEqual(f.calls.at(-1),['modify',target.id,104,105]);
 f.set({price:105});above.find(x=>x.label==='Move take-profit to 104.00').onSelect();assert.equal(f.calls.at(-1)[0],'reject');
 f.set({price:100,orders:[stop]});assert.ok(!f.menu().some(x=>/add take-profit|create bracket/i.test(x.label)));
});

test('the menu offers no new trailing entry, but an existing trailing order can still be edited and cancelled',()=>{
 const f=fixture({openTrail:(...args)=>f.calls.push(['trail',...args])});
 assert.ok(!f.menu(101).some(x=>/trailing stop…/.test(x.label)));assert.ok(!f.menu(99).some(x=>/trailing stop…/.test(x.label)));
 const row={...order,providerType:5,rawPrice:null,trailDistance:.75};
 f.set({orders:[row],canEditTrail:()=>true});
 const items=f.menu();assert.ok(items.some(x=>x.label.startsWith('Edit Buy 2 trailing stop')));assert.ok(items.some(x=>x.label.startsWith('Cancel Buy 2 trailing stop')));assert.ok(!items.some(x=>x.label.startsWith('Change contracts')||x.label.startsWith('Move ')));
});

test('the menu offers no Auto OCO bracket entry, and does not amend an entry with attached children',()=>{
 const f=fixture({openBracket:p=>f.calls.push(['bracket',p])});
 assert.ok(!f.menu(99).some(x=>x.label==='Bracket order…'));
 f.set({orders:[order,{...order,providerId:92,id:'7:92',providerType:4,providerStatus:8,parentOrderId:91}]});
 assert.ok(!f.menu().some(x=>x.label.startsWith('Edit Buy 2 limit')));assert.ok(f.menu().some(x=>x.label.startsWith('Cancel Buy 2 limit')));
});

test('normal chart market menu respects native one-unit protection and stale preference changes',()=>{const config={enabled:true,stopTicks:20,targetTicks:40},f=fixture({nativeEntry:config,nativeEntryConfirmed:true});const menu=f.menu();assert.deepEqual(menu.map(x=>x.label),['Market Buy','Market Sell']);assert.deepEqual(menu[0].submenu.map(x=>x.label),['Market Buy 1']);f.set({nativeEntry:{...config,stopTicks:30}});menu[0].submenu[0].onSelect();assert.equal(f.calls.at(-1)[0],'reject');assert.equal(practiceChartDraftAllowed({entryReady:true,nativeEntry:config,nativeEntryConfirmed:false},{direction:'long',type:'market',quantity:1}),false);});


test('normal MGC native market reduction is offered without a separate mode and stale protection rejects menu gesture',()=>{
 const position={providerId:12,id:'7:12',direction:'long',quantity:2,entryPrice:100};
 const pair=(id,parent,stop,target)=>[{...order,providerId:id,providerType:4,parentOrderId:parent,direction:'short',quantity:1,rawPrice:stop,linkedOrderId:null},{...order,providerId:id+1,providerType:1,parentOrderId:parent,direction:'short',quantity:1,rawPrice:target,linkedOrderId:id}];
 const orders=[...pair(21,20,98,104),...pair(31,30,95,105)];
 const f=fixture({contractId:'CON.F.US.MGC.G27',position,orders,nativeEntry:{enabled:true,stopTicks:20,targetTicks:40},nativeEntryConfirmed:true});
 const sell=f.menu().find(x=>x.label==='Market Sell');assert.ok(sell);assert.deepEqual(sell.submenu.map(x=>x.label),['Market Sell 1','Market Sell 2']);
 sell.submenu[0].onSelect();assert.equal(f.calls[0][0],'submit');assert.equal(f.calls[0][1].quantity,1);
 sell.submenu[1].onSelect();assert.equal(f.calls[1][0],'submit');assert.equal(f.calls[1][1].quantity,2);
 f.set({orders:orders.map(o=>o.providerId===31?{...o,rawPrice:94}:o)});sell.submenu[0].onSelect();assert.equal(f.calls.at(-1)[0],'reject');
});

test('grouped native chart menu exposes only supported market and whole close actions, never child cancel/edit',()=>{
 const position={providerId:12,id:'7:12',direction:'long',quantity:2,entryPrice:100};
 const pair=(id,parent,stop,target)=>[{...order,providerId:id,providerType:4,parentOrderId:parent,direction:'short',quantity:1,rawPrice:stop,linkedOrderId:null},{...order,providerId:id+1,providerType:1,parentOrderId:parent,direction:'short',quantity:1,rawPrice:target,linkedOrderId:id}];
 const orders=[...pair(21,20,98,104),...pair(31,30,95,105)],calls=[];
 let state={accountId:7,contractId:'CON.F.US.MGC.G27',ready:true,entryReady:true,position,orders,price:100,spec,maxQuantity:3,presets:[1,2,3],quantity:1,canClose:true,canBreakeven:true,nativeEntry:{enabled:true,stopTicks:20,targetTicks:40},nativeEntryConfirmed:true,close:id=>calls.push(['close',id]),submit:draft=>calls.push(['submit',draft]),reject:reason=>calls.push(['reject',reason])};
 const menu=()=>practiceChartMenu({price:99},()=>state,{nativeAggregate:true});
 const items=menu();assert.deepEqual(items.map(i=>i.label),['Close position','Market Buy','Market Sell']);
 items[0].onSelect();assert.deepEqual(calls[0],['close',position.id]);
 items[2].submenu.find(i=>i.label==='Market Sell 2').onSelect();assert.equal(calls[1][1].quantity,2);
 state={...state,orders:orders.slice(1)};items[0].onSelect();assert.equal(calls.at(-1)[0],'reject');
 assert.ok(!menu().some(i=>i.label==='Close position'));
});
test('Trail is offered for an open position and turns off from the same menu',()=>{
 const position={id:'p',providerId:5,direction:'long',quantity:2,entryPrice:100};
 const f=fixture({position,canTrail:true,trailing:false,toggleTrail:()=>f.calls.push(['trail'])});
 f.menu(99).find(x=>x.label==='Trail the stop-loss').onSelect();assert.deepEqual(f.calls,[['trail']]);
 f.set({trailing:true,canTrail:false});assert.ok(f.menu(99).some(x=>x.label==='Stop trailing the stop-loss'));
 f.set({trailing:false,canTrail:false});assert.ok(!f.menu(99).some(x=>/Trail/.test(x.label)));
 f.set({position:null,canTrail:true});assert.ok(!f.menu(99).some(x=>/Trail/.test(x.label)));
});

test('a Virtual rule that blocks one side takes only that side off the menu',()=>{
 const f=fixture({bracketMode:true,draftBlocked:d=>d.direction==='long'}),labels=f.menu(99).map(x=>x.label);
 assert.ok(!labels.some(l=>/Buy/.test(l)),labels.join());assert.ok(labels.some(l=>/Sell/.test(l)),labels.join());
});
