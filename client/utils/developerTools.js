// Whether developer and test controls are shown (Settings → Preferences,
// owner decision 2026-12-18; default off). Set from the saved display
// preferences; components subscribe so a change applies everywhere at once.
const React=require('react');
let enabled=false;const listeners=new Set();
function setDeveloperTools(value){const next=value===true;if(next===enabled)return;enabled=next;for(const l of [...listeners])try{l();}catch{/* observers must not interrupt */}}
const developerToolsEnabled=()=>enabled;
const subscribe=listener=>{listeners.add(listener);return()=>listeners.delete(listener);};
function useDeveloperTools(){return React.useSyncExternalStore(subscribe,developerToolsEnabled,developerToolsEnabled);}
module.exports={setDeveloperTools,developerToolsEnabled,useDeveloperTools};
