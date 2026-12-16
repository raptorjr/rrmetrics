// Offline research model ONLY. No provider calls, credentials, real prices or runtime imports.
// Normalize exposure to long units; short is symmetric in this abstract model.
// One independent native child fill may occur at any time, successful cancel
// removes only that child, native fill removes its sibling. Close is assumed
// bounded by current net size (optimistic, NOT a verified provider guarantee).
// No simulated latency or probabilities. Each permutation is a possible ordering,
// not an estimate of the likelihood of a real execution outcome.
// Run: node scripts/model-native-close.cjs
function permutations(items){if(!items.length)return [[]];return items.flatMap((item,i)=>permutations(items.filter((_,j)=>j!==i)).map(tail=>[item,...tail]));}

function simulate(sequence,{quantity=1,partial=false,reduceOnly=false,fillUnit="A",fillLeg="TP",closeRejected=false,cancelRejected=[],ackLost=false}={}){
  let position=quantity,reverse=false,gap=false;
  const units="AB".slice(0,quantity).split(""),working=new Set(units.flatMap(unit=>[unit+"TP",unit+"SL"]));
  for(const event of sequence){
    if(event==="close"){
      // Deliberately optimistic: close cannot reverse and acts on then-current net.
      if(!closeRejected)position-=Math.min(Math.max(position,0),partial?1:quantity);
    }else if(event==="fill"){
      const key=fillUnit+fillLeg;
      if(working.has(key)){
        working.delete(key);working.delete(fillUnit+(fillLeg==="TP"?"SL":"TP"));
        if(!reduceOnly||position>0)position--;
      }
    }else if(!cancelRejected.includes(event))working.delete("A"+event);
    reverse ||= position<0;
    gap ||= position>[...working].filter(key=>key.endsWith("SL")).length;
  }
  return {position,working:[...working].sort(),reverse,gap,uncertain:ackLost};
}

function enumerate(quantity,partial,reduceOnly){
  const results=[];
  for(const fillUnit of "AB".slice(0,quantity))for(const fillLeg of ["TP","SL"])for(const sequence of permutations(["close","TP","SL","fill"])){
    results.push(simulate(sequence,{quantity,partial,reduceOnly,fillUnit,fillLeg}));
  }
  return {quantity,partial,reduceOnly,cases:results.length,reversals:results.filter(r=>r.reverse).length,stopCoverageGaps:results.filter(r=>r.gap).length,flatWithWorking:results.filter(r=>r.position===0&&r.working.length>0).length,extraReduction:partial?results.filter(r=>r.position===0).length:null};
}

function run(){
  const summaries=[enumerate(1,false,false),enumerate(1,false,true),enumerate(2,true,false),enumerate(2,true,true)];
  const examples={
    closeFirst:simulate(["close","SL","fill","TP"]),
    cancelFirstRejected:simulate(["TP","SL","close"],{closeRejected:true}),
    cancelRejected:simulate(["TP","SL","close"],{cancelRejected:["SL"]}),
    partialOverExit:simulate(["close","SL","fill","TP"],{quantity:2,partial:true,reduceOnly:true}),
    lostAckExecuted:simulate(["TP","SL","close"],{ackLost:true}),
    lostAckRejected:simulate(["TP","SL","close"],{ackLost:true,closeRejected:true})
  };
  if(summaries[0].reversals!==8||summaries[1].reversals!==0||summaries[2].flatWithWorking!==24||summaries[3].extraReduction!==72||
     !examples.closeFirst.reverse||!examples.cancelFirstRejected.gap||examples.cancelRejected.working.length!==1||
     examples.partialOverExit.position!==0||examples.partialOverExit.working.length!==2||
     !examples.lostAckExecuted.uncertain||!examples.lostAckRejected.uncertain||
     examples.lostAckExecuted.position===examples.lostAckRejected.position)throw new Error("Model counterexample regression");
  return {summaries,examples};
}

console.log(JSON.stringify(run(),null,2));
