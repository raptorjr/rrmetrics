const test=require('node:test');
const assert=require('node:assert/strict');
const {parseGenericCsv,suggestedMapping,previewGeneric}=require('./genericCsvPreview');
const {createDefinition,matchingFormats}=require('./genericCsvFormats');
const {contractCode}=require('./ninjatraderCsvAdapter');
// Synthetic rows in the publicly documented Trades grid layout; no real export.
const head='Trade number,Instrument,Account,Strategy,Market pos.,Qty,Entry price,Exit price,Entry time,Exit time,Entry name,Exit name,Profit,Cum. net profit,Commission,Clearing Fee,Exchange Fee,IP Fee,NFA Fee,MAE,MFE,ETD,Bars,';
const base={n:1,i:'MES 12-26',a:'Sim101',pos:'Long',q:2,en:6000.25,ex:6001.25,et:'12/18/2026 9:30:00 AM',xt:'12/18/2026 9:31:00 AM',p:'$7.52',cum:'$7.52',c:'$1.24',cl:'$0.20',e:'$0.70',ip:'$0.30',nfa:'$0.04'};
const row=(o={},sep=',')=>{const r={...base,...o};return [r.n,r.i,r.a,'',r.pos,r.q,r.en,r.ex,r.et,r.xt,'Entry','Exit',r.p,r.cum,r.c,r.cl,r.e,r.ip,r.nfa,'$0.00','$5.00','$1.00',2,''].join(sep);};
const csv=(...rows)=>[head,...rows].join('\n')+'\n';
const settings={account:'F',currency:'USD',zone:'America/New_York',decimal:'dot',dateFormat:'auto',costSign:'auto'};
const preview=text=>{const table=parseGenericCsv(text);return {table,...previewGeneric(table,suggestedMapping(table),settings)};};
const money=r=>['gross','fees','commissions','net'].map(k=>Math.round(r[k]*100)/100);
test('contract names from both NinjaTrader versions become one standard code',()=>{
 for(const [name,code] of [['MES 12-26','MESZ6'],['MNQ DEC26','MNQZ6'],['mgc 02-27','MGCG7'],['6E MAR27','6EH7'],['AAPL','AAPL'],['EURUSD','EURUSD'],['ES 13-26','ES 13-26']])assert.equal(contractCode(name),code);
});
test('Profit after all costs, after commission only, and before costs give the same trade',()=>{
 for(const p of ['$7.52','$8.76','$10.00']){
  const r=preview(csv(row({p})));
  assert.equal(r.errorCount,0,JSON.stringify(r.errors));
  assert.deepEqual(money(r.results[0]),[10,1.24,1.24,7.52]);
  assert.equal(r.results[0].tradeId,null);
 }
 assert.match(preview(csv(row({p:'$10.00'}))).table.notes[0],/before costs/);
 assert.match(preview(csv(row())).table.notes[0],/already after costs/);
});
test('shorts, losses, breakeven and AM/PM are read',()=>{
 const r=preview(csv(row(),row({n:2,pos:'Short',q:1,en:6000,ex:6004,et:'12/18/2026 11:59:00 AM',xt:'12/18/2026 1:05:00 PM',p:'($21.24)',cum:'($13.72)',cl:'$0.00',e:'$0.00',ip:'$0.00',nfa:'$0.00'}),row({n:3,q:1,ex:6000.25,p:'-$2.48',c:'$1.24'})));
 assert.equal(r.errorCount,0,JSON.stringify(r.errors));
 assert.deepEqual([r.results[1].direction,...money(r.results[1])],['Short',-20,0,1.24,-21.24]);
 assert.equal(r.results[1].exitTime,'2026-12-18T18:05:00.000Z');
 assert.deepEqual(money(r.results[2]),[0,1.24,1.24,-2.48]);
});
test('European regional format reads the same trade and fits the same saved format',()=>{
 const european=[head.replaceAll(',',';'),row({et:'18.12.2026 09:30:00',xt:'18.12.2026 09:31:00',en:'6000,25',ex:'6001,25',p:'$7,52',cum:'$7,52',c:'$1,24',cl:'$0,20',e:'$0,70',ip:'$0,30',nfa:'$0,04'},';').replaceAll('.00;',',00;')].join('\n');
 const table=parseGenericCsv(european);
 const r=previewGeneric(table,suggestedMapping(table),settings);
 assert.equal(r.errorCount,0,JSON.stringify(r.errors));
 assert.deepEqual([r.results[0].entryPrice,...money(r.results[0])],[6000.25,10,1.24,1.24,7.52]);
 const us=parseGenericCsv(csv(row())),definition=createDefinition(us,suggestedMapping(us),settings);
 assert.equal(matchingFormats(table,[{definition,archived:false}]).length,1);
});
test('files that cannot be trusted are refused with a reason',()=>{
 assert.throws(()=>parseGenericCsv(csv(row({p:'4.00',c:'$1.24'}))),/does not match its prices/);
 assert.throws(()=>parseGenericCsv(csv(row({p:'0.02%'}))),/display to Currency/);
 assert.equal(preview(csv(row({p:''}))).results[0].gross,null);
 assert.match(preview(csv(row({p:'n/a'}))).errors[0].message,/Invalid number/);
 assert.match(preview(csv(row({pos:'Flat'}))).errors[0].message,/Direction/);
 assert.throws(()=>preview(csv(row(),row({n:2,a:'Other'}))),/multiple source accounts/);
});
test('missing fee columns and zero costs are stated, not hidden',()=>{
 const old='Trade number,Instrument,Account,Strategy,Market pos.,Qty,Entry price,Exit price,Entry time,Exit time,Entry name,Exit name,Profit,Cum. net profit,Commission,MAE,MFE,ETD,Bars\n'+
  '1,ES 12-26,Sim101,,Long,1,6000,6001,12/18/2026 9:30:00 AM,12/18/2026 9:31:00 AM,E,X,$45.82,$45.82,$4.18,$0.00,$0.00,$0.00,1';
 const r=preview(old);
 assert.deepEqual(money(r.results[0]),[50,0,4.18,45.82]);assert.match(r.table.notes[1],/no clearing, exchange or NFA fee columns/);
 const zero={c:'$0.00',cl:'$0.00',e:'$0.00',ip:'$0.00',nfa:'$0.00',p:'$10.00'};
 assert.match(preview(csv(row(zero))).table.notes[0],/All costs in this file are 0/);
});
test('an unknown market is checked against its own trades',()=>{
 const o={i:'NKD 03-27',q:1,cl:'$0.00',e:'$0.00',ip:'$0.00',nfa:'$0.00',c:'$4.00'};
 const gross=preview(csv(row({...o,en:50000,ex:50010,p:'$50.00'}),row({...o,n:2,en:50000,ex:50040,p:'$200.00'})));
 assert.deepEqual(gross.results.map(r=>r.net),[46,196]);
 const net=preview(csv(row({...o,en:50000,ex:50010,p:'$46.00'}),row({...o,n:2,en:50000,ex:50040,p:'$196.00'})));
 assert.deepEqual(net.results.map(r=>r.net),[46,196]);
});
test('the unnamed column is dropped only when it is empty',()=>{
 assert.deepEqual(parseGenericCsv('A,B,\n1,2,\n3,4,').headers,['A','B']);
 assert.throws(()=>parseGenericCsv('A,B,\n1,2,\n3,4,5'),/missing headers/);
});
