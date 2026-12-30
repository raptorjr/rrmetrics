import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BLIND_MS,DEFAULT_OPTIONS,emptyState,evaluateMonitor,type MonitorOptions,type MonitorState,type Observation,type Order,type Planned,type Trade} from './position-monitor-rules';
const C='CON.F.US.MGC.G27',ON:MonitorOptions={orders:true,exits:true,beforeClose:true,noStop:true,closeMinutes:15},ORDERS:MonitorOptions={...DEFAULT_OPTIONS,orders:true};
const order=(id:number,type:number,size:number,price:number,side='Sell',more:Partial<Order>={}):Order=>({id,contractId:C,side,size,type,status:1,...(type===1?{limitPrice:price}:{stopPrice:price}),...more});
function world(options:MonitorOptions=ORDERS,watched:number[]|null=null,closeAt:number|null=null){
 let now=1_000_000,state:MonitorState=emptyState(now);
 const w={position:null as null|{side:string;size:number},orders:[] as Order[],trades:[] as Trade[],reading:true,planned:[] as Planned[],options,sent:[] as string[],checks:0,
  // The server reads every 5 s when asked, otherwise once a minute.
  step(seconds:number){for(let i=0;i<seconds;i++){now+=1000;w.look();}return w.sent.splice(0);},
  readAt:0,want:false,
  look(){
   if(w.reading&&(now-w.readAt>=60000||w.want&&now-w.readAt>=5000)){w.readAt=now;}
   const seen:Observation|null=w.readAt?{accounts:[{id:7,name:'PRACTICE'}],snapshots:[{accountId:7,positions:w.position?[{contractId:C,averagePrice:3650,...w.position}]:[],orders:w.orders,receivedAt:w.readAt,error:null}],histories:[{accountId:7,trades:w.trades}]}:null;
   const r=evaluateMonitor(state,seen,watched,w.options,{symbol:()=>'MGC',hidden:(p,a)=>Math.abs(p-a)>=1000,closeAt:()=>closeAt},now,w.planned);
   state=JSON.parse(JSON.stringify(r.state));w.want=r.check;if(r.check)w.checks++;for(const m of r.messages)w.sent.push(m.title+' | '+m.body);
  },now:()=>now,state:()=>state};
 return w;
}
test('an ordinary trade is silent, from entry through splits to a clean close',()=>{
 const w=world();w.step(5);w.position={side:'Long',size:3};assert.deepEqual(w.step(70),[]);
 w.orders=[order(1,4,3,3640),order(2,1,3,3670),order(3,4,1,3645)];assert.deepEqual(w.step(70),[]);
 // A new entry order the other way round is not an exit of this trade.
 w.position=null;w.orders=[order(3,4,1,3645)];assert.deepEqual(w.step(3),[]);w.orders=[order(9,1,1,3600,'Buy')];assert.deepEqual(w.step(200),[]);
});
test('a leftover order is reported once, after about 5 to 10 seconds, and again only if it is another one',()=>{
 const w=world();w.position={side:'Long',size:3};w.orders=[order(1,4,3,3640),order(3,4,2,3645)];w.step(61);
 w.position=null;w.orders=[order(3,4,2,3645)];assert.deepEqual(w.step(4),[]);
 assert.deepEqual(w.step(8),['Leftover order · PRACTICE | MGC is closed, but an order from that trade is still working: sell stop 2 at 3645. It can open a new trade. Check it in RR or TopstepX.']);
 assert.deepEqual(w.step(600),[]);w.orders=[];assert.deepEqual(w.step(70),[]);assert.deepEqual(w.state().accounts['7'].held,{});
});
test('Join bid and Join ask count as the limit orders they are',()=>{
 const w=world();w.position={side:'Long',size:1};const ask=(id:number)=>order(id,7,1,0,'Sell',{limitPrice:3670,stopPrice:null});w.orders=[ask(2)];w.step(61);
 w.position=null;w.step(4);assert.match(w.step(8)[0],/sell limit 1 at 3670/);
});
test('resting orders without a trade before them are the user\'s own business',()=>{
 const w=world();w.orders=[order(1,4,2,3640),order(2,1,2,3670)];assert.deepEqual(w.step(300),[]);
});
test('separate orders that cover more than is held are reported; the whole-position order is not counted',()=>{
 const w=world();w.position={side:'Short',size:3};const buy=(id:number,type:number,size:number,price:number)=>order(id,type,size,price,'Buy');
 w.orders=[buy(1,4,3,3660),buy(2,4,1,3655),buy(3,4,1,3657)];assert.deepEqual(w.step(100),[]);
 w.position={side:'Short',size:1};w.orders=[buy(1,4,1,3660),buy(2,4,1,3655),buy(3,4,1,3657)];
 const [m,...rest]=w.step(80);assert.match(m,/^Too many SL orders · PRACTICE \| MGC: you hold 1, but separate SL orders cover 2\./);assert.equal(rest.length,0);
 w.orders=w.orders.slice(0,2);assert.deepEqual(w.step(100),[]);
});
test('no SL: silent unless turned on, then one message per time it is missing',()=>{
 const off=world();off.position={side:'Long',size:2};assert.deepEqual(off.step(600),[]);
 const w=world(ON);w.position={side:'Long',size:2};w.orders=[order(1,4,2,1650)];// far away means none
 assert.deepEqual(w.step(55),[]);assert.deepEqual(w.step(80),['No SL · PRACTICE | MGC long 2 has no SL.']);assert.deepEqual(w.step(600),[]);
 w.orders=[order(1,4,2,3640)];w.step(5);w.orders=[order(1,4,2,1650),order(2,4,1,3640)];assert.deepEqual(w.step(130),['No SL · PRACTICE | MGC long 2: 1 of 2 contracts have no SL.']);
});
test('SL or TP hit: off by default; one message per order with what is left',()=>{
 const trade=(id:number,orderId:number,size:number,price:number,pnl:number|null):Trade=>({id,orderId,contractId:C,size,price,profitAndLoss:pnl,voided:false,creationTimestamp:new Date(1_500_000).toISOString()});
 for(const options of [DEFAULT_OPTIONS,{...ON,noStop:false}]){
  const w=world(options);w.position={side:'Long',size:3};w.orders=[order(1,4,3,3640),order(2,1,2,3670)];w.step(61);
  w.position={side:'Long',size:1};w.orders=[order(1,4,1,3640)];w.trades=[trade(11,2,1,3670,200),trade(12,2,1,3670,200),trade(13,99,1,3671,5)];
  assert.deepEqual(w.step(120),options.exits?['TP hit · PRACTICE | MGC 2 at 3670, +$400.00 before fees. 1 contract left.']:[]);
  w.position=null;w.orders=[];w.trades.push(trade(14,1,1,3640,-100));
  assert.deepEqual(w.step(120),options.exits?['SL hit · PRACTICE | MGC 1 at 3640, -$100.00 before fees. Position closed.']:[]);
 }
});
test('before the close: one message inside the chosen time, only with a position',()=>{
 const w=world(ON,null,1_000_000+20*60000);w.options={...ON,noStop:false};assert.deepEqual(w.step(120),[]);w.position={side:'Short',size:1};
 assert.deepEqual(w.step(120),[]);assert.deepEqual(w.step(240),['Trading closes in 15 minutes · PRACTICE | You still hold MGC short 1.']);assert.deepEqual(w.step(600),[]);
});
test('lost view is reported only with something to look after, and so is its return',()=>{
 const idle=world();idle.step(61);idle.reading=false;assert.deepEqual(idle.step(BLIND_MS/500),[]);
 const w=world();w.position={side:'Long',size:2};w.step(61);w.reading=false;
 const [m,...none]=w.step(BLIND_MS/1000+5);assert.match(m,/^Cannot see your account · PRACTICE \| The server has not reached this account for 3 minutes\. Last seen: MGC long 2\. Check TopstepX\.$/);assert.equal(none.length,0);
 assert.deepEqual(w.step(900),[]);w.reading=true;assert.deepEqual(w.step(3),['Account visible again · PRACTICE | Open now: MGC long 2.']);
});
test('an account that is not chosen is never reported, and a restart keeps what was known',()=>{
 const other=world(ON,[8]);other.position={side:'Long',size:2};assert.deepEqual(other.step(300),[]);
 const w=world();w.position={side:'Long',size:2};w.orders=[order(1,4,2,3640),order(2,4,1,3645)];w.step(61);
 // world() already stores and reloads the state as JSON at every step.
 w.reading=false;w.position=null;w.orders=[order(2,4,1,3645)];w.reading=true;assert.equal(w.step(80).length,1);
});
test('order problems are a choice: off means silent, and turning them on starts with what is there',()=>{
 const w=world(DEFAULT_OPTIONS);w.position={side:'Long',size:3};w.orders=[order(1,4,3,3640),order(3,4,2,3645)];w.step(61);
 w.position=null;w.orders=[order(3,4,2,3645)];assert.deepEqual(w.step(100),[]);w.reading=false;assert.deepEqual(w.step(400),[]);assert.deepEqual(w.state().blind,{});assert.equal(w.checks,0);
 w.reading=true;w.options=ORDERS;assert.match(w.step(80).join(),/Leftover order/);
});
test('waiting entries: a fill while RR is closed asks to open RR; they are no SL or TP; what stays after a close is reported',()=>{
 const plan=(orderId:number,side:'long'|'short',size:number,more:Partial<Planned>={}):Planned=>({accountId:7,contractId:C,orderId,side,size,seen:null,applied:false,...more});
 const w=world();w.planned=[plan(5,'long',2),plan(6,'long',1),plan(8,'short',3)];w.orders=[order(5,1,2,3640,'Buy'),order(6,1,1,3630,'Buy'),order(8,4,3,3620)];assert.deepEqual(w.step(130),[]);
 w.position={side:'Long',size:2};w.orders=[...w.orders.slice(1),order(1,4,2,3600),order(2,1,2,3680)];
 assert.deepEqual(w.step(100),['Order filled · PRACTICE | MGC long 2. Open RR to set your SL and TP. Until then TopstepX\'s own distances apply.']);assert.deepEqual(w.step(300),[]);
 w.position=null;w.orders=[order(6,1,1,3630,'Buy'),order(8,4,3,3620)];const [m,...rest]=w.step(100);assert.match(m,/^Leftover order .*2 orders from that trade are still working: buy limit 1 at 3630, sell stop 3 at 3620/);assert.equal(rest.length,0);
 // With RR open the plan is gone a moment after the fill.
 const q=world();q.planned=[plan(5,'long',2)];q.orders=[order(5,1,2,3640,'Buy')];q.step(61);q.position={side:'Long',size:2};q.planned=[];q.orders=[order(1,4,2,3600)];assert.deepEqual(q.step(200),[]);
});
