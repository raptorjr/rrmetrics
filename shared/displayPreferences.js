const DEFAULT_DISPLAY=Object.freeze({dateFormat:'auto',timeFormat:'12h',timeZone:'auto'});
const DATE_FORMATS=['auto','dmy-dot','dmy-slash','mdy-slash','ymd-dash'];
const DISPLAY_KEYS={dateFormat:'rrmetrics_date_format',timeFormat:'rrmetrics_time_format',timeZone:'rrmetrics_time_zone'};
// Optional, default off: shows developer and test controls (owner decision 2026-12-18).
// Rows saved before it existed stay valid and read as false.
// Optional: when stream verification was last turned on (ms), or null = off
// (owner decision 2026-12-21). Any stream miss/late finding after this time
// steps verification back to REST until it is turned on again.
const OPTIONAL_DISPLAY=Object.freeze({developerTools:false,streamVerifiedSince:null});
function validDisplayField(key,value){
 if(key==='developerTools')return typeof value==='boolean';
 if(key==='streamVerifiedSince')return value===null||Number.isSafeInteger(value)&&value>0;
 if(key==='dateFormat')return DATE_FORMATS.includes(value);
 if(key==='timeFormat')return value==='12h'||value==='24h';
 if(key==='timeZone'){
  if(value==='auto')return true;
  if(typeof value!=='string'||value.length>128||!value||/^[+-]/.test(value))return false;
  try{new Intl.DateTimeFormat('en-US',{timeZone:value});return true;}catch{return false;}
 }
 return false;
}
function validateDisplayPreferences(input){
 if(!input||typeof input!=='object'||Array.isArray(input))return null;
 const fields=Object.keys(DEFAULT_DISPLAY);
 if(!fields.every(key=>validDisplayField(key,input[key])))return null;
 if(Object.keys(OPTIONAL_DISPLAY).some(key=>input[key]!==undefined&&!validDisplayField(key,input[key])))return null;
 return {...Object.fromEntries(fields.map(key=>[key,input[key]])),...Object.fromEntries(Object.entries(OPTIONAL_DISPLAY).map(([key,fallback])=>[key,input[key]??fallback]))};
}
function readLegacyDisplay(storage){
 const result={...DEFAULT_DISPLAY};let found=false;
 try{
  for(const [key,storageKey] of Object.entries(DISPLAY_KEYS)){
   const value=storage.getItem(storageKey);
   if(value!==null&&validDisplayField(key,value)){result[key]=value;found=true;}
  }
 }catch{}
 return found?result:null;
}
function mirrorDisplay(settings,storage){
 try{for(const [key,storageKey] of Object.entries(DISPLAY_KEYS))storage.setItem(storageKey,settings[key]);}catch{}
}
module.exports={DEFAULT_DISPLAY,DISPLAY_KEYS,validDisplayField,validateDisplayPreferences,readLegacyDisplay,mirrorDisplay};
