// How far Live has come at the first start, for the start screen (steps in
// public/trades.html). 'done' shows the page: the charts are usable, or there
// is something the user must see or do.
function liveStartupStep({visible,restoring,locked,unlocking,connected,error,snapshot,chart}){
 // Not shown yet (display settings still loading) or another page: that is
 // for the app to report.
 if(!visible)return null;
 if(unlocking||error)return 'done';
 if(restoring)return 2;
 if(locked||!connected||chart?.problem||chart?.gridReady)return 'done';
 if(!snapshot)return 3;
 return chart?.chartReady?5:4;
}
// Chart status texts of a normal start. Any other text, such as an error from
// the server, is something the user must see.
const chartProblem=text=>!/^(loading|connecting|waiting|market closed|REST|WebSocket|charts disconnected$)|…$/i.test(text??'')||/unavailable|failed|revoked/i.test(text??'');
function reportStartup(step,target=globalThis.window){
 if(step==='done')target?.rrStartup?.finish?.();else if(step)target?.rrStartup?.step?.(step);
}
module.exports={liveStartupStep,chartProblem,reportStartup};
