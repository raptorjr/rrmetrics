const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseCsv,recognize,createStaging,createFolderScanner}=require('./csvImportSandbox');
const {adapters,analyze,timestamp,rootFor,costKey,discoverCostMarkets,configuredRate,reconcileTestPositions,inferCostRates,resolveCostRates}=require('./topstepCsvAdapter');
// Synthetic rows modeled after the documented export schema; no actual account data.
const th=['Id','ContractName','EnteredAt','ExitedAt','EntryPrice','ExitPrice','Fees','PnL','Size','Type','TradeDay','TradeDuration','Commissions'];
const oh=['Id','AccountName','ContractName','Status','Type','Size','Side','CreatedAt','TradeDay','FilledAt','CancelledAt','TriggeredAt','StopPrice','LimitPrice','ExecutePrice','TriggeredPrice','PositionDisposition','CreationDisposition','RejectionReason','ExchangeOrderId','PlatformOrderId'];
const t=n=>'12/10/2026 10:00:'+String(n).padStart(2,'0')+' +01:00';
const csv=(header,rows)=>'\uFEFF'+header.join(',')+'\r\n'+rows.map(r=>header.map(k=>'"'+String(r[k]??'').replaceAll('"','""')+'"').join(',')).join('\r\n');
const trade=(id,entry,exit,ep,xp,size,direction='Long')=>({Id:id,ContractName:'MGCG7',EnteredAt:t(entry),ExitedAt:t(exit),EntryPrice:ep,ExitPrice:xp,Fees:1.4*size,PnL:(xp-ep)*10*size*(direction==='Long'?1:-1),Size:size,Type:direction,Commissions:.5*size});
const order=(id,time,side,role,p,size,status='Filled')=>({Id:id,AccountName:'Test, "quoted" account',ContractName:'MGCG7',Status:status,Type:'Market',Size:size,Side:side,CreatedAt:t(time),FilledAt:status==='Filled'?t(time):'',ExecutePrice:status==='Filled'?p:'',PositionDisposition:role});
const account='Test, "quoted" account';
const config={tradesAccount:account,feeMode:'inclusive',costs:{[costKey(account,'MGC')]:{fee:'0.45',commission:'0.25'}}};
const tradeRows=[trade('t1',0,10,100,102,1),trade('t2',0,20,100,103,2),trade('t3',30,40,104,100,1,'Short')];
const orderRows=[order('o1',0,'Bid','Opening',100,3),order('o2',10,'Ask','Closing',102,1),order('o3',20,'Ask','Closing',103,2),order('o4',30,'Ask','Opening',104,1),order('o5',40,'Bid','Closing',100,1),order('o6',50,'Bid','Undetermined',0,1,'Cancelled')];
test('strict detection is based on schema, handles quoted fields and validates real offsets',()=>{
 assert.equal(parseCsv(csv(oh,orderRows)).rows[0].AccountName,config.tradesAccount);
 assert.equal(recognize(csv(th,tradeRows),adapters,config).format,'TopstepX Trades');
 assert.equal(recognize(csv(oh,orderRows),adapters,config).format,'TopstepX Orders');
 assert.throws(()=>recognize('a,b\n1,2',adapters,config),/Unrecognized/);
 assert.throws(()=>parseCsv('a,a\n1,2'),/headers/);
 assert.throws(()=>parseCsv('a,b\n1'),/wrong number/);
 assert.equal(timestamp(t(0)),Date.parse('2026-12-10T09:00:00Z'));
 assert.throws(()=>timestamp('02/30/2026 10:00:00 +01:00'),/Invalid/);
 assert.throws(()=>timestamp('12/10/2026 10:00:00'),/offset/);
 assert.equal(rootFor('MGCG7'),'MGC');assert.equal(rootFor('INVALID'),null);
});
test('two exports reconcile without adding their positions or P/L; costs are explicit',()=>{
 const s=createStaging();
 assert.equal(s.import(csv(th,tradeRows),'different-name.csv',adapters,config).added,3);
 assert.equal(s.import(csv(oh,orderRows),'anything.csv',adapters,config).added,6);
 const [r]=analyze(s.snapshot().records,config);
 assert.equal(r.match.exact,true);assert.equal(r.match.matched,5);
 assert.equal(r.trades.completed.length,2);assert.equal(r.orders.completed.length,2);
 assert.equal(r.trades.gross,120);assert.equal(r.orders.gross,120);
 assert.equal(r.orders.filled,5);assert.equal(r.orders.rows,6);
 assert.equal(r.trades.net,114.4);assert.equal(r.orders.net,114.4);
 assert.equal(r.orders.fees,3.6);assert.equal(r.orders.commissions,2);assert.equal(r.orders.cost,5.6);
 const [unknown]=analyze(s.snapshot().records,{});
 assert.equal(unknown.trades.net,null);assert.equal(unknown.orders.net,null);
 assert.equal(analyze(s.snapshot().records,{feeMode:'separate'})[0].trades.net,112.4);
});
test('repeat and overlapping exports dedupe; malformed or changed records leave staging unchanged',()=>{
 const s=createStaging();
 assert.equal(s.import(csv(th,tradeRows),'a.csv',adapters,config).added,3);
 assert.equal(s.import(csv(th,tradeRows.slice(1)),'b.csv',adapters,config).duplicates,2);
 assert.equal(s.import(csv(th,[tradeRows[0],{...tradeRows[1],PnL:'invalid'}]),'c.csv',adapters,config).status,'Needs review');
 assert.equal(s.import(csv(th,[trade('new',45,50,100,101,1),{...tradeRows[0],PnL:999}]),'d.csv',adapters,config).status,'Needs review');
 assert.equal(s.snapshot().records.length,3);
 assert.equal(s.import(csv(th,tradeRows),'other-account.csv',adapters,{}).status,'Awaiting account');
 assert.equal(s.snapshot().records.length,3);
 s.clear();assert.equal(s.snapshot().records.length,0);assert.equal(s.snapshot().history.length,0);
});
test('unknown instrument costs and ambiguous or unmatched execution history are not invented',()=>{
 const s=createStaging();
 s.import(csv(oh,[orderRows[1],orderRows[2]]),'close.csv',adapters,config);
 const [r]=analyze(s.snapshot().records,config);assert.match(r.orders.warning,/unmatched/);assert.equal(r.orders.completed.length,0);
 s.clear();
 s.import(csv(oh,orderRows.slice(0,3).map(x=>({...x,ContractName:'UNKNOWN'}))),'unknown.csv',adapters,config);
 assert.equal(analyze(s.snapshot().records,config)[0].orders.gross,null);
 s.clear();
 s.import(csv(oh,[orderRows[0],{...orderRows[1],FilledAt:t(0)}]),'ambiguous.csv',adapters,config);
 const ambiguous=analyze(s.snapshot().records,config)[0].orders;
 assert.match(ambiguous.warning,/Ambiguous/);assert.equal(ambiguous.warningAt,timestamp(t(0)));
});
test('folder scanner waits for stable files, detects changes, skips temporary and nested entries and never writes',async()=>{
 let file={size:4,lastModified:1,text:async()=> 'test'};
 const handle={kind:'file',getFile:async()=>file},directory={async *entries(){yield ['test.csv',handle];yield ['~temporary.csv',handle];yield ['ignore.txt',handle];yield ['nested',{kind:'directory'}];}};
 const seen=[],scanner=createFolderScanner({read:f=>f.text(),accept:(...args)=>seen.push(args)});
 await scanner.scan(directory);assert.equal(seen.length,0);
 file={...file,lastModified:2};await scanner.scan(directory);assert.equal(seen.length,0);
 await scanner.scan(directory);assert.deepEqual(seen,[['test.csv','test']]);
 await scanner.scan(directory);assert.equal(seen.length,1);
 scanner.reset();await scanner.scan(directory);await scanner.scan(directory);assert.equal(seen.length,2);
});
test('folder scanner discards a file changed during read or reset',async()=>{
 let file={size:4,lastModified:1,text:async()=> 'test'},changed=true;
 const directory={async *entries(){yield ['a.csv',{kind:'file',getFile:async()=>file}];}};
 const seen=[],scanner=createFolderScanner({read:async f=>{if(changed){changed=false;file={...file,lastModified:2};}return f.text();},accept:(...args)=>seen.push(args)});
 await scanner.scan(directory);await scanner.scan(directory);assert.equal(seen.length,0);
 await scanner.scan(directory);await scanner.scan(directory);assert.equal(seen.length,1);
});

