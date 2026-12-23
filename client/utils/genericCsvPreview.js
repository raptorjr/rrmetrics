// Read-only completed-trade mapping. Deliberately no journal, storage or network API.
const FIELD_DEFS=[
 {key:'instrument',label:'Instrument',required:true,aliases:['instrument','symbol','ticker','contract','contractname','asset','product']},
 {key:'entryTime',label:'Entry time',required:true,aliases:['entrytime','entertime','opentime','entrydate','enteredat','opendatetime','open date','entry date']},
 {key:'exitTime',label:'Exit time',required:true,aliases:['exittime','closetime','exitdate','exitedat','closedatetime','close date','exit date']},
 {key:'entryPrice',label:'Entry price',required:true,aliases:['entryprice','enterprice','openprice','avgentryprice']},
 {key:'exitPrice',label:'Exit price',required:true,aliases:['exitprice','closeprice','avgexitprice']},
 {key:'quantity',label:'Quantity',required:true,aliases:['quantity','qty','size','volume','contracts','shares','lots']},
 {key:'direction',label:'Direction (entry side)',required:true,calculate:'From signed quantity',aliases:['direction','side','longshort','entryside','positiontype']},
 {key:'gross',label:'Gross P/L',calculate:'From prices and point value',aliases:['grosspl','grosspnl','grossprofit','grossprofitloss']},
 {key:'net',label:'Net P/L',aliases:['netpl','netpnl','netprofit','netprofitloss']},
 {key:'fees',label:'Fees (excluding commissions)',aliases:['exchangefees','otherfees','feesexcludingcommissions']},
 {key:'commissions',label:'Commissions',aliases:['commission','commissions','totalcommission','totalcommissions']},
 {key:'totalCost',label:'Total trading costs',calculate:'Gross P/L minus net P/L',aliases:['totaltradingcosts','totalcosts','tradingcost','tradingcosts','feesandcommissions']},
 {key:'pointValue',label:'Value per price point',aliases:['pointvalue','contractmultiplier','pricemultiplier']},
 {key:'tradeId',label:'Trade ID',aliases:['tradeid','positionid','closedtradeid']},
 {key:'notes',label:'Notes',aliases:['notes','comments','comment']},
];
const normalizeHeader=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,'');
function findHeader(headers,aliases){
 const matches=headers.filter(h=>aliases.some(a=>normalizeHeader(a)===normalizeHeader(h)));
 return matches.length===1?matches[0]:null;
}
const initialMapping=headers=>Object.fromEntries(FIELD_DEFS.map(f=>{
 const header=findHeader(headers,f.aliases);
 return [f.key,header?{mode:'column',column:header}:{mode:f.required?'unset':'none'}];
}));
function uniqueColumn(table,aliases){
 const col=findHeader(table.headers,aliases);
 if(!col)return {header:null,values:[]};
 return {header:col,values:[...new Set(table.rows.map(r=>r[col].trim()).filter(Boolean))]};
}
function parseGenericCsv(text){
 const Papa=require('papaparse');
 const {MAX_BYTES}=require('./csvImportSandbox');
 if(typeof text!=='string'||text.length>MAX_BYTES||text.includes('\0')||text.includes('\uFFFD'))throw Error('Choose a valid UTF-8 CSV file of at most 8 MB.');
 const result=Papa.parse(text.replace(/^\uFEFF/,''),{skipEmptyLines:'greedy',delimitersToGuess:[',',';','\t']});
 if(result.errors.length||![',',';','\t'].includes(result.meta.delimiter))throw Error('Could not read the CSV structure. Use comma, semicolon or tab-separated columns.');
 let [rawHeaders,...rawRows]=result.data;
 // Some platforms end every line with a separator: an unnamed, empty column.
 if(rawHeaders?.length>2&&!rawHeaders.at(-1).trim()&&rawRows.every(r=>r.length===rawHeaders.length-1||r.length===rawHeaders.length&&!r.at(-1).trim())){
  const width=rawHeaders.length-1;rawHeaders=rawHeaders.slice(0,width);rawRows=rawRows.map(r=>r.slice(0,width));
 }
 if(!rawHeaders||rawHeaders.length<2||rawHeaders.length>128||!rawRows.length||rawRows.length>50000)throw Error('Choose a file with 2–128 columns and 1–50,000 completed-trade rows.');
 const headers=rawHeaders.map(h=>h.trim());
 if(headers.some(h=>!h)||new Set(headers).size!==headers.length||rawRows.some(r=>r.length!==headers.length))throw Error('Check for duplicate or missing headers and rows with the wrong number of columns.');
 const {adapters}=require('./topstepCsvAdapter');
 if(adapters.some(a=>a.detect(headers)))throw Error('This is a recognized TopstepX export. Use the TopstepX account tile instead.');
 const {convertReport}=require('./csvProviders');
 return convertReport({headers,rows:rawRows.map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]]))),delimiter:result.meta.delimiter});
}
// A recognized report knows what its columns mean; others are matched by name.
function suggestedMapping(table){
 if(table.report)return structuredClone(require('./csvProviders').REPORTS[table.report].mapping);
 return initialMapping(table.headers);
}
async function inspectGenericFile(file){
 const {MAX_BYTES}=require('./csvImportSandbox');
 if(!file?.name?.toLowerCase().endsWith('.csv')||file.size>MAX_BYTES)throw Error('Choose a CSV file of at most 8 MB.');
 const bytes=await file.arrayBuffer();
 if(bytes.byteLength>MAX_BYTES)throw Error('Choose a CSV file of at most 8 MB.');
 let text;
 try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
 catch{throw Error('This file is not valid UTF-8. Export or save it as UTF-8 CSV and try again.');}
 return parseGenericCsv(text);
}
function columnHints(table){
 const accounts=uniqueColumn(table,['account','accountname','accountid','brokeraccount','sourceaccount']);
 const currencies=uniqueColumn(table,['currency','currencycode','pnlcurrency','profitcurrency']);
 return {account:accounts.values.length===1?accounts.values[0]:'',multipleAccounts:accounts.values.length>1,
  currency:currencies.values.length===1?currencies.values[0].toUpperCase():'',multipleCurrencies:currencies.values.length>1};
}
// Only valid, consistently grouped thousands separators are removed. Test both
// conventions against the entire mapped source, never guess from the delimiter.
const NUMBER_PATTERNS={
 dot:/^(?:(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/,
 comma:/^(?:(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)(?:,\d+)?|,\d+)$/,
};
// Statement notation: one currency symbol, and one sign or accounting
// parentheses for a negative amount: $1.50, -$1.50, $-1.50, ($1.50), $(1.50).
const AMOUNT=/^(\()?\s*([+-])?\s*([$€£¥])?\s*(\()?\s*([+-])?\s*([\d.,]+)\s*([$€£¥])?\s*(\))?$/;
function amountParts(input){
 const m=String(input??'').trim().replace(/\u2212/g,'-').match(AMOUNT);
 if(!m)return null;
 const open=[m[1],m[4]].filter(Boolean).length,signs=[m[2],m[5]].filter(Boolean),symbols=[m[3],m[7]].filter(Boolean);
 if(open!==(m[8]?1:0)||open+signs.length>1||symbols.length>1)return null;
 return {digits:m[6],negative:open===1||signs[0]==='-',symbol:symbols[0]??null};
}
function numberCandidate(input,decimal){
 if(!String(input??'').trim())return null;
 const parts=amountParts(input);
 if(!parts||!NUMBER_PATTERNS[decimal]?.test(parts.digits))return undefined;
 const s=parts.digits,n=Number(decimal==='comma'?s.replace(/\./g,'').replace(',','.'):s.replace(/,/g,''));
 return Number.isFinite(n)?(parts.negative&&n?-n:n):undefined;
}
function numberValue(input,decimal='dot'){
 const n=numberCandidate(input,decimal);
 if(n===undefined)throw Error('Invalid number: '+String(input??'').trim().slice(0,60));
 return n;
}
// A fixed value is entered by the user, not read from the source. It is always
// ungrouped and can use either decimal separator, independent of the export.
function fixedNumberValue(input){
 const s=String(input??'').trim();
 if(!s)return null;
 if(!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(s))throw Error('Enter fixed numbers without thousands separators.');
 const n=Number(s.replace(',','.'));
 if(!Number.isFinite(n))throw Error('Invalid fixed number.');
 return n;
}
const NUMERIC_KEYS=['entryPrice','exitPrice','quantity','gross','net','fees','commissions','totalCost','pointValue'];
const COST_KEYS=['fees','commissions','totalCost'];
const dateParts=(y,m,d)=>{
 const date=new Date(Date.UTC(y,m-1,d));
 return y>=1000&&date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===d?date.toISOString().slice(0,10):null;
};
const TIMESTAMP_PATTERN=/^(\d{4}-\d{2}-\d{2}|(?:\d{1,2}\/\d{1,2}\/\d{4}|\d{1,2}\.\d{1,2}\.\d{4}))(?:T|,?\s+)(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?\s*(AM|PM)?\s*(Z|[+-]\d{2}:?\d{2})?$/i;
// 24-hour value of a matched time, or NaN when it is not a valid clock time.
const clockHour=m=>{const h=Number(m[2]);return !m[6]?(h<24?h:NaN):h<1||h>12?NaN:h%12+(m[6].toUpperCase()==='PM'?12:0);};
function dateCandidates(input){
 const s=String(input??'').trim();
 const parts=s.match(/^(\d{1,2})([/.])(\d{1,2})\2(\d{4})(?:T|,?\s)/);
 if(!parts)return null;
 const a=Number(parts[1]),b=Number(parts[3]),y=Number(parts[4]);
 return {dmy:dateParts(y,b,a),mdy:dateParts(y,a,b)};
}
function* valuesFor(table,mapping,keys,includeFixed=false){
 const columns=[...new Set(keys.filter(key=>mapping[key]?.mode==='column').map(key=>mapping[key].column))];
 for(const row of table.rows)for(const col of columns){const value=String(row[col]??'').trim();if(value)yield value;}
 if(includeFixed)for(const key of keys)if(mapping[key]?.mode==='fixed'){
  const value=String(mapping[key].value??'').trim();if(value)yield value;
 }
}
function inferNumberFormat(table,mapping){
 let dotOnly=null,commaOnly=null,example=null;
 for(const source of valuesFor(table,mapping,NUMERIC_KEYS.filter(key=>key!=='pointValue'||mapping.gross?.mode==='calc'))){
  const dot=numberCandidate(source,'dot'),comma=numberCandidate(source,'comma');
  // Invalid under both conventions is a row validation error, not evidence.
  if(dot!==undefined&&comma===undefined)dotOnly??=source;
  if(comma!==undefined&&dot===undefined)commaOnly??=source;
  if(dot!==undefined&&comma!==undefined&&dot!==comma)example??={source,dot,comma};
 }
 if(dotOnly&&commaOnly)return {status:'conflict',examples:[dotOnly,commaOnly]};
 if(dotOnly||commaOnly)return {status:'resolved',value:dotOnly?'dot':'comma',evidence:true};
 return example?{status:'ambiguous',example}:{status:'resolved',value:'dot'};
}
function inferDateFormat(table,mapping){
 let dmyOnly=null,mdyOnly=null,example=null,sameDate=false,zoneExample=null;
 for(const source of valuesFor(table,mapping,['entryTime','exitTime'],true)){
  // Time zone is not inferred from locale or number/date convention.
  const match=source.match(TIMESTAMP_PATTERN);
  if(!match||Number.isNaN(clockHour(match))||Number(match[3])>59||Number(match[4]||0)>59)continue;
  if(!zoneExample&&!match[7])zoneExample=source;
  const c=dateCandidates(source);
  if(!c)continue;
  if(c.dmy&&!c.mdy)dmyOnly??=source;
  if(c.mdy&&!c.dmy)mdyOnly??=source;
  if(c.dmy&&c.mdy){if(c.dmy!==c.mdy)example??={source,...c};else sameDate=true;}
 }
 const format=dmyOnly&&mdyOnly?{status:'conflict',examples:[dmyOnly,mdyOnly]}:
  dmyOnly||mdyOnly?{status:'resolved',value:dmyOnly?'dmy':'mdy',evidence:true}:
  example?{status:'ambiguous',example}:{status:'resolved',value:sameDate?'dmy':'iso'};
 return {...format,zoneExample};
}
function inferCostSign(table,mapping,decimal){
 if(!decimal)return {status:'waiting'};
 let positive=null,negative=null;
 for(const source of valuesFor(table,mapping,COST_KEYS)){
  const n=numberCandidate(source,decimal);
  if(n>0)positive??=source;
  if(n<0)negative??=source;
 }
 if(positive&&negative)return {status:'ambiguous',example:{positive,negative}};
 return {status:'resolved',value:negative?'negative':'positive',evidence:!!(positive||negative)};
}
function resolveFormat(result,choice,allowed){
 if(result.status==='resolved')return result.value;
 if(result.status==='ambiguous'&&allowed.includes(choice))return choice;
 return null;
}
function sourceFormats(table,mapping,settings={}){
 const number=inferNumberFormat(table,mapping),date=inferDateFormat(table,mapping);
 const decimal=resolveFormat(number,settings.decimal,['dot','comma']);
 const dateFormat=resolveFormat(date,settings.dateFormat,['dmy','mdy']);
 const costs=inferCostSign(table,mapping,decimal);
 return {number,date,costs,decimal,dateFormat,costSign:resolveFormat(costs,settings.costSign,['positive','negative'])};
}
function dateParser({dateFormat='iso',zone=''}={}){
 let formatter=null;
 const dayOffsets=new Map();
 function parts(instant){
  const p=Object.fromEntries(formatter.formatToParts(new Date(instant)).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));
  return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);
 }
 return input=>{
  const s=String(input??'').trim();
  // Accept ISO dates or an explicitly chosen day/month or month/day layout.
  const m=s.match(TIMESTAMP_PATTERN);
  if(!m)throw Error('Use a date and time together, such as 2026-01-31 15:45:00 or 01/31/2026 3:45:00 PM.');
  let y,mo,d;
  if(/^\d{4}-/.test(m[1]))[y,mo,d]=m[1].split('-').map(Number);
  else{
   if(dateFormat!=='dmy'&&dateFormat!=='mdy')throw Error('Choose the source date format for day/month or month/day dates.');
   const [a,b,c]=m[1].split(/[/.]/).map(Number);
   [y,mo,d]=dateFormat==='dmy'?[c,b,a]:[c,a,b];
  }
  const h=clockHour(m),min=Number(m[3]),sec=Number(m[4]||0),ms=Number((m[5]||'').padEnd(3,'0'));
  const naive=Date.UTC(y,mo-1,d,h,min,sec,ms),check=new Date(naive);
  if(y<1000||check.getUTCFullYear()!==y||check.getUTCMonth()!==mo-1||check.getUTCDate()!==d||Number.isNaN(h)||min>59||sec>59)throw Error('Invalid calendar date or time.');
  const offset=m[7];
  if(offset){
   if(offset.toUpperCase()==='Z')return new Date(naive).toISOString();
   const clean=offset.replace(':',''),oh=Number(clean.slice(1,3)),om=Number(clean.slice(3));
   if(oh>14||om>59||(oh===14&&om!==0))throw Error('Invalid UTC offset.');
   const minutes=(oh*60+om)*(clean[0]==='-'?-1:1);
   return new Date(naive-minutes*60000).toISOString();
  }
  if(!zone.trim())throw Error('Choose the source time zone for timestamps without a UTC offset.');
  if(!formatter){
   try{formatter=new Intl.DateTimeFormat('en-GB',{timeZone:zone.trim(),hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});}
   catch{throw Error('Choose a valid source time zone, such as America/New_York or UTC.');}
  }
  const day=Date.UTC(y,mo-1,d);
  if(!dayOffsets.has(day)){
   const offsets=new Set();
   for(const hours of [-36,0,36]){
    const probe=day+hours*3600000;offsets.add(parts(probe)-probe);
   }
   dayOffsets.set(day,[...offsets]);
  }
  const candidates=dayOffsets.get(day).map(o=>naive-o).filter(t=>parts(t)===naive-ms);
  if(candidates.length!==1)throw Error('This local time is ambiguous or nonexistent because of a clock change. Use a timestamp with its UTC offset.');
  return new Date(candidates[0]).toISOString();
 };
}
function mappedValue(row,mapping,key){
 const m=mapping[key];
 if(m?.mode==='column')return String(row[m.column]??'').trim();
 if(m?.mode==='fixed')return String(m.value??'').trim();
 return '';
}
// Exact source instruments, not guessed futures roots. Values are positive
// round-trip charges in the account currency per completed contract/unit.
const marketRateKeys=mapping=>['fees','commissions'].filter(k=>mapping[k]?.mode==='market');
function discoverMarkets(table,mapping){
 return [...new Set(table.rows.map(row=>mappedValue(row,mapping,'instrument')).filter(Boolean))].sort();
}
function validateMarketRates(mapping,input){
 const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 if(!plain(input)||Object.keys(input).length>500)throw Error('Enter valid market rates (maximum 500 markets).');
 const keys=marketRateKeys(mapping),entries=[];
 for(const market of Object.keys(input).sort()){
  if(!market||market!==market.trim()||market.length>250||/[\x00-\x1f\x7f]/.test(market)||!plain(input[market]))throw Error('Invalid market rate instrument.');
  const values=input[market];
  if(Object.keys(values).some(k=>!keys.includes(k)))throw Error('Unexpected market rate component.');
  const pairs=[];
  for(const key of keys){
   if(!Object.hasOwn(values,key))continue;
   const raw=values[key];
   if(typeof raw!=='string'||raw.length>100)throw Error('Invalid market rate for '+market+'.');
   if(!raw.trim())continue;
   const n=fixedNumberValue(raw);
   if(n===null||n<0)throw Error('Market rates must be nonnegative for '+market+'.');
   pairs.push([key,raw.trim().replace(',','.')]);
  }
  if(pairs.length)entries.push([market,Object.fromEntries(pairs)]);
 }
 const result=Object.fromEntries(entries);
 if(JSON.stringify(result).length>65536)throw Error('Market rates exceed the storage limit.');
 return result;
}
function requireValue(value,label){if(value==null||value==='')throw Error(label+' is missing.');return value;}
const near=(a,b)=>Math.abs(a-b)<=Math.max(0.005,Math.max(Math.abs(a),Math.abs(b))*1e-10);
function previewGeneric(table,mapping,settings,collectTrade){
 const hints=columnHints(table);
 if(hints.multipleAccounts)throw Error('This file contains multiple source accounts. Export one account at a time.');
 if(hints.multipleCurrencies)throw Error('This file contains multiple currencies. Export a single currency at a time.');
 const account=String(settings.account??'').trim(),currency=String(settings.currency??'').trim().toUpperCase();
 if(!account||account.length>250||/[\x00-\x1f]/.test(account))throw Error('Enter a valid account name.');
 if(currency&&!/^[A-Z]{3}$/.test(currency))throw Error('Enter a three-letter currency code, or leave it unknown.');
 if(hints.currency&&currency&&hints.currency!==currency)throw Error('The selected currency differs from the file currency.');
 for(const def of FIELD_DEFS){
  if(def.key==='pointValue'&&mapping.gross?.mode!=='calc')continue;
  const m=mapping[def.key]??{mode:'none'};
  if(m.mode==='column'&&!table.headers.includes(m.column))throw Error(def.label+': select a column in this file.');
  if(m.mode==='fixed'&&!String(m.value??'').trim())throw Error(def.label+': enter a fixed value.');
  if(m.mode==='calc'&&!def.calculate)throw Error(def.label+': no calculation is available.');
  if(def.required&&!['column','fixed','calc'].includes(m.mode))throw Error(def.label+': choose how to obtain this field.');
 }
 const rates=validateMarketRates(mapping,settings.marketRates??{});
 const formats=sourceFormats(table,mapping,settings);
 if(formats.number.status==='conflict')throw Error('Mapped numbers use conflicting source formats. Correct the file or mappings before reviewing.');
 if(formats.date.status==='conflict')throw Error('Mapped dates use conflicting day/month and month/day formats. Correct the file or mappings before reviewing.');
 if(!formats.decimal)throw Error('Choose how to interpret the example number from the file.');
 if(!formats.dateFormat)throw Error('Choose how to interpret the example date from the file.');
 if(!formats.costSign)throw Error('Choose which trading cost sign represents a charge.');
 if(formats.date.zoneExample&&!String(settings.zone??'').trim())throw Error('Choose the source time zone for timestamps without a UTC offset.');
 const timestamp=dateParser({...settings,dateFormat:formats.dateFormat}),results=[],errors=[];
 let errorCount=0,validCount=0;
 const totals={gross:0,net:0,totalCost:0},known={gross:0,net:0,totalCost:0};
 for(const [i,row] of table.rows.entries()){
  try{
   const val=key=>mappedValue(row,mapping,key);
   const numeric=key=>{
    const value=val(key);
    if(mapping[key]?.mode==='fixed')return fixedNumberValue(value);
    const symbol=amountParts(value)?.symbol,expected={'€':'EUR','£':'GBP'}[symbol];
    if(expected&&currency&&currency!==expected)throw Error('The amount '+value.slice(0,60)+' is not in the account currency '+currency+'.');
    return numberValue(value,formats.decimal);
   };
   const instrument=requireValue(val('instrument'),'Instrument');
   const entryTime=timestamp(requireValue(val('entryTime'),'Entry time')),exitTime=timestamp(requireValue(val('exitTime'),'Exit time'));
   if(exitTime<entryTime)throw Error('Exit time precedes entry time.');
   const entryPrice=requireValue(numeric('entryPrice'),'Entry price'),exitPrice=requireValue(numeric('exitPrice'),'Exit price');
   const rawQuantity=requireValue(numeric('quantity'),'Quantity'),quantity=Math.abs(rawQuantity);
   if(!quantity)throw Error('Quantity must not be zero.');
   let direction;
   if(mapping.direction?.mode==='calc')direction=rawQuantity<0?'Short':'Long';
   else{
    const side=val('direction').toLowerCase();
    if(['long','buy','b','l'].includes(side))direction='Long';
    else if(['short','sell','s'].includes(side))direction='Short';
    else throw Error('Direction must identify Long/Buy or Short/Sell.');
    if(rawQuantity<0&&direction==='Long')throw Error('Negative quantity conflicts with Long direction.');
   }
   let gross=numeric('gross'),net=numeric('net');
   const cost=key=>{
    if(mapping[key]?.mode==='market'){
     const value=Object.hasOwn(rates,instrument)?rates[instrument][key]:undefined;
     if(value===undefined)throw Error('Enter a round-trip '+key+' rate for '+instrument+' (zero must be explicit).');
     const n=fixedNumberValue(value)*quantity;
     if(!Number.isFinite(n))throw Error('Calculated market costs exceed numeric limits.');
     return n;
    }
    const n=numeric(key);
    if(n==null)return null;
    const positive=mapping[key]?.mode==='column'&&formats.costSign==='negative'?-n:n;
    if(positive<0)throw Error('Trading cost sign disagrees with the selected cost convention.');
    return positive;
   };
   const fees=cost('fees'),commissions=cost('commissions');
   let totalCost=cost('totalCost');
   if(mapping.gross?.mode==='calc'){
    const point=requireValue(numeric('pointValue'),'Value per price point');
    if(point<=0)throw Error('Value per price point must be positive.');
    gross=(exitPrice-entryPrice)*quantity*(direction==='Long'?1:-1)*point;
   }
   if(mapping.totalCost?.mode==='calc'){
    if(gross==null||net==null)throw Error('Gross and net P/L are both needed to calculate total trading costs.');
    totalCost=gross-net;
    if(totalCost< -0.005)throw Error('Net P/L exceeds gross P/L; check the mappings.');
    totalCost=Math.max(0,totalCost);
   }
   if(fees!=null&&commissions!=null){
    if(totalCost!=null&&!near(totalCost,fees+commissions))throw Error('Total trading costs do not match fees plus commissions.');
    totalCost??=fees+commissions;
   }
   if(totalCost!=null&&((fees!=null&&fees-totalCost>0.005)||(commissions!=null&&commissions-totalCost>0.005)))throw Error('A cost component exceeds total costs.');
   if(gross!=null&&net!=null&&totalCost!=null&&!near(gross-net,totalCost))throw Error('Gross P/L, net P/L and trading costs disagree.');
   if(gross==null&&net!=null&&totalCost!=null)gross=net+totalCost;
   if(net==null&&gross!=null&&totalCost!=null)net=gross-totalCost;
   if([gross,net,totalCost].some(x=>x!=null&&!Number.isFinite(x)))throw Error('Calculated values exceed numeric limits.');
   const trade={row:i+2,instrument,entryTime,exitTime,entryPrice,exitPrice,quantity,direction,gross,net,fees,commissions,totalCost,tradeId:val('tradeId')||null,notes:val('notes')||null};
   if(collectTrade)collectTrade(trade);
   validCount++;
   for(const key of Object.keys(totals)){if(trade[key]!=null){known[key]++;totals[key]+=trade[key];}}
   if(results.length<10)results.push(trade);
  }catch(e){errorCount++;if(errors.length<8)errors.push({row:i+2,message:e.message});}
 }
 for(const key of Object.keys(totals))if(errorCount||known[key]!==validCount||!Number.isFinite(totals[key]))totals[key]=null;
 return {account,currency:currency||hints.currency||null,sourceRows:table.rows.length,validCount,errorCount,errors,results,totals,known};
}
module.exports={FIELD_DEFS,initialMapping,suggestedMapping,parseGenericCsv,inspectGenericFile,columnHints,numberCandidate,numberValue,fixedNumberValue,dateParser,sourceFormats,previewGeneric,marketRateKeys,discoverMarkets,validateMarketRates};
