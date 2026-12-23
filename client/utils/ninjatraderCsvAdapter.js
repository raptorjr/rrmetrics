// NinjaTrader 8: Trade Performance, Display "Trades", exported from the grid.
// One row per entry/exit pair. The export follows the computer's regional format
// and does not say whether Profit is before or after costs, so check the prices.
const {getPointValue,TICK_VALUES}=require('./tickValues');
const normalize=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,'');
const REQUIRED={number:'tradenumber',instrument:'instrument',position:'marketpos',quantity:'qty',entryPrice:'entryprice',exitPrice:'exitprice',entryTime:'entrytime',exitTime:'exittime',profit:'profit',commission:'commission'};
const FEES=['clearingfee','exchangefee','ipfee','nfafee'];
const COLUMN={instrument:'Contract',quantity:'Quantity',direction:'Market position',entryTime:'Entry time',exitTime:'Exit time',entryPrice:'Entry price',exitPrice:'Exit price',
 gross:'Profit before costs',net:'Profit after costs',fees:'Clearing, exchange, IP and NFA fees',commissions:'Commission'};
const NINJATRADER_HEADERS=[...Object.values(COLUMN),'Account','Currency'];
const NINJATRADER_MAPPING={...Object.fromEntries(Object.entries(COLUMN).map(([key,column])=>[key,{mode:'column',column}])),
 // Trade numbers restart in every report, so they cannot identify a trade.
 tradeId:{mode:'none'},totalCost:{mode:'none'},pointValue:{mode:'none'},notes:{mode:'none'}};