test('CSV import UI renders all timestamps through shared display helpers',()=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../components/settings/CsvSandbox.jsx'),'utf8');
 assert.doesNotMatch(source,/\.toLocale(?:DateString|TimeString|String)\(\)/);
 // Browser import now exposes no scan timestamp; journal timestamps still use shared helpers.
 assert.doesNotMatch(source,/Last browser check|Last backend check/);
 for(const instant of ['p.exitTime','h.at','v.warningAt'])assert.ok(source.includes('formatDateTimeEST('+instant+')'));
});

test('market cost settings follow discovered account and instrument scopes only',()=>{
 const s=createStaging();
 assert.deepEqual(discoverCostMarkets([]),[]);
 s.import(csv(th,tradeRows),'trades.csv',adapters,config);
 assert.deepEqual(discoverCostMarkets(s.snapshot().records),[{key:costKey(account,'MGC'),account,market:'MGC',contracts:['MGCG7'],hasOrders:false}]);
 s.import(csv(oh,[...orderRows,...orderRows.map(r=>({...r,AccountName:'Another account',ContractName:'MGCJ7'})),...orderRows.map(r=>({...r,ContractName:'MGCJ7',Id:r.Id+'j'})),...orderRows.map(r=>({...r,ContractName:'UNKNOWN',Id:r.Id+'u'}))]),'orders.csv',adapters,config);
 const markets=discoverCostMarkets(s.snapshot().records);
 assert.equal(markets.length,3);
 const own=markets.find(m=>m.key===costKey(account,'MGC'));
 assert.deepEqual(own.contracts,['MGCG7','MGCJ7']);assert.equal(own.hasOrders,true);
 assert.equal(markets.find(m=>m.account==='Another account').market,'MGC');
 const results=analyze(s.snapshot().records,config);
 assert.equal(results.find(r=>r.account==='Another account').orders.cost,null);
 assert.equal(results.find(r=>r.contract==='UNKNOWN').orders.gross,null);
 assert.equal(results.find(r=>r.account===account&&r.contract==='MGCJ7').orders.cost,5.6);
});
test('each missing cost remains unknown, explicit zero is valid, actual Trades costs unchanged',()=>{
 const s=createStaging();s.import(csv(th,tradeRows),'trades.csv',adapters,config);s.import(csv(oh,orderRows),'orders.csv',adapters,config);
 const key=costKey(account,'MGC'),records=s.snapshot().records;
 const result=rate=>analyze(records,{...config,costs:{[key]:rate}})[0];
 let r=result({fee:'0.45',commission:''});
 assert.equal(r.orders.fees,3.6);assert.equal(r.orders.commissions,null);assert.equal(r.orders.net,null);
 r=result({fee:'0',commission:'0'});assert.equal(r.orders.cost,0);assert.equal(r.orders.net,120);assert.equal(r.trades.net,114.4);
 for(const invalid of ['',null,undefined,'-1','abc','Infinity','0x10'])assert.equal(configuredRate(invalid),null);
});

