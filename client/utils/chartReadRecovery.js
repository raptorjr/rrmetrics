// Separate retryable read failures from writes/conflicts. Polling may repair
// a read, but never replay an ambiguous write or resolve a conflict.
function drawingReadEligible(s,now,manual=false){
 if(s.reading||s.writing||s.conflict)return false;
 if(s.readFailed)return manual||now>=s.readRetryAt;
 return !s.error&&!(s.pending&&s.server);
}
function recordDrawingReadFailure(s,error,now){
 s.readFailed=true;
 s.readFailures=(s.readFailures||0)+1;
 const terminal=[400,401,403,404].includes(error?.status);
 const {wakeRetryDelay,networkFailure}=require('./recovery');
 s.networkRetry=!terminal&&networkFailure(error);
 s.readRetryAt=terminal?Infinity:now+(wakeRetryDelay(error,now)??Math.max([3000,6000,15000,30000][Math.min(s.readFailures-1,3)],error?.retryAfterMs||0));
 s.error=terminal?'Shared drawings unavailable · check access or retry.':'Shared drawings unavailable · retrying automatically.';
}
function clearDrawingReadFailure(s){s.readFailed=false;s.readFailures=0;s.readRetryAt=0;s.networkRetry=false;}
// The server answers again: network read failures may retry at once.
function releaseDrawingNetworkRetries(states){
 let released=false;
 for(const s of states)if(s.readFailed&&s.networkRetry&&s.readRetryAt!==Infinity){s.readRetryAt=0;s.networkRetry=false;released=true;}
 return released;
}
function chartStatusReadCurrent({aborted,live,readRevision,revision,pending,failed}){
 return !aborted&&live&&readRevision===revision&&!pending&&!failed;
}
module.exports={drawingReadEligible,recordDrawingReadFailure,clearDrawingReadFailure,releaseDrawingNetworkRetries,chartStatusReadCurrent};
