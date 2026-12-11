// Advisory admission before a multi-amendment gesture, never a restriction
// on read-only recovery, broker protection, a single amendment or close.
// Reserve room for loss of the fast path, a bulk-parent lookup miss and
// full direct REST preflight and verification per step. Unknown external traffic cannot be
// reserved or guaranteed; never retry an order when actual 429 occurs.
const CEILING=190;
function nativeBatchCapacity({steps,groups,direct,shared}){
 if(!Number.isSafeInteger(steps)||steps<2||steps>3||!Number.isSafeInteger(groups)||groups<1||groups>3)throw Error('Invalid native batch capacity scope.');
 const count=value=>Number.isSafeInteger(value)&&value>=0?value:0;
 const knownAttempts=Math.max(count(direct?.attempts),count(shared?.attempts));
 // One full preflight and post book (8), one mutation, one parent
 // bulk lookup plus at most one exact lookup per group. The normal path
 // reuses parent proof and can avoid the preflight via the stream.
 const estimatedRemaining=steps*(10+groups);
 const cooldown=!!direct?.lastRateLimit||Number.isFinite(shared?.providerCooldownMs)&&shared.providerCooldownMs>0;
 return {allowed:!cooldown&&knownAttempts+estimatedRemaining<=CEILING,knownAttempts,estimatedRemaining,ceiling:CEILING,scope:shared&&Number.isSafeInteger(shared.attempts)?'shared-observed':'direct-only',reason:cooldown?'provider-cooldown':knownAttempts+estimatedRemaining>CEILING?'insufficient-observed-capacity':null};
}
module.exports={nativeBatchCapacity};