const MONTHS={JAN:'F',FEB:'G',MAR:'H',APR:'J',MAY:'K',JUN:'M',JUL:'N',AUG:'Q',SEP:'U',OCT:'V',NOV:'X',DEC:'Z'},CODES='FGHJKMNQUVXZ';
// "MES 12-26" and "MES DEC26" are the same contract; RR uses MESZ6 everywhere.
function contractCode(name){
 const s=String(name??'').trim(),m=s.match(/^(\S+)\s+(?:(\d{2})-(\d{2})|([A-Z]{3})\s?(\d{2}))$/i);
 const code=m&&(m[2]?CODES[Number(m[2])-1]:MONTHS[m[4].toUpperCase()]);
 return code?m[1].toUpperCase()+code+(m[3]??m[5])[1]:s;
}
const rootOf=code=>code.match(/^(.+?)[FGHJKMNQUVXZ]\d$/)?.[1]??null;
function detectNinjaTrader(headers){
 const byName=new Map();
 for(const h of headers){const key=normalize(h);if(byName.has(key))return null;byName.set(key,h);}
 const found={};
 for(const [key,name] of Object.entries(REQUIRED)){if(!byName.has(name))return null;found[key]=byName.get(name);}
 return {...found,account:byName.get('account')??null,cumulative:byName.get('cumnetprofit')??null,fees:FEES.filter(f=>byName.has(f)).map(f=>byName.get(f))};
}
const text=n=>String(Number(n.toFixed(8)));
function convertNinjaTrader(table){
 const source=detectNinjaTrader(table.headers);
 if(!source)return table;
 const {numberCandidate}=require('./genericCsvPreview');
 const get=(row,column)=>column?String(row[column]??'').trim():'';
 const money=[source.profit,source.commission,...source.fees],prices=[source.entryPrice,source.exitPrice];
 if(table.rows.some(row=>/[%]|\b(?:points?|ticks?|pips?)\b/i.test(get(row,source.profit))))throw Error('Profit in this file is not an amount of money. In NinjaTrader, set the display to Currency and export again.');
 // One regional format per file. "1,234" alone fits two; never guess between them.
 let decimal=null,ambiguous=false;
 for(const row of table.rows)for(const c of [...money,...prices,source.quantity,source.cumulative]){
  const value=get(row,c);if(!value)continue;
  const dot=numberCandidate(value,'dot'),comma=numberCandidate(value,'comma');
  const only=dot!==undefined&&comma===undefined?'dot':comma!==undefined&&dot===undefined?'comma':null;
  if(only&&decimal&&only!==decimal)throw Error('Numbers in this file use different decimal formats. Export it again from NinjaTrader.');
  decimal=only??decimal;ambiguous=ambiguous||dot!==undefined&&comma!==undefined&&dot!==comma;
 }
 if(!decimal&&ambiguous)throw Error('RR cannot tell whether numbers in this file use a decimal point or a decimal comma. Export a longer period.');
 const number=(row,c)=>{const n=numberCandidate(get(row,c),decimal??'dot');return n===undefined?null:n;};
 const rows=table.rows.map(row=>{
  const code=contractCode(get(row,source.instrument)),position=get(row,source.position).toLowerCase();
  const entry=number(row,prices[0]),exit=number(row,prices[1]),quantity=number(row,source.quantity),profit=number(row,source.profit);
  const commission=number(row,source.commission),parts=source.fees.map(c=>number(row,c)),fees=parts.some(n=>n===null)?null:parts.reduce((a,b)=>a+b,0);
  const complete=[entry,exit,quantity,profit,commission,fees].every(n=>n!==null)&&['long','short'].includes(position);
  const move=complete?(exit-entry)*quantity*(position==='long'?1:-1):null;
  return {row,code,entry,exit,quantity,profit,commission,fees,complete,move,cumulative:source.cumulative?number(row,source.cumulative):null};
 });
 // Some templates list costs as negative amounts.
 const costs=rows.flatMap(r=>[r.commission,r.fees]).filter(n=>n!==null);
 if(costs.some(n=>n<0)&&!costs.some(n=>n>0))for(const r of rows){if(r.commission!==null)r.commission=Math.abs(r.commission);if(r.fees!==null)r.fees=Math.abs(r.fees);}
 const included=profitBasis(rows);
 const seen=new Set(rows.map(r=>get(r.row,source.number))),symbols=new Set(table.rows.map(row=>get(row,source.profit).match(/[$€£]/)?.[0]).filter(Boolean));
 const currency=symbols.size===1?{'$':'USD','€':'EUR','£':'GBP'}[[...symbols][0]]:'';
 const noCosts=rows.every(r=>!r.commission&&!r.fees);
 const notes=[noCosts?'All costs in this file are 0. NinjaTrader records commission only when a commission template is set for the account.':
  'Profit in this file is '+(included==='none'?'before costs. RR subtracts them.':included==='all'?'already after costs.':'after commission, but before the other fees. RR subtracts those.'),
  ...(!source.fees.length?['This export has no clearing, exchange or NFA fee columns, so only commission is included. To include them, show those columns in NinjaTrader and export again.']:[])];
 const converted=rows.map(r=>{
  const deducted=included==='all'?(r.commission??0)+(r.fees??0):included==='commission'?r.commission??0:0,gross=r.profit===null?null:r.profit+deducted;
  const raw=(value,column)=>value===null?get(r.row,column):text(value);
  return {
   [COLUMN.instrument]:r.code,[COLUMN.quantity]:raw(r.quantity,source.quantity),[COLUMN.direction]:get(r.row,source.position),
   [COLUMN.entryTime]:get(r.row,source.entryTime),[COLUMN.exitTime]:get(r.row,source.exitTime),
   [COLUMN.entryPrice]:raw(r.entry,prices[0]),[COLUMN.exitPrice]:raw(r.exit,prices[1]),
   // Incomplete source values stay visible as row errors.
   [COLUMN.gross]:r.complete?text(gross):get(r.row,source.profit),[COLUMN.net]:r.complete?text(gross-r.commission-r.fees):'',
   [COLUMN.fees]:r.fees===null?'':text(r.fees),[COLUMN.commissions]:raw(r.commission,source.commission),
   Account:get(r.row,source.account),Currency:currency,
  };
 });
 // Columns and numbers are normalized, so regional settings do not split a format.
 return {...table,delimiter:',',headers:[...NINJATRADER_HEADERS],rows:converted,report:'ninjatrader',notes,
  // Every row has its own number in one report, so equal rows are separate trades.
  distinctRows:seen.size===rows.length&&!seen.has('')};
}
// Which costs has Profit already been reduced by: none, commission or all?
function profitBasis(rows){
 const usable=rows.filter(r=>r.complete&&(r.commission||r.fees));
 const taken={none:()=>0,commission:r=>r.commission,all:r=>r.commission+r.fees},names=Object.keys(taken);
 if(!usable.length)return 'all';
 let options=names;
 const narrow=(list,fits)=>{
  const left=options.filter(name=>list.every(r=>fits(r,taken[name])));
  if(left.length)options=left;
  return left.length>0;
 };
 // Known futures: the price move times the contract value is the profit before
 // costs. Allow for cents and for prices shown with fewer decimals.
 const known=usable.filter(r=>r.move===0||Object.hasOwn(TICK_VALUES,rootOf(r.code)??''));
 const value=r=>r.move===0?0:getPointValue(rootOf(r.code));
 if(known.length&&!narrow(known,(r,cost)=>Math.abs(r.profit+cost(r)-r.move*value(r))<=0.011+value(r)*r.quantity*1e-5))
  throw Error('Profit in this file does not match its prices. In NinjaTrader, set the display to Currency and export the Trades grid again.');
 // Other instruments: one contract value must explain every trade in a market.
 if(options.length>1)for(const code of new Set(usable.map(r=>r.code))){
  const list=usable.filter(r=>r.code===code&&r.move);
  if(list.length>1)narrow(list,(r,cost)=>{const each=(list[0].profit+cost(list[0]))/list[0].move;return each>0&&Math.abs(r.profit+cost(r)-r.move*each)<=0.011*(1+Math.abs(r.move/list[0].move));});
 }
 // A remaining tie makes no difference, or cannot be checked: NinjaTrader's
 // documented default is that Profit is already after costs.
 return options.includes('all')?'all':options.includes('none')?'none':'commission';
}
module.exports={NINJATRADER_HEADERS,NINJATRADER_MAPPING,detectNinjaTrader,convertNinjaTrader,contractCode};
