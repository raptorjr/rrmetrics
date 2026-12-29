// Normal playback only. Execute every chronological frame using the same
// lifecycle as explicit steps; keep presentation outside this bounded batch.
const {advanceLifecycleFrame}=require('./multiMarketLifecycle');
const {riskNotice}=require('./personalRisk');
const {replayPerformance:perf}=require('./replayPerformance');
const MAX_PLAYBACK_BATCH_FRAMES=20;
const MAX_PLAYBACK_BATCH_MS=8;
async function advancePlaybackBatch(initial,budget,session,{
 canContinue=()=>true,onFrame=()=>{},afterFrame=null,notice=null,now=()=>performance.now(),
 maxFrames=MAX_PLAYBACK_BATCH_FRAMES,maxWorkMs=MAX_PLAYBACK_BATCH_MS,
}={}){
 let model=initial,cost=0,frames=0,error='',fatal=false,finished=false,waiting=false,timeLimited=false;
 const start=now();
 while(frames<maxFrames&&!notice?.pause&&canContinue()){
  if(frames&&now()-start>=maxWorkMs){timeLimited=true;break;}
  let result;
  try{
   result=await advanceLifecycleFrame(model.loaded.merged,model.state,model.cursor,
    {profile:model.profile,session,events:model.risk.events,overridePending:model.overridePending},
    {budget:budget-cost,canAdvance:canContinue});
  }catch(e){error=e?.message||String(e);fatal=true;break;}
  if(result.waiting){waiting=true;break;}
  if(result.error){error=result.error;fatal=true;break;}
  const previous=model;
  model={...model,state:result.state,cursor:result.cursor,risk:result.risk,endedMarkets:result.endedMarkets};
  cost+=result.cost;frames++;
  finished=!!(result.finished||result.depleted);
  const timing=perf.begin();
  try{
   // Observe all intermediate entries/exits and risk events, even when
   // neither the position nor an intermediate candle reaches the screen.
   notice=riskNotice(previous.profile,previous.risk.events,result.risk,notice);
   onFrame(previous.state,model.state);
   // Optional bookkeeping on the frame's completed marks, such as Trail.
   // It may only return a state the engine itself produced.
   const adjusted=afterFrame?.(model.state);if(adjusted)model={...model,state:adjusted};
  }catch(e){error=e?.message||String(e);fatal=true;break;}
  finally{perf.end(timing,'frameEvidence');}
  const problem=result.outcomes?.find(o=>o.error);
  if(problem){error=problem.error;break;}
  if(finished)break;
 }
 return {model,cost,frames,notice,error,fatal,finished,waiting,timeLimited};
}
module.exports={advancePlaybackBatch,MAX_PLAYBACK_BATCH_FRAMES,MAX_PLAYBACK_BATCH_MS};