test('selecting the account retries only monitored files awaiting that setting',async()=>{
 const store=createStaging(),files=[['trades.csv',csv(th,tradeRows)],['orders.csv',csv(oh,orderRows)],['invalid.csv','a,b\n1,2']];
 let settings={};const reads=[];
 const directory={async *entries(){for(const [name,content] of files)yield [name,{kind:'file',getFile:async()=>({name,size:content.length,lastModified:1,text:async()=>content})}];}};
 const scanner=createFolderScanner({read:async f=>{reads.push(f.name);return f.text();},accept:(name,content)=>store.import(content,name,adapters,settings)});
 await scanner.scan(directory);await scanner.scan(directory);
 assert.equal(store.snapshot().records.length,6);
 assert.equal(store.snapshot().history.find(h=>h.name==='trades.csv').status,'Awaiting account');
 assert.equal(store.snapshot().history.find(h=>h.name==='invalid.csv').status,'Needs review');
 await scanner.scan(directory);assert.equal(reads.length,3);
 settings=config;scanner.retryWaiting('account-required');await scanner.scan(directory);
 assert.deepEqual(reads,['trades.csv','orders.csv','invalid.csv','trades.csv']);
 assert.equal(store.snapshot().records.length,9);assert.equal(store.snapshot().history[0].status,'Imported');
 assert.equal(analyze(store.snapshot().records,settings)[0].match.exact,true);
 await scanner.scan(directory);assert.equal(reads.length,4);
});

