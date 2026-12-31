// Join bid and Join ask: priced by TopstepX, an ordinary limit from then on.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {asWorkingOrder,joinType}=require('./joinOrders');
const {bracketDraftKind}=require('./practiceBracketTrading');
const {practiceChartDraftAllowed}=require('./practiceChartMenu');
const {mirrorView,mirrorMarketRows}=require('./liveMirrorView');
const {createPracticeDirectIo,createPracticeCloseAll}=require('./practiceCloseAll');
const {createIndependentOrderTests}=require('./practiceIndependentOrders');
const {restoredLiveTicket}=require('./orderTicketPreferences');
const {topstep,accountId,contractId,tick,r}=require('./testing/fakeTopstep');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' is not '+b);

test('Buy joins the bid and Sell the ask, without a price from RR, and the plan sets SL and TP at the fill',async()=>{
 for(const joinAs of ['own','limit'])for(const [direction,type,s] of [['long',6,1],['short',7,-1]]){
  const t=topstep({joinAs,spread:2}),acks=[];
  const o=await t.engine.press({draft:{direction,type:'join',quantity:3},seen:null,maxQuantity:10,stopTicks:40,targetTicks:80,onSent:a=>acks.push(a)});
  assert.equal(o.status,'done',o.message);assert.equal(acks.length,1);
  assert.equal(t.sent.length,1);assert.deepEqual([t.sent[0][1].type,t.sent[0][1].limitPrice,t.sent[0][1].stopPrice,t.sent[0][1].size],[type,null,null,3]);
  const row=t.view().entries[0];assert.equal(row.type,1);near(row.limitPrice,r(3642.4-s*2*tick));
  assert.deepEqual(t.plans().map(p=>[p.type,p.side,p.orderId,p.stop.ticks,p.target.ticks]),[['limit',direction,row.id,40,80]]);
  t.fillOrder(row);assert.equal((await t.engine.settle()).status,'done');
  const v=t.view();near(v.stop.stopPrice,r(v.position.averagePrice-s*40*tick));near(v.target.limitPrice,r(v.position.averagePrice+s*80*tick));
 }
});
test('a joined order moves, crosses into a stop and cancels like any limit',async()=>{
 const t=topstep();await t.engine.placeWaiting({direction:'long',type:'limit',join:true,quantity:1,seen:null,stopTicks:40});
 assert.equal((await t.engine.moveWaiting({orderId:t.view().entries[0].id,price:3640})).status,'done');near(t.view().entries[0].limitPrice,3640);
 assert.equal((await t.engine.moveWaiting({orderId:t.view().entries[0].id,price:3645})).status,'done');assert.equal(t.view().entries[0].type,4);
 assert.equal((await t.engine.cancelWaiting({orderId:t.view().entries[0].id})).status,'done');assert.equal(t.orders().length,0);assert.equal(t.plans().length,0);
});
test('against the position Join waits as its TP at the ask or bid, and never closes at market',async()=>{
 for(const [side,direction,s] of [[0,'short',1],[1,'long',-1]])for(const spread of [0,2]){
  // spread 0: the last trade was at the ask or bid itself.
  const t=topstep({spread});t.trade(side,2);const n=t.sent.length;
  const j=await t.engine.press({draft:{direction,type:'join',quantity:2},seen:t.seen(),maxQuantity:10});
  assert.equal(j.status,'done',j.message);near(t.view().target.limitPrice,r(3642.4+s*spread*tick));
  assert.equal(t.view().position.size,2);assert.deepEqual([...new Set(t.routes().slice(n))],['Order/modify']);
 }
});
test('nothing is sent without a fresh price, a fresh bid and ask, room for the size, or with a wrong request',async()=>{
 const flat=topstep();flat.setMark(null);assert.match((await flat.engine.placeWaiting({direction:'long',type:'limit',join:true,quantity:1,seen:null})).message,/No fresh market price/);assert.equal(flat.sent.length,0);
 const t=topstep({answer:{noQuote:true}});t.trade(0,1);
 assert.match((await t.engine.press({draft:{direction:'short',type:'join',quantity:1},seen:t.seen(),maxQuantity:10})).message,/No fresh bid and ask/);
 assert.equal((await t.engine.placeWaiting({direction:'long',type:'stop',join:true,quantity:1,seen:t.seen()})).status,'blocked');
 assert.equal((await t.engine.press({draft:{direction:'long',type:'join',quantity:10},seen:t.seen(),maxQuantity:10})).status,'blocked');
 assert.equal(t.sent.length,0);
 const refused=topstep({answer:{'Order/place':'refuse'}});assert.equal((await refused.engine.placeWaiting({direction:'long',type:'limit',join:true,quantity:1,seen:null})).status,'refused');assert.equal(refused.plans().length,0);
 const lost=topstep({answer:{'Order/place':'lost-after'}});assert.equal((await lost.engine.placeWaiting({direction:'long',type:'limit',join:true,quantity:1,seen:null})).status,'done');assert.equal(lost.sent.length,1);assert.equal(lost.orders().length,1);
});
test('the rules of a Combine or XFA stop a Join before it is sent, but never the way out',async()=>{
 const asked=[],t=topstep({entryCheck:async({direction,quantity})=>{asked.push([direction,quantity]);return 'Too large today.';}});
 const o=await t.engine.press({draft:{direction:'long',type:'join',quantity:4},seen:null,maxQuantity:10});
 assert.equal(o.status,'blocked');assert.match(o.message,/Too large today/);assert.deepEqual(asked,[['long',4]]);assert.equal(t.sent.length,0);assert.equal(t.plans().length,0);
 t.trade(0,1);assert.equal((await t.engine.press({draft:{direction:'short',type:'join',quantity:1},seen:t.seen(),maxQuantity:10})).status,'done');assert.equal(asked.length,1);
});
test('ticket rules: no price needed, only with Position Brackets, remembered per market',()=>{
 const state={entryReady:true,maxQuantity:5,price:100,position:null,orders:[],bracketMode:true},draft=(direction,quantity=1)=>({direction,quantity,type:'join',price:0});
 assert.equal(bracketDraftKind(state,draft('long')),'wait');assert.equal(bracketDraftKind(state,draft('long',6)),null);
 const long={...state,position:{direction:'long',quantity:3}};
 assert.equal(bracketDraftKind(long,draft('long',2)),'wait');assert.equal(bracketDraftKind(long,draft('long',3)),null);assert.equal(bracketDraftKind(long,draft('short')),'line');
 assert.equal(practiceChartDraftAllowed(state,draft('short')),true);assert.equal(practiceChartDraftAllowed({...state,bracketMode:false},draft('short')),false);
 assert.equal(restoredLiveTicket({live:{MGC:{orderType:'join'}}},'MGC',10).orderType,'join');
 assert.deepEqual([joinType('long'),joinType('short')],[6,7]);
});
test('every reader sees a priced join order as a limit; without a price it stays as it came',async()=>{
 const row={id:3,accountId,contractId,side:0,type:6,size:1,status:1,limitPrice:3642.3,stopPrice:null};
 assert.equal(asWorkingOrder(row).type,1);for(const limitPrice of [null,undefined,0,NaN])assert.equal(asWorkingOrder({...row,limitPrice}).type,6);
 for(const type of [1,2,3,4,5])assert.equal(asWorkingOrder({...row,type}).type,type);
 const io=createPracticeDirectIo({accountId,getToken:async()=>'t',authorize:async()=>true,fetcher:async url=>new Response(JSON.stringify({success:true,errorCode:0,errorMessage:null,...(/Order/.test(url)?{orders:[row],totalCount:1}:{positions:[]})}))});
 assert.equal((await io.readBook()).orders[0].type,1);
 const view=mirrorView({accounts:[{id:accountId}],snapshots:[{accountId,positions:[],orders:[{...row,side:'Buy'}]}]});
 assert.deepEqual(mirrorMarketRows(view,contractId).orders.map(o=>[o.providerType,o.rawPrice,o.typeLabel]),[[1,3642.3,'Limit']]);
});
test('Practice test 16 passes both ways and says plainly when TopstepX reports no price',async()=>{
 const market=seed=>()=>{seed=(seed*1103515245+12345)&0x7fffffff;return (seed>>8)%5-2;};
 const go=async options=>{const t=topstep({walk:market(977),...options});return {t,out:await createIndependentOrderTests({io:t.io,closeAll:createPracticeCloseAll({io:t.io,delay:t.delay,clock:t.clock}),contractId,tickSize:tick,mark:t.mark,delay:t.delay,clock:t.clock,tests:['wait-join']}).run()};};
 for(let seed=1;seed<=8;seed++)for(const joinAs of ['own','limit']){
  const {t,out}=await go({joinAs,walk:market(seed*977)}),x=out.tests[0];
  assert.notEqual(x.status,'failed',x.conclusion);assert.equal(t.orders().length,0);assert.equal(t.size(),0);
  if(seed===1){assert.equal(x.status,'answered',x.reason);assert.deepEqual(x.join.map(j=>j.side),['long','short']);}
 }
 const {t,out}=await go({joinAs:'unpriced'});assert.match(JSON.stringify(out.tests[0]),/does not report the price/);assert.equal(t.orders().length,0);
});
