const OPTIONS={impacts:['high','medium','low','non-economic'],currencies:['AUD','CAD','CHF','CNY','EUR','GBP','JPY','NZD','USD','GLOBAL'],categories:['Growth','Inflation','Employment','Central Bank','Bonds','Housing','Consumer Surveys','Business Surveys','Speeches','Misc']};
const DEFAULT_FILTERS={impacts:['high','medium'],currencies:['USD','GLOBAL'],categories:[...OPTIONS.categories]};
function validateFilters(input){
 if(!input||typeof input!=='object'||Array.isArray(input))return null;
 const next={};
 for(const [key,options] of Object.entries(OPTIONS)){
  const values=input[key];
  if(!Array.isArray(values)||values.length>options.length||values.some(v=>!options.includes(v))||new Set(values).size!==values.length)return null;
  next[key]=options.filter(v=>values.includes(v));
 }
 return next;
}
function matchesEvent(event,filters){return filters.impacts.includes(event.impact)&&filters.currencies.includes(event.currency)&&filters.categories.includes(event.category);}
module.exports={OPTIONS,DEFAULT_FILTERS,validateFilters,matchesEvent};