import {reconstructProjectXPositions, type ProjectXTradeLeg} from './ProjectXReconstruction';

type Cost = 'fees' | 'commissions';
export type CsvPosition = {
 account: string;
 contract: string;
 executionKey: string;
 entryTime: number;
 exitTime: number;
 gross: number;
 fees: number;
 commissions: number;
 costSource: 'reported' | 'inferred' | 'configured';
};

export type TopstepCsvAccountBinding = {
 sourceAccount: string;
 connectionId: string;
 accountId: number;
 contractIds: ReadonlyMap<string, string>;
};

type ApiSnapshot = {
 connectionId: string;
 accountId: number;
 legs: ProjectXTradeLeg[];
 reinstatedVoidedOrderKeys?: Set<string>;
};

type Candidate = {
 positionKey: string;
 csvExecutionKey: string;
 historicalCosts: Partial<Record<Cost, number>>;
 costReview: Array<{component: Cost; reason: 'partial-api-cost' | 'different-reported-cost'}>;
};

type Unresolved = {
 csvExecutionKey: string;
 reason: 'contract-unmapped' | 'api-history-incomplete' | 'no-api-evidence' | 'overlap-disagrees' | 'ambiguous-overlap';
};

const second = (milliseconds: number) => Math.floor(milliseconds / 1000) * 1000;
const equalMoney = (first: number, second: number) => Math.abs(first - second) < 1e-8;

function executionKey(legs: ProjectXTradeLeg[]) {
 const events = new Map<string, number>();
 for(const leg of legs){
  const event = JSON.stringify([
   second(Date.parse(leg.creationTimestamp)),
   leg.side === 0 ? 1 : -1,
   leg.price,
   leg.profitAndLoss === null ? 'Opening' : 'Closing',
  ]);
  events.set(event,(events.get(event) ?? 0) + leg.size);
 }
 return JSON.stringify([...events].sort(([a],[b]) => a.localeCompare(b)));
}

// A dry run over independently reconstructed positions for one explicitly bound
// account. An absent API match does not establish that inserting CSV history is safe.
export function planTopstepCsvApiReconciliation(
 csvPositions: readonly CsvPosition[],
 binding: TopstepCsvAccountBinding,
 api: ApiSnapshot,
) {
 if(api.accountId !== binding.accountId || api.connectionId !== binding.connectionId ||
    api.legs.some(leg => leg.accountId !== binding.accountId) ||
    csvPositions.some(position => position.account !== binding.sourceAccount)){
  throw Error('CSV and API evidence must belong to the explicitly bound account.');
 }
 if(new Set(binding.contractIds.values()).size !== binding.contractIds.size){
  throw Error('Each CSV contract needs a distinct ProjectX contract mapping.');
 }
 const projection = reconstructProjectXPositions(api.legs,api.reinstatedVoidedOrderKeys);
 const unsafe = new Set(projection.unsafeInstrumentKeys);
 const legsById = new Map(api.legs.map(leg => [leg.id,leg]));
 const apiByContract = new Map<string, typeof projection.positions>();
 for(const position of projection.positions){
  const bucket = apiByContract.get(position.contractId) ?? [];
  bucket.push(position);
  apiByContract.set(position.contractId,bucket);
 }
 for(const bucket of apiByContract.values())bucket.sort((a,b) => Date.parse(a.enterTime) - Date.parse(b.enterTime));
 const openStart = new Map(projection.openPositions.map(p => [p.contractId,second(Date.parse(p.enterTime))]));
 const offsets = new Map<string,number>();
 const matches: Candidate[] = [], unresolved: Unresolved[] = [];

 for(const csv of [...csvPositions].sort((a,b) => a.entryTime - b.entryTime)){
  const csvExecutionKey = csv.executionKey;
  const contractId = binding.contractIds.get(csv.contract);
  if(!contractId){unresolved.push({csvExecutionKey,reason:'contract-unmapped'});continue;}
  if(second(csv.exitTime) >= (openStart.get(contractId) ?? Infinity)){
   unresolved.push({csvExecutionKey,reason:'api-history-incomplete'});continue;
  }
  const positions = apiByContract.get(contractId) ?? [];
  let offset = offsets.get(contractId) ?? 0;
  while(offset < positions.length && second(Date.parse(positions[offset].exitTime)) < second(csv.entryTime))offset++;
  offsets.set(contractId,offset);
  const position = positions[offset], next = positions[offset+1];
  if(!position || second(Date.parse(position.enterTime)) > second(csv.exitTime)){
   // Reconstruction emits only the safe prefix before the first warning.
   // A later gap must not turn an already complete match into a second row.
   unresolved.push({csvExecutionKey,reason:unsafe.has(binding.accountId + ':' + contractId)?'api-history-incomplete':'no-api-evidence'});continue;
  }
  if(next && second(Date.parse(next.enterTime)) <= second(csv.exitTime)){
   unresolved.push({csvExecutionKey,reason:'ambiguous-overlap'});continue;
  }
  const legs = position.tradeIds.map(id => legsById.get(id)!);
  if(executionKey(legs) !== csvExecutionKey || !equalMoney(position.grossPL,csv.gross)){
   unresolved.push({csvExecutionKey,reason:'overlap-disagrees'});continue;
  }
  const candidate: Candidate = {positionKey:position.positionKey,csvExecutionKey,historicalCosts:{},costReview:[]};
  if(csv.costSource === 'reported'){
   for(const component of ['fees','commissions'] as const){
    const known = legs.flatMap(leg => leg[component] ?? []);
    if(known.length === 0)candidate.historicalCosts[component] = csv[component];
    else if(known.length < legs.length)candidate.costReview.push({component,reason:'partial-api-cost'});
    else if(!equalMoney(known.reduce((sum,amount) => sum+amount,0),csv[component])){
     candidate.costReview.push({component,reason:'different-reported-cost'});
    }
   }
  }
  matches.push(candidate);
 }

 const counts = new Map<string,number>();
 for(const match of matches)counts.set(match.positionKey,(counts.get(match.positionKey) ?? 0) + 1);
 return {
  matches:matches.filter(match => counts.get(match.positionKey) === 1),
  unresolved:[...unresolved,...matches.filter(match => counts.get(match.positionKey)! > 1)
   .map(({csvExecutionKey}) => ({csvExecutionKey,reason:'ambiguous-overlap' as const}))],
 };
}
