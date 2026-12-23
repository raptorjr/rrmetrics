// A format describes an export, not an account or an imported trade. Keep
// validation identical in the UI and the authenticated persistence service.
const {FIELD_DEFS,sourceFormats}=require('./genericCsvPreview');
const SHAPE_VERSION=1;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const cleanText=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&v===v.trim()&&!/[\x00-\x1f\x7f]/.test(v);
const exactKeys=(v,allowed)=>plain(v)&&Object.keys(v).every(k=>allowed.includes(k));
function shape(table){
 if(!Array.isArray(table?.headers)||table.headers.length<2||table.headers.length>128||
   table.headers.some(h=>!cleanText(h,250))||new Set(table.headers).size!==table.headers.length||
   ![',',';','\t'].includes(table.delimiter))throw Error('This file has unsupported format headers.');
 return {headers:[...table.headers].sort(),delimiter:table.delimiter};
}
function validateDefinition(input){
 if(!exactKeys(input,['schemaVersion','headers','delimiter','mapping','conventions'])||input.schemaVersion!==SHAPE_VERSION)throw Error('Unsupported CSV format definition.');
 const signature=shape(input);
 if(!exactKeys(input.mapping,FIELD_DEFS.map(f=>f.key)))throw Error('Invalid CSV format mapping.');
 const mapping={};
 for(const f of FIELD_DEFS){
  const item=input.mapping[f.key];
  if(!item||!exactKeys(item,['mode','column'])||!['column','fixed','calc','none','market'].includes(item.mode)||(item.mode==='market'&&!['fees','commissions'].includes(f.key))||
     (item.mode==='column'?!signature.headers.includes(item.column):Object.hasOwn(item,'column'))||
     (f.required&&item.mode==='none')||(item.mode==='calc'&&!f.calculate))
   throw Error('Invalid mapping for '+f.label+'.');
  if(f.key==='pointValue'&&input.mapping.gross?.mode==='calc'&&item.mode==='none')throw Error('Choose how to obtain the point value.');
  mapping[f.key]=item.mode==='column'?{mode:'column',column:item.column}:{mode:item.mode};
 }
 const c=input.conventions;
 if(!exactKeys(c,['decimal','dateFormat','costSign','zone'])||
    !['auto','dot','comma'].includes(c.decimal)||!['auto','dmy','mdy'].includes(c.dateFormat)||
    !['auto','positive','negative'].includes(c.costSign)||typeof c.zone!=='string'||c.zone.length>100)
  throw Error('Invalid CSV format conventions.');
 if(c.zone){try{new Intl.DateTimeFormat('en',{timeZone:c.zone});}catch{throw Error('Invalid source time zone.');}}
 return {schemaVersion:SHAPE_VERSION,...signature,mapping,conventions:{decimal:c.decimal,dateFormat:c.dateFormat,costSign:c.costSign,zone:c.zone}};
}
function createDefinition(table,mapping,settings){
 const f=sourceFormats(table,mapping,settings);
 const trusted=(result,resolved,prior)=>result.evidence||result.status==='ambiguous'?resolved:prior||'auto';
 return validateDefinition({
  schemaVersion:SHAPE_VERSION,...shape(table),
  mapping:Object.fromEntries(FIELD_DEFS.map(def=>{
   const m=def.key==='pointValue'&&mapping.gross?.mode!=='calc'?{mode:'none'}:mapping[def.key]??{mode:'none'};
   return [def.key,m.mode==='column'?{mode:'column',column:m.column}:{mode:m.mode}];
  })),
  conventions:{decimal:trusted(f.number,f.decimal,settings.decimal),dateFormat:trusted(f.date,f.dateFormat,settings.dateFormat),costSign:trusted(f.costs,f.costSign,settings.costSign),zone:(settings.zone||'').trim()}
 });
}
function matchingFormats(table,formats){
 let signature;try{signature=shape(table);}catch{return [];}
 return formats.filter(t=>{
  if(t.archived)return false;
  try{const d=validateDefinition(t.definition);return d.delimiter===signature.delimiter&&JSON.stringify(d.headers)===JSON.stringify(signature.headers);}catch{return false;}
 });
}
function templateMapping(definition){
 const d=validateDefinition(definition);
 return Object.fromEntries(Object.entries(d.mapping).map(([key,m])=>[key,m.mode==='fixed'?{mode:'fixed',value:''}:{...m}]));
}
function templateDifferences(table,mapping,settings,definition){
 if(!definition)return [];
 const f=sourceFormats(table,mapping,settings),c=definition.conventions;
 return [['Number format','decimal',f.number],['Date order','dateFormat',f.date],['Trading cost sign','costSign',f.costs]]
  .filter(([,key,result])=>c[key]!=='auto'&&result.evidence&&result.value!==c[key]).map(([label])=>label);
}
module.exports={validateDefinition,createDefinition,matchingFormats,templateMapping,templateDifferences};
