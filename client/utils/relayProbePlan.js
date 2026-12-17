// Identical fixed workload for both transports. 32 burst pairs, then 16
// isolated messages; size alternates in both positions. No user inputs.
const FRAMES=80,ECHOES=8;
function balancedSample(n){
 if(n===FRAMES+1)return {due:12000,padding:0,phase:'terminal'};
 if(n<=64){const pair=Math.floor((n-1)/2),second=n%2===0;return {due:pair*250+(second?25:0),padding:(second===(pair%2===0))?2048:0,phase:second?'burst-second':'burst-first'};}
 return {due:8000+(n-65)*250,padding:n%2===0?2048:0,phase:'isolated'};
}
module.exports={FRAMES,ECHOES,balancedSample};
