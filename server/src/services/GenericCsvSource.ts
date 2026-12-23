import {createHash} from 'node:crypto';

// Original-byte validation only; no account, journal or batch writes in this module.
const {parseGenericCsv,previewGeneric,validateMarketRates,marketRateKeys,discoverMarkets,columnHints}=require('../../../client/utils/genericCsvPreview.js');
const {validateDefinition,matchingFormats,templateMapping,templateDifferences}=require('../../../client/utils/genericCsvFormats.js');
const {MAX_BYTES}=require('../../../client/utils/csvImportSandbox.js') as {MAX_BYTES:number};
const sha=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
const hash=(v:unknown)=>sha(JSON.stringify(v));
const plain=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const near=(a:number,b:number)=>Math.abs(a-b)<=Math.max(0.005,Math.max(Math.abs(a),Math.abs(b))*1e-10);
type Trade={row:number;instrument:string;entryTime:string;exitTime:string;entryPrice:number;exitPrice:number;quantity:number;direction:'Long'|'Short';gross:number|null;net:number|null;fees:number|null;commissions:number|null;totalCost:number|null;tradeId:string|null;notes:string|null};
export type CompleteGenericTrade=Omit<Trade,'gross'|'net'|'fees'|'commissions'|'totalCost'>&{gross:number;net:number;fees:number;commissions:number;totalCost:number;currency:string};

