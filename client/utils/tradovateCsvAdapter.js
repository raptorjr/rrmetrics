// Tradovate Performance and Position History reports list each matched pair of
// fills as a buy and a sell, without a trade direction. Convert every row to the
// ordinary entry/exit columns, one output row per source row, so preview,
// server validation, history and folder import need no provider branch.
const normalize=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,'');
const SOURCE={
 instrument:['symbol','contract'],quantity:['qty','pairedqty'],buyPrice:['buyprice'],sellPrice:['sellprice'],
 pnl:['pnl','pl'],bought:['boughttimestamp'],sold:['soldtimestamp'],
};
const OPTIONAL={buyFill:['buyfillid'],sellFill:['sellfillid'],account:['account'],currency:['currency']};
// Deliberately specific names: they are shown in the mapping step and form the
// saved format's signature, which another broker's file must not match.
const COLUMN={instrument:'Contract',quantity:'Quantity',direction:'Side (from first fill)',entryTime:'Entry time (first fill)',exitTime:'Exit time (last fill)',
 entryPrice:'Entry price (first fill)',exitPrice:'Exit price (last fill)',gross:'Gross P/L (pnl)',tradeId:'Fill pair ID'};
const TRADOVATE_MAPPING={...Object.fromEntries(Object.entries(COLUMN).map(([key,column])=>[key,{mode:'column',column}])),
 net:{mode:'none'},totalCost:{mode:'none'},pointValue:{mode:'none'},notes:{mode:'none'},
 // The reports contain no costs. Ask for real rates; never assume zero.
 fees:{mode:'market'},commissions:{mode:'market'}};
// Always the same columns, so Performance and Position History fit one account.
const TRADOVATE_HEADERS=[...Object.values(COLUMN),'Account','Currency'];
function resolve(headers,names){
 const matches=headers.filter(h=>names.includes(normalize(h)));
 return matches.length===1?matches[0]:null;
}
function detectTradovate(headers){
 const found={};
 for(const [key,names] of Object.entries(SOURCE)){const header=resolve(headers,names);if(!header)return null;found[key]=header;}
 for(const [key,names] of Object.entries(OPTIONAL))found[key]=resolve(headers,names);
 return found;
}
const epoch=value=>/^\d{13}$/.test(value)?new Date(Number(value)).toISOString():value;
const DATE=/^(\d{1,4})([-/.])(\d{1,2})\2(\d{1,4})(.*)$/;
const CLOCK=/^(?:T|,?\s+)(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?\s*(AM|PM)?/i;
// Sortable text for one report's timestamps. Only the order of two values
// matters here; the shared date parser validates and converts them later.
function sortKey(value,order){
 const d=value.match(DATE),c=d&&d[5].match(CLOCK);
 if(!c)return null;
 const [y,m,day]=d[1].length===4?[d[1],d[3],d[4]]:order==='dmy'?[d[4],d[3],d[1]]:[d[4],d[1],d[3]];
 let hour=Number(c[1]);if(c[5])hour=hour%12+(c[5].toUpperCase()==='PM'?12:0);
 return [y,m,day,hour,c[2],c[3]??0].map(n=>String(n).padStart(4,'0')).join('')+(c[4]??'').padEnd(3,'0');
}
const compare=(a,b)=>a===null||b===null?null:a<b?-1:a>b?1:0;
function convertTradovate(table){
 const source=detectTradovate(table.headers);
 if(!source)return table;
 const get=(row,key)=>source[key]?String(row[source[key]]??'').trim():'';
 // Month first is the documented report format; a first part above 12 anywhere
 // proves that this file uses day first.
 const order=table.rows.some(row=>['bought','sold'].some(key=>{const d=get(row,key).match(DATE);return d&&d[1].length<=2&&Number(d[1])>12;}))?'dmy':'mdy';
 const rows=table.rows.map(row=>{
  const bought=epoch(get(row,'bought')),sold=epoch(get(row,'sold')),buyFill=get(row,'buyFill'),sellFill=get(row,'sellFill');
  let first=compare(sortKey(bought,order),sortKey(sold,order));
  // Both fills in the same second: fill IDs are issued in sequence.
  if(first===0&&/^\d+$/.test(buyFill)&&/^\d+$/.test(sellFill)){const a=BigInt(buyFill),b=BigInt(sellFill);first=a<b?-1:a>b?1:0;}
  const long=first===-1,known=long||first===1;
  return {
   [COLUMN.instrument]:get(row,'instrument'),[COLUMN.quantity]:get(row,'quantity'),
   // An undecidable order stays visible as a row error, never a guess.
   [COLUMN.direction]:known?(long?'Long':'Short'):'Unknown (buy and sell order)',
   [COLUMN.entryTime]:long||!known?bought:sold,[COLUMN.exitTime]:long||!known?sold:bought,
   [COLUMN.entryPrice]:get(row,long||!known?'buyPrice':'sellPrice'),[COLUMN.exitPrice]:get(row,long||!known?'sellPrice':'buyPrice'),
   [COLUMN.gross]:get(row,'pnl'),[COLUMN.tradeId]:buyFill&&sellFill?buyFill+'-'+sellFill:'',
   Account:get(row,'account'),Currency:get(row,'currency'),
  };
 });
 return {...table,headers:[...TRADOVATE_HEADERS],rows,report:'tradovate'};
}
module.exports={TRADOVATE_HEADERS,detectTradovate,convertTradovate,TRADOVATE_MAPPING};
