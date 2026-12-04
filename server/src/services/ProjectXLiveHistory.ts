import {reconstructProjectXPositions,type ProjectXTradeLeg} from './ProjectXReconstruction';
// The rolling window is not a full account ledger. Use the same verified
// position reconstruction, never pair unmatched closes with invented entries.
export function projectLiveHistory(legs:ProjectXTradeLeg[],truncated=false){
 const result=truncated?{positions:[],warnings:['Execution window truncated.']}:reconstructProjectXPositions(legs);
 const used=new Set(result.positions.flatMap(p=>p.tradeIds));
 return {positions:result.positions,ungrouped:legs.filter(t=>!used.has(t.id)),incomplete:truncated||result.warnings.length>0};
}