test('mixed-format journal uses disjoint positions and exact matches once',()=>{
 const s=createStaging();
 s.import(csv(th,tradeRows.slice(0,2)),'first-period.csv',adapters,config);
 s.import(csv(oh,orderRows.slice(3,5)),'second-period.csv',adapters,config);
 let r=reconcileTestPositions(s.snapshot().records,config);
 assert.equal(r.positions.length,2);assert.deepEqual(r.positions.map(p=>p.source),['Trades','Orders']);
 assert.deepEqual(r.positions.map(p=>p.gross),[80,40]);
 const ids=r.positions.map(p=>p.executionKey);
 s.import(csv(oh,orderRows),'overlap.csv',adapters,config);
 r=reconcileTestPositions(s.snapshot().records,config);
 assert.equal(r.positions.length,2);assert.deepEqual(r.positions.map(p=>p.source),['Both','Orders']);
 assert.deepEqual(r.positions.map(p=>p.executionKey),ids);
 assert.equal(r.positions[0].fees+r.positions[0].commissions,r.positions[0].cost);
 assert.ok(Math.abs(r.positions.reduce((sum,p)=>sum+p.net,0)-114.4)<1e-8);
});
test('conflicting overlapping positions and unknown costs are not published',()=>{
 const s=createStaging();
 s.import(csv(th,tradeRows.slice(0,2)),'trades.csv',adapters,config);
 s.import(csv(oh,[orderRows[0],{...orderRows[1],ExecutePrice:101},orderRows[2],...orderRows.slice(3,5)]),'orders.csv',adapters,config);
 const result=reconcileTestPositions(s.snapshot().records,config);
 assert.equal(result.positions.length,1);assert.equal(result.positions[0].source,'Orders');
 assert.ok(result.issues.some(i=>i.reason.includes('Conflicting overlapping')));
 assert.equal(reconcileTestPositions(s.snapshot().records,{}).positions.length,0);
});

test('reported Trades rates fill missing Orders settings without inventing variable rates',()=>{
 const s=createStaging();s.import(csv(th,tradeRows),'trades.csv',adapters,config);s.import(csv(oh,orderRows),'orders.csv',adapters,config);
 const records=s.snapshot().records,key=costKey(account,'MGC');
 let r=resolveCostRates(records,{feeMode:'inclusive'}).get(key);
 assert.equal(r.fee.value,0.45);assert.equal(r.commission.value,0.25);
 assert.equal(r.fee.source,'inferred');assert.equal(r.commission.source,'inferred');
 assert.equal(analyze(records,{feeMode:'inclusive'})[0].orders.net,114.4);
 r=resolveCostRates(records,{feeMode:'separate'}).get(key);
 assert.equal(r.fee.value,0.7);assert.equal(r.commission.value,0.25);
 r=resolveCostRates(records,{feeMode:'unknown'}).get(key);
 assert.equal(r.fee.value,null);assert.equal(r.commission.value,0.25);
 r=resolveCostRates(records,{feeMode:'inclusive',costs:{[key]:{fee:0}}}).get(key);
 assert.equal(r.fee.value,0);assert.equal(r.fee.source,'manual');assert.equal(r.commission.value,0.25);
 const variable=records.map(x=>x.id==='t1'?{...x,fees:x.fees+0.2}:x);
 r=resolveCostRates(variable,{feeMode:'inclusive'}).get(key);
 assert.equal(r.fee.value,null);assert.equal(r.evidence.variableFee,true);assert.equal(r.commission.value,0.25);
 const other=records.filter(x=>x.format==='TopstepX Orders').map(x=>({...x,account:'Other'}));
 r=resolveCostRates([...records,...other],{feeMode:'inclusive'}).get(costKey('Other','MGC'));
 assert.equal(r.fee.value,null);assert.equal(r.commission.value,null);
});