export function completeGenericTrade(trade:Trade,currency:string):CompleteGenericTrade{
 let {gross,net,fees,commissions,totalCost}=trade;
 if(totalCost===null&&gross!==null&&net!==null)totalCost=gross-net;
 if(totalCost===null&&fees!==null&&commissions!==null)totalCost=fees+commissions;
 if(totalCost!==null&&totalCost>=0){
  // Zero is proven by the total and nonnegative cost components, not assumed.
  if(totalCost===0){fees??=0;commissions??=0;}
  if(fees===null&&commissions!==null)fees=totalCost-commissions;
  if(commissions===null&&fees!==null)commissions=totalCost-fees;
  if(gross===null&&net!==null)gross=net+totalCost;
  if(net===null&&gross!==null)net=gross-totalCost;
 }
 if(gross===null||net===null||fees===null||commissions===null||totalCost===null)
  throw Error('Gross and net P/L, fees and commissions must be known or derivable. Map missing costs or enter explicitly known values.');
 if(![gross,net,fees,commissions,totalCost].every(Number.isFinite)||fees<0||commissions<0||totalCost<0||
    !near(totalCost,fees+commissions)||!near(gross-net,totalCost))
  throw Error('P/L and trading cost components disagree.');
 return {...trade,gross,net,fees,commissions,totalCost,currency};
}
export const genericMappingDigest=(definition:any,fixed:Record<string,unknown>,currency:string,rates:unknown={})=>{
 const legacy=[definition,Object.entries(fixed).sort(),currency];
 return hash(marketRateKeys(definition.mapping).length?[...legacy,validateMarketRates(definition.mapping,rates)]:legacy);
};
export function normalizeGenericFile(file:unknown,config:unknown){
 if(!plain(file)||typeof file.name!=='string'||file.name.length>4096||
    typeof file.base64!=='string'||!file.base64.length||file.base64.length>4*Math.ceil(MAX_BYTES/3)||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(file.base64))throw Error('Choose one valid original CSV file (maximum 8 MB).');
 const filename=(file.name.split(/[\\/]/).pop()??'').replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,255);
 if(!filename||!filename.toLowerCase().endsWith('.csv'))throw Error('Choose a CSV file.');
 const bytes=Buffer.from(file.base64,'base64');
 if(!bytes.length||bytes.length>MAX_BYTES||bytes.toString('base64')!==file.base64)throw Error('Invalid or oversized original CSV bytes.');
 let text:string;
 try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw Error('This file is not valid UTF-8.');}
 if(!plain(config)||typeof config.account!=='string'||typeof config.currency!=='string'||!/^[A-Z]{3}$/.test(config.currency))
  throw Error('Confirm the account and its three-letter P/L currency before importing.');
 const currency=config.currency;
 const definition=validateDefinition(config.definition);
 const table=parseGenericCsv(text);
 if(!matchingFormats(table,[{definition,archived:false}]).length)throw Error('The source file headers or delimiter differ from the reviewed format.');
 const mapping=templateMapping(definition);
 const fixed=config.fixedValues??{};
 if(!plain(fixed)||Object.keys(fixed).some(key=>mapping[key]?.mode!=='fixed'))throw Error('Unexpected fixed mapping values.');
 for(const [key,item] of Object.entries(mapping as Record<string,{mode:string;value?:string}>)){
  if(item.mode!=='fixed')continue;
  const value=fixed[key];
  if(typeof value!=='string'||!value.trim()||value.length>10000||value.includes('\0'))throw Error('Provide each reviewed fixed mapping value.');
  item.value=value.trim();
 }
 const rates=validateMarketRates(mapping,config.marketRates??{});
 const usedRates=Object.fromEntries(discoverMarkets(table,mapping).filter((market:string)=>Object.hasOwn(rates,market)).map((market:string)=>[market,rates[market]]));
 const settings={account:config.account,currency,...definition.conventions,marketRates:rates};
 if(templateDifferences(table,mapping,settings,definition).length)throw Error('Source format evidence differs from the reviewed format. Review mapping and conventions again.');
 const records:{sourceRow:number;recordKey:string;detailsKey:string;payloadJson:string;payloadSha256:string}[]=[];
 const seenIds=new Map<string,string>(),seenDetails=new Map<string,boolean>();
 let normalizedBytes=0;
 const report=previewGeneric(table,mapping,settings,(raw:Trade)=>{
  const t=completeGenericTrade(raw,currency);
  if(t.instrument.length>250||(t.tradeId?.length??0)>250||(t.notes?.length??0)>10000)throw Error('Instrument, trade ID or notes exceed import limits.');
  const {row,...payload}=t;
  const detailsKey=hash([t.instrument,t.entryTime,t.exitTime,t.entryPrice,t.exitPrice,t.quantity,t.direction,t.gross,t.net,t.fees,t.commissions,t.totalCost,t.currency]);
  const recordKey=t.tradeId?'id:'+hash(t.tradeId):'details:'+detailsKey;
  const payloadJson=JSON.stringify(payload),payloadSha256=sha(payloadJson);
  normalizedBytes+=Buffer.byteLength(payloadJson);
  if(normalizedBytes>32*1024*1024)throw Error('Normalized evidence exceeds 32 MB. Split the CSV into smaller exports.');
  const old=seenIds.get(recordKey);
  if(t.tradeId&&old&&old!==payloadSha256)throw Error('Conflicting rows share the exported trade ID. Review the source export.');
  const prior=seenDetails.get(detailsKey);
  // Identical ID-less rows can be separate fills; the import asks for confirmation.
  if(prior!==undefined&&prior!==!!t.tradeId)throw Error('Identical trade details appear both with and without an exported ID. Review the source export.');
  seenIds.set(recordKey,payloadSha256);
  seenDetails.set(detailsKey,!!t.tradeId);
  records.push({sourceRow:row,recordKey,detailsKey,payloadJson,payloadSha256});
 });
 if(report.errorCount||records.length!==report.sourceRows)
  throw Error('Row '+(report.errors[0]?.row??'?')+': '+(report.errors[0]?.message??'Incomplete source validation.')+' No trades saved.');
 return {reportType:(table.report??null) as string|null,distinctRows:table.distinctRows===true,filename,byteCount:bytes.length,contentSha256:sha(bytes),sourceRows:records.length,
  sourceAccountName:(columnHints(table).account as string)||null,normalizedSha256:hash(records.map(r=>[r.sourceRow,r.payloadSha256])),
  mappingSha256:genericMappingDigest(definition,fixed,currency,usedRates),records,report,definition};
}
