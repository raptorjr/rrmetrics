// Browser-local observation of normal playback only. Use execution-clock cost,
// not timestamps across market closures, and never count explicit navigation.
const {replayHourDuration}=require('./historicalReplay');
function createReplayRateMeter(start,speed) {
  let since=start,previous=start,target=speed,advanced=0,batches=0,rate=null;
  function reset(now,nextSpeed) {
    since=previous=now;target=nextSpeed;advanced=batches=0;rate=null;
  }
  return {
    reset,
    observe(now,nextSpeed,cost) {
      if(nextSpeed!==target||now<previous||now-previous>15000) {
        reset(now,nextSpeed);return null;
      }
      previous=now;
      if(Number.isFinite(cost)&&cost>0){advanced+=cost;batches++;}
      if(now-since<3000||batches<2)return null;
      const sample=Math.min(target,advanced*1000/(now-since));
      if(!Number.isFinite(sample)||sample<=0)return null;
      rate=rate===null?sample:rate*.65+sample*.35;
      since=now;advanced=batches=0;
      return {speed:target,rate};
    }
  };
}
function replayRateEstimate(speed,measurement) {
  const valid=measurement&&Number.isFinite(measurement.rate)&&measurement.rate>0;
  if(valid&&measurement.speed===speed)return {rate:Math.min(speed,measurement.rate),kind:'measured'};
  // A slower-than-requested sample suggests a throughput ceiling. Use it as
  // a provisional estimate while the user adjusts speed, then measure anew.
  if(valid&&measurement.rate<measurement.speed*.9&&speed>=measurement.rate)
    return {rate:Math.min(speed,measurement.rate),kind:'estimated'};
  return {rate:speed,kind:'target'};
}
function replayRateLabel(speed,measurement) {
  const {rate,kind}=replayRateEstimate(speed,measurement);
  const duration=rate>0&&rate<1?Math.round(60/rate)+' min':replayHourDuration(rate);
  return {text:'1 market hour '+(kind==='target'?'(target) ':'≈ ')+duration,kind,
    title:kind==='measured'?'Based on recent actual playback progress.':kind==='estimated'?'Estimated from the last measured playback throughput; recalibrates during playback.':'Theoretical target until enough playback has been measured.'};
}
module.exports={createReplayRateMeter,replayRateEstimate,replayRateLabel};