test('unresolved costs are grouped with a specific action, not repeated for each position',()=>{
 const s=createStaging();s.import(csv(th,tradeRows),'trades.csv',adapters,config);
 const result=reconcileTestPositions(s.snapshot().records,{});
 assert.equal(result.positions.length,0);
 assert.equal(result.issues.length,1);
 assert.equal(result.issues[0].reason,'Trades fee interpretation required');
 assert.equal(result.issues[0].count,2);
 assert.match(result.issues[0].action,/Trading cost settings/);
});
test('historical rate variation is not an issue for positions with reported costs',()=>{
 const s=createStaging();
 const historical=tradeRows.map((r,i)=>({...r,Fees:i===2?1.24:1.4*r.Size,Commissions:i===2?0:0.5*r.Size}));
 s.import(csv(th,historical),'historical.csv',adapters,config);
 s.import(csv(oh,orderRows),'orders.csv',adapters,config);
 const result=reconcileTestPositions(s.snapshot().records,{feeMode:'separate'});
 assert.equal(result.positions.length,2);
 assert.deepEqual(result.issues,[]);
 assert.deepEqual(result.positions.map(p=>[p.source,p.fees,p.commissions]),[['Both',4.2,1.5],['Both',1.24,0]]);
});
test('different coverage is not a reconciliation warning when periods are disjoint',()=>{
 const s=createStaging();
 s.import(csv(th,tradeRows.slice(0,2)),'trades.csv',adapters,config);
 s.import(csv(oh,orderRows.slice(3,5)),'orders.csv',adapters,config);
 const result=reconcileTestPositions(s.snapshot().records,config);
 assert.equal(result.positions.length,2);
 assert.deepEqual(result.issues,[]);
});

test('changing historical rates use consistent same-day evidence only, while manual overrides win',()=>{
 const s=createStaging();
 s.import(csv(th,[tradeRows[0]]),'trade.csv',adapters,config);
 s.import(csv(oh,orderRows.slice(3,5)),'orders.csv',adapters,config);
 const records=s.snapshot().records,reported=records.find(r=>r.format==='TopstepX Trades'),fills=records.filter(r=>r.format==='TopstepX Orders');
 const day=86400000;
 const shiftTrade=(r,days,id,fees,commissions)=>({...r,id,entryTime:r.entryTime+days*day,exitTime:r.exitTime+days*day,fees,commissions});
 const shiftOrders=(days)=>fills.map(r=>({...r,id:r.id+'-'+days,time:r.time+days*day,createdAt:r.createdAt+days*day}));
 const all=[reported,shiftTrade(reported,1,'later',1.6,0),...fills,...shiftOrders(1),...shiftOrders(2)];
 const settings={feeMode:'separate'};
 let result=reconcileTestPositions(all,settings);
 assert.deepEqual(result.positions.filter(p=>p.source==='Orders').map(p=>[p.fees,p.commissions,p.costSource]),[[1.4,0.5,'inferred'],[1.6,0,'inferred']]);
 assert.equal(result.issues.length,1);
 assert.equal(result.issues[0].reason,'Orders trading costs unavailable');
 assert.equal(result.issues[0].count,1);
 result=reconcileTestPositions(all,{...settings,costs:{[costKey(account,'MGC')]:{fee:0.9,commission:0.3}}});
 assert.deepEqual(result.positions.filter(p=>p.source==='Orders').map(p=>[p.fees,p.commissions,p.costSource]),[[1.8,0.6,'configured'],[1.8,0.6,'configured'],[1.8,0.6,'configured']]);
 assert.deepEqual(result.issues,[]);
 const extra=shiftTrade(reported,0,'inconsistent',1.8,0.5);
 extra.entryTime+=15000;extra.exitTime+=15000;
 result=reconcileTestPositions([...all,extra],settings);
 assert.equal(result.positions.filter(p=>p.source==='Orders').length,1);
 assert.equal(result.issues.find(i=>i.reason==='Orders trading costs unavailable').count,2);
});

