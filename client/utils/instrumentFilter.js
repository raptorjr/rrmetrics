const {TICK_VALUES}=require('./tickValues');
const UNKNOWN='__UNKNOWN_INSTRUMENT__';

// Recognize only known futures roots plus a delivery-month code and year.
// Do not guess unfamiliar roots or use substring matching (ES != MES).
function instrumentKey(trade){
 const raw=String(trade?.ticker??'').trim().toUpperCase();
 if(!raw)return UNKNOWN;
 const type=String(trade?.assetClass??trade?.asset_class??'').toLowerCase();
 if(['stock','stocks','equity','equities','etf','option','options','crypto','forex'].includes(type))return raw;
 const candidate=raw.replace(/^\//,'');
 if(Object.hasOwn(TICK_VALUES,candidate))return candidate;
 const m=candidate.match(/^([A-Z0-9]+?)[FGHJKMNQUVXZ](?:\d{1,2}|\d{4})$/);
 return m&&Object.hasOwn(TICK_VALUES,m[1])?m[1]:raw;
}
function filterInstruments(trades,selection){
 if(selection==null)return trades||[];
 const keys=new Set(selection);
 return (trades||[]).filter(t=>keys.has(instrumentKey(t)));
}
function instrumentOptions(trades,selection){
 const counts=new Map();
 for(const trade of trades||[]){const key=instrumentKey(trade);counts.set(key,(counts.get(key)||0)+1);}
 for(const key of selection||[])if(!counts.has(key))counts.set(key,0);
 return [...counts].sort(([a],[b])=>a.localeCompare(b)).map(([key,count])=>({key,count}));
}
function toggleInstrument(selection,options,key){
 const next=new Set(selection===null?options.map(o=>o.key):selection);
 if(next.has(key))next.delete(key);else next.add(key);
 return [...next].sort();
}
module.exports={UNKNOWN,instrumentKey,filterInstruments,instrumentOptions,toggleInstrument};
