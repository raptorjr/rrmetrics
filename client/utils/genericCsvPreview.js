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
 const [rawHeaders,...rawRows]=result.data;
 if(!rawHeaders||rawHeaders.length<2||rawHeaders.length>128||!rawRows.length||rawRows.length>50000)throw Error('Choose a file with 2–128 columns and 1–50,000 completed-trade rows.');
 const headers=rawHeaders.map(h=>h.trim());
 if(headers.some(h=>!h)||new Set(headers).size!==headers.length||rawRows.some(r=>r.length!==headers.length))throw Error('Check for duplicate or missing headers and rows with the wrong number of columns.');
 const {adapters}=require('./topstepCsvAdapter');
 if(adapters.some(a=>a.detect(headers)))throw Error('This is a recognized TopstepX export. Use the TopstepX account tile instead.');
 return {headers,rows:rawRows.map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]]))),delimiter:result.meta.delimiter};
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
function numberValue(input,decimal='dot'){
 const s=String(input??'').trim();
 if(!s)return null;
 // Do not silently strip grouping characters or misinterpret a decimal separator.
 const re=decimal==='comma'?/^[+-]?(?:\d+(?:,\d+)?|,\d+)$/ : /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
 const n=Number(decimal==='comma'?s.replace(',','.'):s);
 if(!re.test(s)||!Number.isFinite(n))throw Error('Invalid number: '+s.slice(0,60));
 return n;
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
  const m=s.match(/^(\d{4}-\d{2}-\d{2}|\d{1,2}[/.]\d{1,2}[/.]\d{4})[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i);
  if(!m)throw Error('Use a date and 24-hour time together, with seconds if available.');
  let y,mo,d;
  if(/^\d{4}-/.test(m[1]))[y,mo,d]=m[1].split('-').map(Number);
  else{
   if(dateFormat!=='dmy'&&dateFormat!=='mdy')throw Error('Choose the source date format for day/month or month/day dates.');
   const [a,b,c]=m[1].split(/[/.]/).map(Number);
   [y,mo,d]=dateFormat==='dmy'?[c,b,a]:[c,a,b];
  }
  const h=Number(m[2]),min=Number(m[3]),sec=Number(m[4]||0),ms=Number((m[5]||'').padEnd(3,'0'));
  const naive=Date.UTC(y,mo-1,d,h,min,sec,ms),check=new Date(naive);
  if(y<1000||check.getUTCFullYear()!==y||check.getUTCMonth()!==mo-1||check.getUTCDate()!==d||h>23||min>59||sec>59)throw Error('Invalid calendar date or time.');
  const offset=m[6];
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
function requireValue(value,label){if(value==null||value==='')throw Error(label+' is missing.');return value;}
const near=(a,b)=>Math.abs(a-b)<=Math.max(0.005,Math.max(Math.abs(a),Math.abs(b))*1e-10);
function previewGeneric(table,mapping,settings){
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
 const timestamp=dateParser(settings),results=[],errors=[];
 let errorCount=0,validCount=0;
 const totals={gross:0,net:0,totalCost:0},known={gross:0,net:0,totalCost:0};
 for(const [i,row] of table.rows.entries()){
  try{
   const val=key=>mappedValue(row,mapping,key);
   const numeric=key=>numberValue(val(key),settings.decimal);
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
    const n=numeric(key);
    if(n==null)return null;
    const positive=settings.costSign==='negative'?-n:n;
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
   validCount++;
   for(const key of Object.keys(totals)){if(trade[key]!=null){known[key]++;totals[key]+=trade[key];}}
   if(results.length<10)results.push(trade);
  }catch(e){errorCount++;if(errors.length<8)errors.push({row:i+2,message:e.message});}
 }
 for(const key of Object.keys(totals))if(errorCount||known[key]!==validCount||!Number.isFinite(totals[key]))totals[key]=null;
 return {account,currency:currency||hints.currency||null,sourceRows:table.rows.length,validCount,errorCount,errors,results,totals,known};
}
module.exports={FIELD_DEFS,initialMapping,parseGenericCsv,inspectGenericFile,columnHints,numberValue,dateParser,previewGeneric};