test('overlapping exports advance working orders once and reject conflicting terminal states',()=>{
 const stage=createStaging();
 const add=row=>stage.import(csv(oh,[row]),'orders.csv',adapters,config);
 const working={...orderRows[0],Status:'Working',FilledAt:'',ExecutePrice:''};
 add(working);
 add(orderRows[0]);
 add(working);
 assert.equal(add({...working,Status:'Cancelled'}).status,'Needs review');
 assert.equal(stage.snapshot().records.length,1);
 assert.equal(stage.snapshot().records[0].status,'Filled');
});


test('original file bytes are staged only after successful recognition and retained across overlapping file versions',async()=>{
 const {readCsvFile}=require('./csvImportSandbox');
 const stage=createStaging(),source=csv(th,tradeRows);
 const raw=await readCsvFile(new File([source+'\r\n'],'history.csv'));
 assert.equal(Buffer.from(raw.base64,'base64').toString('utf8'),source+'\r\n');
 assert.equal(stage.import(raw.text,'waiting.csv',adapters,{},raw).status,'Awaiting account');
 assert.equal(stage.snapshot().files.length,0);
 assert.equal(stage.import(raw.text,'history.csv',adapters,config,raw).status,'Imported');
 assert.equal(stage.import(raw.text,'renamed.csv',adapters,config,raw).status,'Imported');
 assert.equal(stage.snapshot().files.length,1);
 const changed=await readCsvFile(new File([source],'history.csv'));
 assert.equal(stage.import(changed.text,'history.csv',adapters,config,changed).status,'Imported');
 assert.equal(stage.snapshot().files.length,2);
 const invalid=await readCsvFile(new File(['a,b\n1,2'],'bad.csv'));
 assert.equal(stage.import(invalid.text,'bad.csv',adapters,config,invalid).status,'Needs review');
 assert.equal(stage.snapshot().files.length,2);
 assert.equal(stage.snapshot().records.length,tradeRows.length);
 stage.clear();
 assert.equal(stage.snapshot().files.length,0);
});

test('supplemental staging fork preserves the original history, bytes and records until adopted',async()=>{
 const {readCsvFile}=require('./csvImportSandbox');
 const original=createStaging(),orders=await readCsvFile(new File([csv(oh,orderRows)],'orders.csv'));
 const trades=await readCsvFile(new File([csv(th,tradeRows)],'trades.csv'));
 assert.equal(original.import(orders.text,'orders.csv',adapters,config,orders).status,'Imported');
 original.reject('bad.csv','Invalid file');
 const before=original.snapshot(),candidate=original.fork();
 assert.deepEqual(candidate.snapshot(),before);
 assert.equal(candidate.import(trades.text,'trades.csv',adapters,config,trades).status,'Imported');
 assert.equal(candidate.snapshot().files.length,2);
 assert.equal(candidate.snapshot().records.length,orderRows.length+tradeRows.length);
 assert.deepEqual(original.snapshot(),before);
 assert.equal(candidate.import(trades.text,'renamed.csv',adapters,config,trades).status,'Imported');
 assert.equal(candidate.snapshot().files.length,2);
 candidate.clear();
 assert.deepEqual(original.snapshot(),before);
});
