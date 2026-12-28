// Pure candle-close evaluation for close above/below alerts. No broker,
// clock, database or push calls. Candles follow the same boundaries as RR's
// TopstepX charts: intraday buckets are UTC-aligned (multi-hour buckets come
// from hourly bars), and a daily candle runs from the 17:00 Chicago session
// open to the 16:00 Chicago close the next day.
const MINUTE=60000,HOUR=3600000,DAY=86400000;
export type CloseFrame=Readonly<{kind:'intraday';step:number}|{kind:'daily'}>;
// Timeframes whose candles have a fixed, known boundary: minutes that divide
// an hour or whole hours that divide a day, plus 1d. Seconds, weeks and
// months are not offered for close alerts.
export function closeFrame(timeframe:unknown):CloseFrame|null{
 if(timeframe==='1d')return {kind:'daily'};
 const m=typeof timeframe==='string'?/^([1-9][0-9]{0,3})(m|h)$/.exec(timeframe):null;
 if(!m)return null;
 const minutes=Number(m[1])*(m[2]==='h'?60:1);
 if(!(60%minutes===0||minutes%60===0&&24%(minutes/60)===0))return null;
 return {kind:'intraday',step:minutes*MINUTE};
}
const chicagoHour=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hourCycle:'h23',hour:'2-digit'});
// The latest 17:00 Chicago session open at or before ms. Uses the actual
// Chicago offset of that date; sessions never span a DST change because the
// change happens on a Sunday morning, while the market is closed.
function sessionOpen(ms:number):number{
 const day=Math.floor(ms/DAY)*DAY;
 for(const d of [day,day-DAY])for(const h of [23,22]){
  const start=d+h*HOUR;
  if(start<=ms&&chicagoHour.format(new Date(start))==='17')return start;
 }
 throw Error('Unknown session boundary.');
}
export type CandleWindow=Readonly<{start:number;end:number}>;
// Null between the daily close and the next session open.
export function candleWindow(frame:CloseFrame,ms:number):CandleWindow|null{
 if(frame.kind==='intraday'){const start=Math.floor(ms/frame.step)*frame.step;return {start,end:start+frame.step};}
 const start=sessionOpen(ms),end=start+23*HOUR;
 return ms<end?{start,end}:null;
}
type Link=Readonly<{epoch:string;sequence:number;ms:number}>;
// complete: every trade of the candle was observed, from its first trade to
// its close. Otherwise the provider's own candle decides.
export type Candle=Readonly<{start:number;end:number;open:number|null;close:number|null;complete:boolean}>;
export type CandleState=Readonly<{link:Link|null;candle:Candle|null;after:number}>;
export type CandleResult=Readonly<{state:CandleState;closed:Candle|null}>;
export type CandleTrade=Readonly<{epoch:string;sequence:number;ms:number;price:number}>;
export function emptyCandles():CandleState{return {link:null,candle:null,after:0};}
// The candle forming when an alert starts being watched. Its open is not
// known, so its close is always checked with the provider.
export function seedCandles(frame:CloseFrame,now:number):CandleState{
 const w=candleWindow(frame,now);
 return {link:null,candle:w?{...w,open:null,close:null,complete:false}:null,after:0};
}
// A known gap: keep the forming candle, but it can no longer be complete.
export function breakCandles(state:CandleState):CandleState{
 return {link:null,candle:state.candle&&{...state.candle,complete:false},after:state.after};
}
const validTrade=(t:CandleTrade)=>typeof t.epoch==='string'&&t.epoch.length>0&&Number.isSafeInteger(t.sequence)&&t.sequence>=0&&Number.isSafeInteger(t.ms)&&t.ms>=0&&Number.isFinite(t.price);
export function observeCandleTrade(frame:CloseFrame,state:CandleState,trade:CandleTrade):CandleResult{
 if(!validTrade(trade))return {state:breakCandles(state),closed:null};
 const last=state.link;
 // Duplicate or older events cannot rewind the stream.
 if(last&&last.epoch===trade.epoch&&trade.sequence<=last.sequence)return {state,closed:null};
 const contiguous=!!last&&last.epoch===trade.epoch&&trade.sequence===last.sequence+1&&trade.ms>=last.ms;
 const link={epoch:trade.epoch,sequence:trade.sequence,ms:trade.ms};
 let candle=state.candle,after=state.after,closed:Candle|null=null;
 // A trade at or after the end closes the forming candle. If it follows the
 // last trade directly, nothing was missed at the end.
 if(candle&&trade.ms>=candle.end){closed={...candle,complete:candle.complete&&contiguous};after=candle.end;candle=null;}
 const w=candleWindow(frame,trade.ms);
 if(!w||trade.ms<after||candle&&w.start<candle.start){
  // Between sessions, or a late trade for a candle already closed.
  return {state:{link,candle:candle&&!contiguous?{...candle,complete:false}:candle,after},closed};
 }
 if(candle&&candle.start===w.start)candle={...candle,open:candle.open??trade.price,close:trade.price,complete:candle.complete&&contiguous};
 // A new candle is complete from its first trade only if that trade follows
 // the previous one directly, so no earlier trade of this candle was missed.
 else candle={...w,open:trade.price,close:trade.price,complete:contiguous};
 return {state:{link,candle,after},closed};
}
// A quiet market: close the candle shortly after its end. The grace period
// lets the last trades of the candle arrive.
export function closeDueCandle(state:CandleState,now:number,grace=3000):CandleResult{
 const candle=state.candle;
 if(!candle||now<candle.end+grace)return {state,closed:null};
 return {state:{link:state.link,candle:null,after:candle.end},closed:candle};
}
// Close above: the candle opens at or below the level and closes above it.
// Close below is the mirror image. A gap across the level does not count.
export function closedAcross(direction:'above'|'below',level:number,open:number,close:number):boolean{
 return direction==='above'?open<=level&&close>level:open>=level&&close<level;
}
