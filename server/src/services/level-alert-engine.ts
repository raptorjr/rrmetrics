// Pure provider-independent crossing evaluator. No broker, clock, database or push calls.
export type AlertMarket = Readonly<{provider:string;sourceId:string;contractId:string}>;
export type LevelRule = Readonly<{market:AlertMarket;direction:'above'|'below';level:number;condition?:'touch'|'cross'}>;
// The adapter must supply a unique continuity epoch after a disconnect, replacement,
// overflow, invalid trade or other known discontinuity. Sequence is per exact market,
// contiguous within an epoch, and advances for every validated trade, not quotes or
// coalesced snapshots. This is an adapter contract, NOT a claim of exchange sequencing.
export type LevelTrade = Readonly<{market:AlertMarket;epoch:string;sequence:number;ms:number;price:number}>;
type Baseline = Readonly<Omit<LevelTrade,'market'>>;
export type LevelState = Readonly<{last:Baseline|null;triggered:boolean}>;
export type LevelResult = Readonly<{state:LevelState;crossed:boolean}>;
export function armLevel():LevelState{return {last:null,triggered:false};}
export function breakLevelContinuity(state:LevelState):LevelState{
 return state.last===null?state:{last:null,triggered:state.triggered};
}
const sameMarket=(a:AlertMarket,b:AlertMarket)=>a.provider===b.provider&&a.sourceId===b.sourceId&&a.contractId===b.contractId;
const validTrade=(t:LevelTrade)=>typeof t.epoch==='string'&&t.epoch.length>0&&Number.isSafeInteger(t.sequence)&&t.sequence>=0&&Number.isSafeInteger(t.ms)&&t.ms>=0&&Number.isFinite(t.price);
export function evaluateLevel(rule:LevelRule,state:LevelState,trade:LevelTrade):LevelResult{
 if(state.triggered||!sameMarket(rule.market,trade.market))return {state,crossed:false};
 if(!Number.isFinite(rule.level)||!['above','below'].includes(rule.direction)||!validTrade(trade)){
  return {state:breakLevelContinuity(state),crossed:false};
 }
 const last=state.last;
 // Duplicate or older events cannot rewind a continuous baseline.
 if(last&&last.epoch===trade.epoch&&trade.sequence<=last.sequence)return {state,crossed:false};
 const contiguous=last!==null&&last.epoch===trade.epoch&&trade.sequence===last.sequence+1&&trade.ms>=last.ms;
 // An actual trade at the exact level is sufficient for a touch, even
 // when no earlier continuous baseline exists. Gaps never imply crossings.
 const up=contiguous&&last.price<rule.level&&trade.price>=rule.level;
 const down=contiguous&&last.price>rule.level&&trade.price<=rule.level;
 const crossed=rule.condition==='touch'?trade.price===rule.level||up||down:rule.direction==='above'?up:down;
 const {epoch,sequence,ms,price}=trade;
 return {state:{last:{epoch,sequence,ms,price},triggered:crossed},crossed};
}
