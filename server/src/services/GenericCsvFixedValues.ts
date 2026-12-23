// Validation for explicit account defaults. No economic inference or historical edits.
const {FIELD_DEFS,fixedNumberValue,dateParser}=require('../../../client/utils/genericCsvPreview.js');
const numberKeys=new Set(['entryPrice','exitPrice','quantity','gross','net','fees','commissions','totalCost','pointValue']);
const costKeys=new Set(['fees','commissions','totalCost']);
type FixedValues=Record<string,string>;
const plain=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export function validateFixedValues(definition:any,input:unknown,complete=false):FixedValues{
 if(!plain(input))throw Error('Enter valid fixed mapping values.');
 const fixed=FIELD_DEFS.filter((f:any)=>definition.mapping[f.key]?.mode==='fixed') as {key:string;label:string}[];
 if(Object.keys(input).some(key=>!fixed.some(f=>f.key===key)))throw Error('Unexpected fixed mapping values.');
 const result:FixedValues={};
 for(const {key,label} of fixed){
  const raw=input[key];
  if(raw===undefined||raw===''){if(complete)throw Error('Provide each reviewed fixed mapping value.');continue;}
  if(typeof raw!=='string'||raw.length>10000||/[\x00-\x1f\x7f]/.test(raw))throw Error('Invalid fixed value for '+label+'.');
  const value=raw.trim();
  if(!value){if(complete)throw Error('Provide each reviewed fixed mapping value.');continue;}
  if(numberKeys.has(key)){
   const n=fixedNumberValue(value);
   if(n===null||costKeys.has(key)&&n<0||key==='pointValue'&&n<=0||key==='quantity'&&n===0)throw Error('Invalid fixed number for '+label+'.');
  }else if(key==='direction'&&!['long','buy','b','l','short','sell','s'].includes(value.toLowerCase()))throw Error('Direction must identify Long/Buy or Short/Sell.');
  else if(['entryTime','exitTime'].includes(key))dateParser(definition.conventions)(value);
  else if(['instrument','tradeId'].includes(key)&&value.length>250)throw Error(label+' exceeds the import limit.');
  result[key]=value;
 }
 if(JSON.stringify(result).length>65536)throw Error('Fixed mapping values exceed the storage limit.');
 return result;
}
export function storedFixedValues(definition:any,json:string){
 try{return validateFixedValues(definition,JSON.parse(json));}catch{throw Error('Saved fixed mapping values are invalid. Review the account settings.');}
}
