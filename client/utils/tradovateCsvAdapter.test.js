const test=require('node:test');
const assert=require('node:assert/strict');
const {parseGenericCsv,suggestedMapping,previewGeneric,columnHints}=require('./genericCsvPreview');
const {createDefinition,matchingFormats}=require('./genericCsvFormats');
// Synthetic rows in the publicly documented column layouts; no real export.
const headers='symbol,_priceFormat,_priceFormatType,_tickSize,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,duration';
const row=(o={})=>{const r={symbol:'MESZ6',buy:'101',sell:'102',qty:'1',bp:'6000.25',sp:'6001.25',pnl:'$5.00',bought:'12/18/2026 09:30:00',sold:'12/18/2026 09:31:00',...o};
 return [r.symbol,'-2','0','0.25',r.buy,r.sell,r.qty,r.bp,r.sp,r.pnl,r.bought,r.sold,'1min'].map(v=>'"'+v+'"').join(',');};
const csv=(...rows)=>[headers,...rows].join('\n');
const settings={account:'Fixture',currency:'USD',zone:'America/New_York',decimal:'auto',dateFormat:'auto',costSign:'auto',marketRates:{MESZ6:{fees:'0.74',commissions:'0.5'}}};
const preview=(text,extra={})=>{const table=parseGenericCsv(text);return previewGeneric(table,suggestedMapping(table),{...settings,...extra});};
test('Tradovate long and short rows get direction, entry, exit, gross P/L and market costs',()=>{
 const r=preview(csv(row(),row({buy:'104',sell:'103',qty:'2',bp:'6002',sp:'6000',pnl:'$(20.00)',bought:'12/18/2026 09:40:00',sold:'12/18/2026 09:35:00'})));
 assert.equal(r.errorCount,0);
 const [long,short]=r.results;
 assert.deepEqual([long.direction,long.entryPrice,long.exitPrice,long.gross,long.tradeId],['Long',6000.25,6001.25,5,'101-102']);
 assert.equal(long.entryTime,'2026-12-18T14:30:00.000Z');
 assert.deepEqual([short.direction,short.entryPrice,short.exitPrice,short.quantity,short.gross],['Short',6000,6002,2,-20]);
 assert.equal(short.entryTime,'2026-12-18T14:35:00.000Z');assert.equal(short.exitTime,'2026-12-18T14:40:00.000Z');
 assert.ok(Math.abs(short.fees-1.48)<1e-9&&short.commissions===1&&Math.abs(short.net+22.48)<1e-9);
});
test('Tradovate costs are never assumed to be zero',()=>{
 assert.match(preview(csv(row()),{marketRates:{}}).errors[0].message,/round-trip fees rate for MESZ6/);
});
test('same-second fills use fill order, and an unknown order is an error',()=>{
 const same={bought:'12/18/2026 09:30:00',sold:'12/18/2026 09:30:00'};
 assert.equal(preview(csv(row({...same,buy:'99999999999999999998',sell:'99999999999999999997'}))).results[0].direction,'Short');
 assert.match(preview(csv(row({...same,buy:'',sell:''}))).errors[0].message,/Direction must identify/);
 assert.match(preview(csv(row({...same,buy:'x1',sell:'x2'}))).errors[0].message,/Direction must identify/);
});
test('overnight, year-end, AM/PM, day-first and epoch timestamps keep the right order',()=>{
 const first=(bought,sold)=>preview(csv(row({bought,sold,buy:'1',sell:'2'}),row({bought:'12/18/2026 09:30:00',sold:'12/18/2026 09:31:00',buy:'3',sell:'4'}))).results[0];
 assert.equal(first('01/04/2027 00:10:00','12/31/2026 23:50:00').direction,'Short');
 assert.equal(first('12/18/2026 1:05:00 PM','12/18/2026 11:55:00 AM').direction,'Short');
 assert.equal(first('12/18/2026 12:05:00 AM','12/18/2026 1:00:00 AM').direction,'Long');
 const day=preview(csv(row({bought:'01/12/2026 10:00:00',sold:'30/11/2026 10:00:00'})));
 assert.equal(day.errorCount,0);assert.equal(day.results[0].direction,'Short');assert.equal(day.results[0].exitTime,'2026-12-01T15:00:00.000Z');
 const unix=preview(csv(row({bought:'1796000000000',sold:'1796003600000'})));
 assert.equal(unix.results[0].entryTime,new Date(1796000000000).toISOString());
 assert.equal(preview(csv(row({bought:'',sold:''}))).errorCount,1);
});
test('Position History layout keeps the contract, account and currency',()=>{
 const text='Position ID,Timestamp,Account,Contract,Product,Buy Fill ID,Sell Fill ID,Paired Qty,Buy Price,Sell Price,P/L,Currency,Bought Timestamp,Sold Timestamp\n'+
  '9,x,DEMO1,MESZ6,MES,101,102,1,"6,000.25","6,001.25",5.00,USD,12/18/2026 09:30:00,12/18/2026 09:31:00';
 const table=parseGenericCsv(text);
 assert.equal(table.report,'tradovate');
 assert.deepEqual(columnHints(table),{account:'DEMO1',currency:'USD',multipleAccounts:false,multipleCurrencies:false});
 assert.equal(preview(text).results[0].instrument,'MESZ6');
});
test('Tradovate format is reusable and other completed-trade files are untouched',()=>{
 const table=parseGenericCsv(csv(row())),definition=createDefinition(table,suggestedMapping(table),settings);
 assert.equal(matchingFormats(parseGenericCsv(csv(row({buy:'7',sell:'8'}))),[{definition,archived:false}]).length,1);
 const other=parseGenericCsv('Symbol,Qty,Buy Price,Sell Price\nMES,1,1,2');
 assert.equal(other.report,undefined);assert.deepEqual(other.headers,['Symbol','Qty','Buy Price','Sell Price']);
 assert.equal(suggestedMapping(other).instrument.column,'Symbol');
});
