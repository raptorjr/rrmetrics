import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import type { Env, AuthContext } from '../bindings';
import backtesting from '../routes/backtesting';
import { readReplayChartSettings, validateReplayChartSettings, patchOrderTicketPreferences } from '../db/replay-chart-settings';

test('replay chart preferences persist per profile, validate requests and survive schema initialization', async () => {
  const db = new Database(':memory:');
  try {
    db.pragma('foreign_keys = ON');
    const schema = fs.readFileSync(path.join(__dirname, '../db/schema.sql'), 'utf8');
    db.exec(schema);
    const insert = db.prepare('INSERT INTO profiles (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)');
    insert.run('desktop-profile', 'desktop@example.test', '', '2026-01-01');
    insert.run('other-profile', 'other@example.test', '', '2026-01-01');
    const app = (id: string) => {
      const a = new Hono<{ Bindings: Env; Variables: AuthContext }>();
      a.use('*', async (c, next) => { c.set('db', db); c.set('user', { id, email: id + '@example.test' }); await next(); });
      a.route('/', backtesting);
      return a;
    };
    const desktop = app('desktop-profile'), laptop = app('desktop-profile'), other = app('other-profile');
    const url = '/api/backtesting/chart-settings';
    const put = (a: typeof desktop, body: unknown) => a.request(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.deepEqual(await (await laptop.request(url)).json(), { settings: null });
    const saved = await put(desktop, { version: 1, labelUnits: ['ticks', 'currency'], userId: 'other-profile' });
    assert.equal(saved.status, 200);
    assert.deepEqual(await (await laptop.request(url)).json(), { settings: { version: 1, labelUnits: ['currency', 'ticks'] } });
    assert.equal(readReplayChartSettings(db, 'other-profile'), null);
    assert.equal((await put(other, { version: 1, labelUnits: ['points'] })).status, 200);
    for (const invalid of [null, { version: 2, labelUnits: ['ticks'] }, { version: 1, labelUnits: [] }, { version: 1, labelUnits: ['bad'] }, { version: 1, labelUnits: ['ticks','ticks'] }]) {
      assert.equal(validateReplayChartSettings(invalid), null);
      assert.equal((await put(desktop, invalid)).status, 400);
    }
    db.exec(schema);
    assert.deepEqual(readReplayChartSettings(db, 'desktop-profile'), { version: 1, labelUnits: ['currency', 'ticks'] });
    assert.deepEqual(readReplayChartSettings(db, 'other-profile'), { version: 1, labelUnits: ['points'] });
    const memory={rawPages:1,retainedResolution:'1m'};
    assert.equal((await put(desktop,{version:1,labelUnits:['currency'],memory})).status,200);
    assert.deepEqual(await (await laptop.request(url)).json(),{settings:{version:1,labelUnits:['currency'],memory}});
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks']})).status,200);
    assert.deepEqual(readReplayChartSettings(db,'desktop-profile'),{version:1,labelUnits:['ticks'],memory});
    assert.deepEqual(readReplayChartSettings(db,'other-profile'),{version:1,labelUnits:['points']});
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks'],tagSide:'left'})).status,200);
    assert.deepEqual(readReplayChartSettings(db,'desktop-profile'),{version:1,labelUnits:['ticks'],memory,tagSide:'left'});
    assert.equal((await put(desktop,{version:1,labelUnits:['points']})).status,200);
    assert.deepEqual(await (await laptop.request(url)).json(),{settings:{version:1,labelUnits:['points'],memory,tagSide:'left'}});
    assert.equal((await put(desktop,{version:1,labelUnits:['points'],tagSide:'right'})).status,200);
    assert.equal(readReplayChartSettings(db,'desktop-profile')?.tagSide,'right');
    for(const tagSide of ['center',null,1])assert.equal((await put(desktop,{version:1,labelUnits:['ticks'],tagSide})).status,400);
    assert.equal((await put(desktop,{version:1,labelUnits:['points'],showNavigation:false})).status,200);
    assert.equal(readReplayChartSettings(db,'desktop-profile')?.showNavigation,false);
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks']})).status,200);
    assert.equal(readReplayChartSettings(db,'desktop-profile')?.showNavigation,false);
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks'],showNavigation:true})).status,200);
    assert.equal(readReplayChartSettings(db,'desktop-profile')?.showNavigation,true);
    for(const showNavigation of ['false',null,0])assert.equal((await put(desktop,{version:1,labelUnits:['ticks'],showNavigation})).status,400);
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks'],phoneCandleChange:true})).status,200);
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks']})).status,200);
    assert.equal(readReplayChartSettings(db,'desktop-profile')?.phoneCandleChange,true,'a client that does not send it keeps it');
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks'],phoneCandleChange:false})).status,200);
    assert.equal(readReplayChartSettings(db,'desktop-profile')?.phoneCandleChange,false);
    for(const phoneCandleChange of ['true',null,1])assert.equal((await put(desktop,{version:1,labelUnits:['ticks'],phoneCandleChange})).status,400);
    const executionHistory={enabled:true,mode:'custom',count:17,connect:false,quantities:true};
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks'],executionHistory})).status,200);
    assert.deepEqual(readReplayChartSettings(db,'desktop-profile')?.executionHistory,executionHistory);
    assert.equal((await put(desktop,{version:1,labelUnits:['points']})).status,200);
    assert.deepEqual(readReplayChartSettings(db,'desktop-profile')?.executionHistory,executionHistory);
    assert.equal(readReplayChartSettings(db,'other-profile')?.executionHistory,undefined);
    for(const bad of [{failureTrailEncoding:'3639.0'},{...executionHistory,count:0},{...executionHistory,count:1.5},{...executionHistory,count:20001},{...executionHistory,mode:'invalid'},{...executionHistory,enabled:1},null])assert.equal((await put(desktop,{version:1,labelUnits:['ticks'],executionHistory:bad})).status,400);
    const practiceConfirmations={market:false,pending:true,modify:false,cancel:true,scale:true,breakeven:true,close:true};
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks'],practiceConfirmations})).status,200);
    assert.equal((await put(desktop,{version:1,labelUnits:['points']})).status,200);
    assert.deepEqual(readReplayChartSettings(db,'desktop-profile')?.practiceConfirmations,practiceConfirmations);
    assert.equal(readReplayChartSettings(db,'other-profile')?.practiceConfirmations,undefined);
    for(const bad of [null,{market:false},{...practiceConfirmations,close:0},{...practiceConfirmations,extra:false}])assert.equal((await put(desktop,{version:1,labelUnits:['ticks'],practiceConfirmations:bad})).status,400);
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks'],crosshairSync:'both'})).status,200);
    assert.equal((await put(desktop,{version:1,labelUnits:['points']})).status,200);
    assert.equal(readReplayChartSettings(db,'desktop-profile')?.crosshairSync,'both');
    assert.equal(readReplayChartSettings(db,'other-profile')?.crosshairSync,undefined);
    for(const invalid of [null,true,'price','invalid'])assert.equal((await put(desktop,{version:1,labelUnits:['ticks'],crosshairSync:invalid})).status,400);
    const ticketUrl='/api/backtesting/order-ticket-preferences';
    const ticketPut=(a:typeof desktop,body:unknown)=>a.request(ticketUrl,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.deepEqual(await (await laptop.request(ticketUrl)).json(),{settings:{}});
    assert.equal((await ticketPut(desktop,{instrument:'MGC',draft:{quantity:150}})).status,200);
    assert.equal((await ticketPut(laptop,{instrument:'MGC',draft:{orderType:'join'}})).status,200);
    assert.equal((await (await desktop.request(ticketUrl)).json() as any).settings.live.MGC.orderType,'join');
    assert.equal((await ticketPut(laptop,{instrument:'MGC',draft:{orderType:'limit'}})).status,200);
    assert.equal((await ticketPut(desktop,{instrument:'MNQ',draft:{quantity:2}})).status,200);
    const presets=[1,5,10,100,150];
    assert.equal((await ticketPut(laptop,{presets})).status,200);
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks']})).status,200);
    assert.deepEqual(await (await desktop.request(ticketUrl)).json(),{settings:{presets,live:{MGC:{quantity:150,orderType:'limit'},MNQ:{quantity:2}}}});
    assert.deepEqual(await (await other.request(ticketUrl)).json(),{settings:{}});
    for(const bad of [{instrument:'MGC',draft:{quantity:151}},{instrument:'MGC',draft:{orderType:'market',orderPrice:3800}},{instrument:'MGC',draft:{quantity:1.5}},{instrument:'__proto__',draft:{quantity:1}},{presets:[1,2,3,4,151]},{presets:[1,2,3,4]},{instrument:'MGC',draft:{orderType:'market'},userId:'other-profile'}])assert.equal((await ticketPut(desktop,bad)).status,400);
    // A Combine or XFA keeps its own values and never changes Practice's.
    assert.equal((await ticketPut(desktop,{instrument:'MGC',draft:{quantity:3},accountId:42})).status,200);
    assert.equal((await ticketPut(laptop,{instrument:'MGC',draft:{orderType:'limit'},accountId:42})).status,200);
    assert.deepEqual((await (await desktop.request(ticketUrl)).json() as any).settings,{presets,live:{MGC:{quantity:150,orderType:'limit'},MNQ:{quantity:2}},liveAccounts:{42:{MGC:{quantity:3,orderType:'limit'}}}});
    for(const accountId of [0,-1,1.5,'42',null])assert.equal((await ticketPut(desktop,{instrument:'MGC',draft:{quantity:1},accountId})).status,400);
    for(let accountId=100;accountId<160;accountId++)assert.equal((await ticketPut(desktop,{instrument:'MGC',draft:{quantity:1},accountId})).status,200);
    assert.equal(Object.keys((await (await desktop.request(ticketUrl)).json() as any).settings.liveAccounts).length,50);
    const intro='/api/backtesting/virtual-introduction';
    assert.deepEqual(await (await desktop.request(intro)).json(),{seen:false});
    assert.deepEqual(await (await desktop.request(intro,{method:'PUT'})).json(),{seen:true});
    assert.deepEqual(await (await laptop.request(intro)).json(),{seen:true});
    assert.deepEqual(await (await other.request(intro)).json(),{seen:false});
    assert.equal((await put(desktop,{version:1,labelUnits:['points']})).status,200);
    db.exec(schema);
    assert.deepEqual(await (await laptop.request(intro)).json(),{seen:true});
    for(const bad of [{rawPages:0,retainedResolution:'1m'},{rawPages:100,retainedResolution:'auto'},{rawPages:3,retainedResolution:'bad'},null]){
      assert.equal((await put(desktop,{version:1,labelUnits:['ticks'],memory:bad})).status,400);
    }
    const indicatorUrl='/api/backtesting/indicator-preferences';
    const indicatorPut=(a:typeof desktop,id:string,settings:unknown,initialize=false)=>a.request(indicatorUrl+'/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({settings,initialize})});
    const first={params:{opacity:20,asiaEnabled:true},style:{colors:['#123456'],plots:{asiaBackground:{visible:true}}},intervals:{hours:[1,4],weeks:false}};
    const next={...first,params:{opacity:35,asiaEnabled:false}};
    assert.deepEqual(await (await desktop.request(indicatorUrl)).json(),{settings:{}});
    assert.equal((await indicatorPut(desktop,'rr-sessions',first,true)).status,200);
    assert.deepEqual(await (await indicatorPut(laptop,'rr-sessions',next,true)).json(),{settings:first});
    assert.deepEqual(await (await laptop.request(indicatorUrl)).json(),{settings:{'rr-sessions':first}});
    assert.deepEqual(await (await other.request(indicatorUrl)).json(),{settings:{}});
    assert.equal((await indicatorPut(laptop,'rr-sessions',next)).status,200);
    const volume={params:{height:20},style:{opacity:1},intervals:null};
    assert.equal((await indicatorPut(desktop,'rr-volume',volume)).status,200);
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks']})).status,200);
    assert.deepEqual(await (await laptop.request(indicatorUrl)).json(),{settings:{'rr-sessions':next,'rr-volume':volume}});
    for(const bad of [{...first,intervals:{hours:[4,1]}},{...first,style:{opacity:2}},{...first,params:{period:{x:1}}},{...first,style:{plots:{value:{visible:'yes'}}}}]){
      assert.equal((await indicatorPut(desktop,'rr-sessions',bad)).status,400);
    }
    assert.equal((await indicatorPut(desktop,'ema',first)).status,400);
    const favoritesUrl='/api/backtesting/market-favorites';
    const favoritePut=(a:typeof desktop,key:string,favorite:unknown)=>a.request(favoritesUrl+'/'+encodeURIComponent(key),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({favorite,userId:'other-profile'})});
    assert.deepEqual(await (await desktop.request(favoritesUrl)).json(),{favorites:[]});
    assert.deepEqual(await (await favoritePut(desktop,'MGC',true)).json(),{favorites:['MGC']});
    assert.deepEqual(await (await favoritePut(laptop,'MNQ',true)).json(),{favorites:['MGC','MNQ']});
    assert.deepEqual(await (await favoritePut(desktop,'MGC',true)).json(),{favorites:['MGC','MNQ']});
    assert.deepEqual(await (await other.request(favoritesUrl)).json(),{favorites:[]});
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks']})).status,200);
    assert.deepEqual(await (await laptop.request(favoritesUrl)).json(),{favorites:['MGC','MNQ']});
    assert.equal((await favoritePut(desktop,'MGC',false)).status,200);
    assert.deepEqual(await (await laptop.request(favoritesUrl)).json(),{favorites:['MNQ']});
    for(const key of ['constructor','__proto__','A'.repeat(33),'MGC [MASK]'])assert.equal((await favoritePut(desktop,key,true)).status,400);
    assert.equal((await favoritePut(desktop,'GC','true')).status,400);
    assert.equal((await favoritePut(desktop,'MNQ',false)).status,200);
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks']})).status,200);
    assert.deepEqual(await (await laptop.request(favoritesUrl)).json(),{favorites:[]});
    const liveUrl='/api/backtesting/live-layout/';
    const layout={v:1,kind:'grid',layout:'1x1',active:0,sync:{drawings:true},cells:[{v:1,symbol:'DEMO ES',timeframe:'1m',chart:{symbol:'DEMO ES',orders:[{id:'secret'}],positions:[{id:1}],alerts:[1],drawings:[{id:'line'}],indicators:[]}}]};
    const saveLayout=(a:typeof desktop,kind:string,body:unknown)=>a.request(liveUrl+kind,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await saveLayout(desktop,'demo',layout)).status,200);
    const result=await (await laptop.request(liveUrl+'demo')).json() as any;
    assert.equal(result.layout.cells[0].symbol,'DEMO ES');assert.deepEqual(result.layout.cells[0].chart.orders,[]);assert.deepEqual(result.layout.cells[0].chart.drawings,[{id:'line'}]);
    assert.deepEqual(await (await other.request(liveUrl+'demo')).json(),{layout:null});
    assert.equal((await saveLayout(desktop,'provider',layout)).status,400);
    assert.equal((await saveLayout(desktop,'provider',{...layout,cells:[{...layout.cells[0],symbol:'ESZ6'}]})).status,200);
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks']})).status,200);
    assert.equal((await (await laptop.request(liveUrl+'demo')).json() as any).layout.cells[0].symbol,'DEMO ES');
    assert.equal((await (await laptop.request(liveUrl+'provider')).json() as any).layout.cells[0].symbol,'ESZ6');
    assert.equal((await saveLayout(desktop,'provider',{...layout,cells:[{...layout.cells[0],symbol:'6BZ6'}]})).status,200);
    assert.equal((await (await laptop.request(liveUrl+'provider')).json() as any).layout.cells[0].symbol,'6BZ6');
    // Round-trip the pane-local preference through actual HTTP validation,
    // database persistence, read-time validation and unrelated settings saves.
    const cell={...layout.cells[0],symbol:'ESZ6'};
    const paneLayout={...layout,layout:'1x2',cells:[{...cell,indicatorLegendCollapsed:true},{...cell,timeframe:'5m',indicatorLegendCollapsed:false},{...cell,timeframe:'1h'}]};
    const savedPaneLayout=await saveLayout(desktop,'provider',paneLayout);assert.equal(savedPaneLayout.status,200);
    const collapse=(value:any)=>value.layout.cells.map((c:any)=>c.indicatorLegendCollapsed);
    assert.deepEqual(collapse(await savedPaneLayout.json()),[true,false,undefined]);
    assert.deepEqual(collapse(await (await laptop.request(liveUrl+'provider')).json()),[true,false,undefined]);
    assert.equal((await put(desktop,{version:1,labelUnits:['points']})).status,200);
    assert.deepEqual(collapse(await (await laptop.request(liveUrl+'provider')).json()),[true,false,undefined]);
    // Live viewports are visual-only and must survive the actual database
    // round trip. Unknown nested fields never become saved chart state.
    const view={barWidth:7,barSpacing:2,offset:350,plotWidth:850,priceRange:{min:3000,max:4000},autoScale:false};
    const view2={...view,offset:20,autoScale:true};
    const anchored={...paneLayout,cells:[
      {...cell,chart:{...cell.chart,hostReplayView:{...view,apiKey:'never-store',orders:[1]},rrLiveViewAnchor:{mode:'latest',index:300,token:'never-store'}}},
      {...cell,timeframe:'5m',chart:{...cell.chart,hostReplayView:view2,rrLiveViewAnchor:{mode:'time',index:50,time:1796820000000}}},
      {...cell,timeframe:'1h',chart:{...cell.chart,hostReplayView:{...view,barWidth:-1},rrLiveViewAnchor:{mode:'latest',index:1}}}
    ]};
    assert.equal((await saveLayout(desktop,'provider',anchored)).status,200);
    const loaded=await (await laptop.request(liveUrl+'provider')).json() as any;
    assert.deepEqual(loaded.layout.cells.map((c:any)=>c.chart.hostReplayView),[view,view2,undefined]);
    assert.deepEqual(loaded.layout.cells.map((c:any)=>c.chart.rrLiveViewAnchor),[{mode:'latest',index:300},{mode:'time',index:50,time:1796820000000},undefined]);
    assert.ok(!JSON.stringify(loaded).includes('never-store'));
    assert.equal((await put(desktop,{version:1,labelUnits:['points']})).status,200);
    assert.deepEqual((await (await laptop.request(liveUrl+'provider')).json() as any).layout.cells.map((c:any)=>c.chart.hostReplayView),[view,view2,undefined]);
    // Explicit expansion must overwrite a saved collapsed state; malformed
    // optional fields must never be interpreted as true.
    assert.equal((await saveLayout(desktop,'provider',{...paneLayout,cells:[{...cell,indicatorLegendCollapsed:false},{...cell,indicatorLegendCollapsed:true},{...cell,indicatorLegendCollapsed:'true'}]})).status,200);
    assert.deepEqual(collapse(await (await laptop.request(liveUrl+'provider')).json()),[false,true,undefined]);
    // A new phone inherits a single active chart, but never its drawings.
    const firstMobile=await (await laptop.request(liveUrl+'provider-mobile')).json() as any;
    assert.equal(firstMobile.layout.layout,'1x1');assert.equal(firstMobile.layout.cells.length,1);
    assert.deepEqual(firstMobile.layout.cells[0].chart.drawings,[]);
    assert.equal((await saveLayout(laptop,'provider-mobile',paneLayout)).status,400);
    const mobile={...firstMobile.layout,cells:[{...firstMobile.layout.cells[0],timeframe:'15m',indicatorLegendCollapsed:true,chart:{...firstMobile.layout.cells[0].chart,indicators:[{id:'ema',instanceId:'ema-mobile',params:{period:21}}],drawings:[{id:'not-in-layout'}]}}]};
    assert.equal((await saveLayout(laptop,'provider-mobile',mobile)).status,200);
    const reopened=await (await desktop.request(liveUrl+'provider-mobile')).json() as any;
    assert.equal(reopened.layout.cells[0].timeframe,'15m');assert.equal(reopened.layout.cells[0].indicatorLegendCollapsed,true);
    assert.equal(reopened.layout.cells[0].chart.indicators[0].params.period,21);assert.deepEqual(reopened.layout.cells[0].chart.drawings,[]);
    assert.deepEqual(collapse(await (await desktop.request(liveUrl+'provider')).json()),[false,true,undefined]);
    assert.deepEqual(await (await other.request(liveUrl+'provider-mobile')).json(),{layout:null});
    assert.equal((await put(desktop,{version:1,labelUnits:['ticks']})).status,200);
    assert.deepEqual(await (await laptop.request(liveUrl+'provider-mobile')).json(),reopened);
  } finally { db.close(); }
});

test('native entry preferences persist per profile and instrument without saving authorization',()=>{
 const db=new Database(':memory:');try{
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  db.prepare('INSERT INTO profiles (id,email,password_hash,created_at) VALUES (?,?,?,?)').run('native-profile','native@example.test','','2026-01-01');
  const nativeEntry={enabled:true,stopTicks:20,targetTicks:40};
  assert.deepEqual(patchOrderTicketPreferences(db,'native-profile',{instrument:'MGC',draft:{nativeEntry}})?.live?.MGC?.nativeEntry,nativeEntry);
  assert.deepEqual(patchOrderTicketPreferences(db,'native-profile',{instrument:'MGC',draft:{quantity:1}})?.live?.MGC,{nativeEntry,quantity:1});
  db.prepare('INSERT INTO profiles (id,email,password_hash,created_at) VALUES (?,?,?,?)').run('bracket-profile','bracket@example.test','','2026-01-01');
  const bracketEntry={enabled:true,stopTicks:null,targetTicks:120};
  assert.deepEqual(patchOrderTicketPreferences(db,'bracket-profile',{instrument:'MGC',draft:{bracketEntry}})?.live?.MGC?.bracketEntry,bracketEntry);
  // Virtual Trading has its own values and leaves Live's alone.
  const virtual=patchOrderTicketPreferences(db,'bracket-profile',{instrument:'MGC',virtualExits:{stopTicks:10,targetTicks:null}});
  assert.deepEqual(virtual?.virtualExits,{MGC:{stopTicks:10,targetTicks:null}});assert.deepEqual(virtual?.live?.MGC?.bracketEntry,bracketEntry);
  for(const invalid of [{stopTicks:0,targetTicks:null},{stopTicks:5},{stopTicks:5,targetTicks:5,extra:1}])assert.equal(patchOrderTicketPreferences(db,'bracket-profile',{instrument:'MGC',virtualExits:invalid}),null);
  for(const invalid of [{...bracketEntry,stopTicks:0},{...bracketEntry,targetTicks:3001},{enabled:true,stopTicks:5},{...bracketEntry,extra:1}])assert.equal(patchOrderTicketPreferences(db,'bracket-profile',{instrument:'MGC',draft:{bracketEntry:invalid}}),null);
  const distant={...nativeEntry,stopTicks:1835,targetTicks:7340};
  assert.deepEqual(patchOrderTicketPreferences(db,'native-profile',{instrument:'MGC',draft:{nativeEntry:distant}})?.live?.MGC?.nativeEntry,distant);
  for(const invalid of [{...nativeEntry,confirmed:true},{...nativeEntry,stopTicks:0},{...nativeEntry,targetTicks:6.5},{...nativeEntry,targetTicks:Number.MAX_SAFE_INTEGER+1}])assert.equal(patchOrderTicketPreferences(db,'native-profile',{instrument:'MGC',draft:{nativeEntry:invalid}}),null);
  assert.deepEqual(readReplayChartSettings(db,'native-profile')?.orderTicketPreferences?.live?.MGC?.nativeEntry,distant);
 }finally{db.close();}
});


test('last Practice scenario and diagnostic result persist per owner without replacing ticket preferences',()=>{
 const db=new Database(':memory:');try{
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  for(const id of ['scenario-owner','other-owner'])db.prepare('INSERT INTO profiles (id,email,password_hash,created_at) VALUES (?,?,?,?)').run(id,id+'@example.test','','2026-01-01');
  const owner='scenario-owner',source=JSON.stringify({schema:'rr-practice-automated-v1',name:'Fixture',steps:[{op:'nativeEntry',side:'buy',stopTicks:300,targetTicks:300},{op:'nativeExit'}]});
  const row={step:2,operation:'nativeExit',status:'stopped',acknowledged:true,locked:true,targetRepricedWorking:true,targetLimitOffsetTicks:9,failureStage:'verification',requestsByRoute:{'Order/v2/query':4}};
  const result={schema:'rr-practice-automated-result-v1',name:'Fixture',status:'stopped',message:'Pending',durationMs:5000,steps:[{step:1,operation:'nativeEntry',status:'passed'},row],lateVerification:{outcome:'native-target-filled',elapsedAfterStopMs:2000,currentQuantity:0,workingOrders:0}};
  const scenario={source,result};
  assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:{source,result:null}})?.practiceScenario,{source,result:null});
  assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:scenario})?.practiceScenario,scenario);
  assert.deepEqual(patchOrderTicketPreferences(db,owner,{instrument:'MGC',draft:{quantity:2}})?.practiceScenario,scenario);
  assert.deepEqual(readReplayChartSettings(db,owner)?.orderTicketPreferences?.practiceScenario,scenario);
  assert.equal(readReplayChartSettings(db,'other-owner'),null);
  // An invalid source is rejected and the stored scenario is untouched.
  assert.equal(patchOrderTicketPreferences(db,owner,{practiceScenario:{...scenario,source:source.replace('"side":"buy"','"side":"buy","accountId":1')}}),null);
  assert.deepEqual(readReplayChartSettings(db,owner)?.orderTicketPreferences?.practiceScenario,scenario);
  // A result with provider fields or a mismatched name is never stored, but it must not cost the owner their valid source.
  for(const bad of [{...scenario,result:{...result,steps:[result.steps[0],{...row,orderId:123}]}},{...scenario,result:{...result,lateVerification:{...result.lateVerification,rawPayload:'secret'}}},{...scenario,result:{...result,name:'Different'}}]){
   assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:bad})?.practiceScenario,{source,result:null});
   assert.equal(JSON.stringify(readReplayChartSettings(db,owner)).includes('secret'),false);
   patchOrderTicketPreferences(db,owner,{practiceScenario:scenario});
  }
 }finally{db.close();}
});

test('a Practice scenario suite and its sanitized suite result persist; invalid members or provider fields are refused',()=>{
 const db=new Database(':memory:');try{
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  db.prepare('INSERT INTO profiles (id,email,password_hash,created_at) VALUES (?,?,?,?)').run('suite-owner','suite@example.test','','2026-01-01');
  const owner='suite-owner',a={schema:'rr-practice-automated-v1',name:'Market',steps:[{op:'marketEntry',side:'buy'},{op:'marketClose'}]},b={schema:'rr-practice-automated-v1',name:'Limit',steps:[{op:'limitEntry',side:'buy',offsetTicks:100},{op:'limitCancel'}]};
  const source=JSON.stringify({schema:'rr-practice-suite-v1',name:'Batch',scenarios:[a,b]});
  const passedA={schema:'rr-practice-automated-result-v1',name:'Market',status:'passed',message:'ok',durationMs:10,steps:[{step:1,operation:'marketEntry',status:'passed'},{step:2,operation:'marketClose',status:'passed'}]};
  const stoppedB={schema:'rr-practice-automated-result-v1',name:'Limit',status:'stopped',message:'stopped',durationMs:10,steps:[{step:1,operation:'limitEntry',status:'stopped',failureStage:'verification'}]};
  const result={schema:'rr-practice-automated-suite-result-v1',name:'Batch',status:'stopped',message:'Scenario 2 of 2 stopped.',durationMs:30,scenarios:[passedA,stoppedB]};
  assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:{source,result}})?.practiceScenario,{source,result});
  assert.deepEqual(readReplayChartSettings(db,owner)?.orderTicketPreferences?.practiceScenario,{source,result});
  // Invalid suites are refused and the stored suite is untouched.
  for(const bad of [{scenarios:[a]},{scenarios:[a,a]},{scenarios:[a,{...b,steps:[{op:'limitEntry',side:'buy',offsetTicks:100,accountId:1},{op:'limitCancel'}]}]},{extra:1},{scenarios:Array(7).fill(a).map((x,i)=>({...x,name:'s'+i}))}])
   assert.equal(patchOrderTicketPreferences(db,owner,{practiceScenario:{source:JSON.stringify({schema:'rr-practice-suite-v1',name:'Batch',scenarios:[a,b],...bad}),result:null}}),null);
  assert.deepEqual(readReplayChartSettings(db,owner)?.orderTicketPreferences?.practiceScenario,{source,result});
  // A suite result that leaks a field, claims a pass while stopped, or stops mid-list is dropped but keeps the source.
  for(const badResult of [{...result,scenarios:[passedA,{...stoppedB,steps:[{...stoppedB.steps[0],orderId:5}]}]},{...result,status:'passed'},{...result,scenarios:[stoppedB,passedA]},{...result,raw:'secret'},{...result,name:'Other'}]){
   assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:{source,result:badResult}})?.practiceScenario,{source,result:null});
   assert.equal(JSON.stringify(readReplayChartSettings(db,owner)).includes('secret'),false);
  }
  // A single scenario keeps its own 8,000-character limit.
  const long={schema:'rr-practice-automated-v1',name:'x'.repeat(100),steps:[{op:'marketEntry',side:'buy'},{op:'marketClose'}]};
  assert.ok(patchOrderTicketPreferences(db,owner,{practiceScenario:{source:JSON.stringify(long),result:null}}));
  assert.equal(patchOrderTicketPreferences(db,owner,{practiceScenario:{source:JSON.stringify(long)+' '.repeat(8000),result:null}}),null);
 }finally{db.close();}
});

test('a learning suite keeps mid-list findings and its pause counts; inconsistent learning results are dropped',()=>{
 const db=new Database(':memory:');try{
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  db.prepare('INSERT INTO profiles (id,email,password_hash,created_at) VALUES (?,?,?,?)').run('learn-owner','learn@example.test','','2026-01-01');
  const one=(side:string)=>({schema:'rr-practice-automated-v1',name:'Fill '+side,steps:[{op:'bracketFillEntry',side,stopTicks:200,targetTicks:300}]});
  const source=JSON.stringify({schema:'rr-practice-suite-v1',name:'Learn',learning:true,scenarios:[one('buy'),one('sell')]});
  const row=(side:string,status:string)=>({schema:'rr-practice-automated-result-v1',name:'Fill '+side,status,message:status,durationMs:5,steps:[{step:1,operation:'bracketFillEntry',status,...(status==='stopped'?{failureStage:'verification',failureReason:'verify-locked',trailChildSign:'negative',trailChildTicks:200}:{})}]});
  const result={schema:'rr-practice-automated-suite-result-v1',name:'Learn',status:'finished',message:'All 2 scenarios ran; 1 stopped with findings.',durationMs:9000,scenarios:[row('buy','stopped'),row('sell','passed')],learning:{pauses:1,findings:1}};
  assert.deepEqual(patchOrderTicketPreferences(db,'learn-owner',{practiceScenario:{source,result}})?.practiceScenario,{source,result});
  for(const bad of [{...result,learning:{pauses:1,findings:0}},{...result,learning:{pauses:4,findings:1}},{...result,learning:undefined},{...result,status:'passed'},{...result,status:'finished',scenarios:[row('buy','passed'),row('sell','passed')],learning:{pauses:1,findings:0}},{...result,learning:{pauses:1,findings:1,raw:'x'}}])
   assert.deepEqual(patchOrderTicketPreferences(db,'learn-owner',{practiceScenario:{source,result:bad}})?.practiceScenario,{source,result:null});
  // Without learning, an open-book scenario mid-suite and a 'finished' status are refused.
  const plain=JSON.stringify({schema:'rr-practice-suite-v1',name:'Learn',scenarios:[one('buy'),one('sell')]});
  assert.deepEqual(patchOrderTicketPreferences(db,'learn-owner',{practiceScenario:{source:plain,result:{...result,learning:undefined}}})?.practiceScenario,{source:plain,result:null});
  assert.equal(patchOrderTicketPreferences(db,'learn-owner',{practiceScenario:{source:JSON.stringify({schema:'rr-practice-suite-v1',name:'Learn',learning:false,scenarios:[one('buy'),one('sell')]}),result:null}}),null);
 }finally{db.close();}
});

test('a triggered stop plan and its tick-only evidence persist; out-of-range plans and unknown fields are refused',()=>{
 const db=new Database(':memory:');try{
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  db.prepare('INSERT INTO profiles (id,email,password_hash,created_at) VALUES (?,?,?,?)').run('trig-owner','trig@example.test','','2026-01-01');
  const step={op:'bracketStopTrigger',side:'buy',offsetTicks:5,stopKind:'fixed',stopTicks:200,targetTicks:300,waitSeconds:40};
  const source=JSON.stringify({schema:'rr-practice-automated-v1',name:'Trigger',steps:[step]});
  const result={schema:'rr-practice-automated-result-v1',name:'Trigger',status:'passed',message:'ok',durationMs:9000,steps:[{step:1,operation:'bracketStopTrigger',status:'passed',outcome:'filled',triggerMs:4100,triggerReads:4,triggerFillOffsetTicks:1,stopChildType:4,trailChildStatus:1,trailChildHasStopPrice:true,trailChildStopOffsetTicks:-200,stopFromTriggerTicks:-199,targetChildStatus:1,targetChildOffsetTicks:300,targetFromTriggerTicks:301,stopLinksTarget:false,targetLinksStop:true}]};
  assert.deepEqual(patchOrderTicketPreferences(db,'trig-owner',{practiceScenario:{source,result}})?.practiceScenario,{source,result});
  const stopped={...result,status:'stopped',steps:[{step:1,operation:'bracketStopTrigger',status:'stopped',failureStage:'trigger-watch',failureReason:'stop-not-triggered'}]};
  assert.deepEqual(patchOrderTicketPreferences(db,'trig-owner',{practiceScenario:{source,result:stopped}})?.practiceScenario,{source,result:stopped});
  for(const bad of [{offsetTicks:2},{offsetTicks:21},{waitSeconds:41},{waitSeconds:undefined},{extra:1}])
   assert.equal(patchOrderTicketPreferences(db,'trig-owner',{practiceScenario:{source:JSON.stringify({schema:'rr-practice-automated-v1',name:'Trigger',steps:[{...step,...bad}]}),result:null}}),null);
  assert.equal(patchOrderTicketPreferences(db,'trig-owner',{practiceScenario:{source:JSON.stringify({schema:'rr-practice-automated-v1',name:'Trigger',steps:[step,{op:'bracketCancel'}]}),result:null}}),null);
  assert.deepEqual(patchOrderTicketPreferences(db,'trig-owner',{practiceScenario:{source,result:{...result,steps:[{...result.steps[0],triggerPrice:3666}]}}})?.practiceScenario,{source,result:null});
 }finally{db.close();}
});

test('coordinated Practice P2 preset and sanitized result survive owner preference roundtrip',()=>{
 const db=new Database(':memory:');try{
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  const owner='coordinated-owner';db.prepare('INSERT INTO profiles (id,email,password_hash,created_at) VALUES (?,?,?,?)').run(owner,owner+'@example.test','','2026-01-01');
  const plan={schema:'rr-practice-automated-v1',name:'P2 fixture',steps:[{op:'nativeEntry',side:'buy',stopTicks:200,targetTicks:200},{op:'nativeEntry',side:'buy',stopTicks:400,targetTicks:400},{op:'coordinatedReduction'},{op:'coordinatedClose'}]};
  const source=JSON.stringify(plan);
  const result={schema:'rr-practice-automated-result-v1',name:plan.name,status:'passed',message:'Complete',durationMs:1000,steps:plan.steps.map((s,i)=>({step:i+1,operation:s.op,status:'passed',outcome:i<2?'native-unit-filled':i===2?'protected-reduced':'protected-flat-confirmed',currentQuantity:[1,2,1,0][i],workingOrders:[2,4,2,0][i]}))};
  const scenario={source,result};
  assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:{source,result:null}})?.practiceScenario,{source,result:null});
  assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:scenario})?.practiceScenario,scenario);
  assert.deepEqual(readReplayChartSettings(db,owner)?.orderTicketPreferences?.practiceScenario,scenario);
  for(const invalid of [JSON.stringify({...plan,steps:plan.steps.slice(0,-1)}),JSON.stringify({...plan,steps:[plan.steps[0],plan.steps[0],...plan.steps.slice(2)]}),source.replace('"coordinatedReduction"','"coordinatedReduction","orderId":1')])assert.equal(patchOrderTicketPreferences(db,owner,{practiceScenario:{source:invalid,result:null}}),null);
 }finally{db.close();}
});


test('two-entry coordinated full close scenario persists without granting new mutation fields',()=>{
 const db=new Database(':memory:');try{
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  const owner='coordinated-multi-owner';db.prepare('INSERT INTO profiles (id,email,password_hash,created_at) VALUES (?,?,?,?)').run(owner,owner+'@example.test','','2026-01-01');
  const plan={schema:'rr-practice-automated-v1',name:'Full close fixture',steps:[{op:'nativeEntry',side:'buy',stopTicks:200,targetTicks:200},{op:'nativeEntry',side:'buy',stopTicks:400,targetTicks:400},{op:'coordinatedClose'}]};
  const source=JSON.stringify(plan);
  assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:{source,result:null}})?.practiceScenario,{source,result:null});
  for(const steps of [[plan.steps[0],plan.steps[2]],[plan.steps[0],plan.steps[1],{...plan.steps[2],orderId:123}],[plan.steps[0],{...plan.steps[1],side:'sell'},plan.steps[2]]])assert.equal(patchOrderTicketPreferences(db,owner,{practiceScenario:{source:JSON.stringify({...plan,steps}),result:null}}),null);
 }finally{db.close();}
});

test('every Practice scenario operation the client accepts survives a save and reload with its source intact',()=>{
 const {SCENARIO_OPS,parseAutomatedScenario}=require('../../../client/utils/practiceAutomatedScenario');
 const {restoredPracticeScenario}=require('../../../client/utils/orderTicketPreferences');
 const plans:Array<{name:string;steps:Array<Record<string,unknown>>}>=[
  {name:'market',steps:[{op:'marketEntry',side:'buy'},{op:'marketClose'}]},
  {name:'limit',steps:[{op:'limitEntry',side:'buy',offsetTicks:100},{op:'limitMove',offsetTicks:120},{op:'limitCancel'}]},
  {name:'limit resize',steps:[{op:'limitEntry',side:'sell',offsetTicks:100},{op:'limitMove',offsetTicks:120},{op:'limitIncrease'},{op:'limitDecrease'},{op:'limitCancel'}]},
  {name:'stop',steps:[{op:'stopEntry',side:'buy',offsetTicks:100},{op:'stopMove',offsetTicks:120},{op:'stopCancel'}]},
  {name:'stop resize',steps:[{op:'stopEntry',side:'sell',offsetTicks:100},{op:'stopMove',offsetTicks:120},{op:'stopIncrease'},{op:'stopDecrease'},{op:'stopCancel'}]},
  {name:'trailing',steps:[{op:'trailEntry',side:'buy',offsetTicks:100},{op:'trailMove',offsetTicks:120},{op:'trailCancel'}]},
  {name:'bracket limit fixed',steps:[{op:'bracketLimitEntry',side:'buy',offsetTicks:100,stopKind:'fixed',stopTicks:200,targetTicks:300},{op:'bracketCancel'}]},
  {name:'bracket stop trailing',steps:[{op:'bracketStopEntry',side:'sell',offsetTicks:100,stopKind:'trailing',stopTicks:200,targetTicks:300},{op:'bracketCancel'}]},
  {name:'native',steps:[{op:'nativeEntry',side:'buy',stopTicks:300,targetTicks:300},{op:'nativeMove',exitKind:'target',offsetTicks:100},{op:'nativeExit'}]},
  {name:'filled bracket',steps:[{op:'nativeFillEntry',side:'sell',offsetTicks:50,stopTicks:200,targetTicks:300},{op:'nativeExit'}]},
  {name:'filled trailing bracket',steps:[{op:'bracketFillEntry',side:'buy',stopTicks:200,targetTicks:300}]},
  {name:'triggered stop',steps:[{op:'bracketStopTrigger',side:'sell',offsetTicks:5,stopKind:'trailing',stopTicks:200,targetTicks:300,waitSeconds:30}]},
  {name:'leg discovery',steps:[{op:'bracketPairEntry',side:'buy',stopTicks:300,targetTicks:300},{op:'legResize'},{op:'legExit'}]},
  {name:'coordinated',steps:[{op:'nativeEntry',side:'buy',stopTicks:200,targetTicks:200},{op:'nativeEntry',side:'buy',stopTicks:400,targetTicks:400},{op:'coordinatedReduction'},{op:'coordinatedClose'}]}
 ];
 // A new client operation must get a fixture here and a server whitelist entry.
 assert.deepEqual([...new Set(plans.flatMap(p=>p.steps.map(s=>s.op as string)))].sort(),[...SCENARIO_OPS].sort());
 const db=new Database(':memory:');try{
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  const owner='all-ops-owner';db.prepare('INSERT INTO profiles (id,email,password_hash,created_at) VALUES (?,?,?,?)').run(owner,owner+'@example.test','','2026-01-01');
  for(const plan of plans){
   const source=JSON.stringify({schema:'rr-practice-automated-v1',name:plan.name,steps:plan.steps});
   parseAutomatedScenario(source);
   // The owner's JSON saves with no result, and with a result shape the server does not know.
   for(const result of [null,undefined,{schema:'future-result'}]){
    assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:{source,result}})?.practiceScenario,{source,result:null},plan.name);
    // Save, other preference updates, then a fresh read as after a reload or restart.
    patchOrderTicketPreferences(db,owner,{instrument:'MGC',draft:{quantity:2}});
    patchOrderTicketPreferences(db,owner,{presets:[1,2,3,5,10]});
    const reloaded=readReplayChartSettings(db,owner)?.orderTicketPreferences;
    assert.deepEqual(restoredPracticeScenario(reloaded),{source,result:null},plan.name);
   }
  }
  // Editing the saved JSON keeps the edit, and a source that is not a valid scenario is still refused.
  const edited=JSON.stringify({schema:'rr-practice-automated-v1',name:'Edited',steps:plans[0].steps});
  assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:{source:edited,result:null}})?.practiceScenario?.source,edited);
  for(const bad of ['not json',JSON.stringify({schema:'rr-practice-automated-v1',name:'x',steps:[{op:'unknownOp'},{op:'marketClose'}]}),JSON.stringify({schema:'rr-practice-automated-v1',name:'x',steps:[{op:'stopEntry',side:'buy',offsetTicks:100,orderId:1},{op:'stopCancel'}]}),JSON.stringify({schema:'rr-practice-automated-v1',name:'x',steps:[{op:'bracketLimitEntry',side:'buy',offsetTicks:100,stopKind:'wild',stopTicks:200,targetTicks:300},{op:'bracketCancel'}]})])assert.equal(patchOrderTicketPreferences(db,owner,{practiceScenario:{source:bad,result:null}}),null,bad);
  assert.equal(readReplayChartSettings(db,owner)?.orderTicketPreferences?.practiceScenario?.source,edited);
 }finally{db.close();}
});

test('a stopped Practice scenario result with fixed failure categories is saved, and an unknown category is dropped without losing the JSON',()=>{
 const source=JSON.stringify({schema:'rr-practice-automated-v1',name:'bracket diag',steps:[{op:'bracketLimitEntry',side:'buy',offsetTicks:100,stopKind:'fixed',stopTicks:200,targetTicks:300},{op:'bracketCancel'}]});
 const row=(extra:Record<string,unknown>)=>({step:1,operation:'bracketLimitEntry',status:'stopped',acknowledged:true,locked:true,currentOrderQuantity:0,previousOrderQuantity:0,suspendedChildOrders:2,failureStage:'verification',...extra});
 const result=(extra:Record<string,unknown>)=>({schema:'rr-practice-automated-result-v1',name:'bracket diag',status:'stopped',message:'Provider acknowledged the operation, but terminal evidence was not verified. Check TopstepX; no mutation retry or cleanup.',durationMs:1200,steps:[row(extra)]});
 const db=new Database(':memory:');try{
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  const owner='diag-owner';db.prepare('INSERT INTO profiles (id,email,password_hash,created_at) VALUES (?,?,?,?)').run(owner,owner+'@example.test','','2026-01-01');
  const good=result({failureTrailEncoding:'other',trailOffsetTicks:-36383,trailOnTick:true,childPriceEvidence:'unreported',failureReason:'verify-locked',failureDetail:'bracket-child-price-invalid',failureRoute:'Order/v2/query'});
  assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:{source,result:good}})?.practiceScenario,{source,result:good});
  const sourced=result({verificationSource:'stream+rest',streamCheck:'no-events'});
  assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:{source,result:sourced}})?.practiceScenario,{source,result:sourced});
  const readRow=result({failureReason:'invalid-order',failureRoute:'Order/v2/query'});
  assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:{source,result:readRow}})?.practiceScenario,{source,result:readRow});
  for(const bad of [{childPriceEvidence:'verified by me'},{failureReason:'Provider said BEARER abc'},{failureReason:'verify-locked',failureDetail:'free text'},{failureReason:'verify-locked',failureRoute:'Order/place/../x'},{trailOffsetTicks:'-200'},{trailOffsetTicks:1.5e9},{trailOnTick:'yes'},{streamCheck:'stream said hi'},{verificationSource:'guess'}])
   assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:{source,result:result(bad)}})?.practiceScenario,{source,result:null});
 }finally{db.close();}
});

test('a filled trailing bracket result keeps only its fixed evidence fields on save',()=>{
 const db=new Database(':memory:');try{
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  const owner='trail-owner';db.prepare('INSERT INTO profiles (id,email,password_hash,created_at) VALUES (?,?,?,?)').run(owner,owner+'@example.test','','2026-01-01');
  const source=JSON.stringify({schema:'rr-practice-automated-v1',name:'Filled trailing bracket',steps:[{op:'bracketFillEntry',side:'buy',stopTicks:200,targetTicks:300}]});
  const row={step:1,operation:'bracketFillEntry',status:'passed',outcome:'filled',acknowledged:true,locked:false,requests:6,trailChildSign:'negative',trailChildTicks:200,trailChildHasStopPrice:true,trailChildStatus:1,targetChildStatus:1,trailChildStopOffsetTicks:-200,targetChildOffsetTicks:300,stopLinksTarget:false,targetLinksStop:true};
  const result={schema:'rr-practice-automated-result-v1',name:'Filled trailing bracket',status:'passed',message:'Entry and trailing protection verified.',steps:[row],durationMs:900};
  assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:{source,result}})?.practiceScenario,{source,result});
  for(const bad of [{...row,trailChildSign:'up'},{...row,trailChildTicks:'200'},{...row,orderId:31}]){
   assert.equal(patchOrderTicketPreferences(db,owner,{practiceScenario:{source,result:{...result,steps:[bad]}}})?.practiceScenario?.result,null);
  }
 }finally{db.close();}
});
test('ORDER-08 leg discovery result survives save with its fixed observation fields only',()=>{
 const db=new Database(':memory:');try{
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  const owner='leg-owner';db.prepare('INSERT INTO profiles (id,email,password_hash,created_at) VALUES (?,?,?,?)').run(owner,owner+'@example.test','','2026-01-01');
  const name='Leg discovery buy',source=JSON.stringify({schema:'rr-practice-automated-v1',name,steps:[{op:'bracketPairEntry',side:'buy',stopTicks:300,targetTicks:300},{op:'legResize'},{op:'legExit'}]});
  const step=(n:number,operation:string,outcome:string,extra:Record<string,unknown>={})=>({step:n,operation,status:'passed',outcome,acknowledged:true,locked:false,requests:6,legPositionSize:n===3?1:2,legTargetSize:n===3?0:n===2?1:2,legStopSize:n===3?1:2,...extra});
  const result={schema:'rr-practice-automated-result-v1',name,status:'passed',message:'Leg discovery recorded.',durationMs:4000,steps:[step(1,'bracketPairEntry','filled'),step(2,'legResize','leg-resized-sibling-unchanged',{legObservation:'leg-resized-sibling-unchanged',legStopSameOrder:true}),step(3,'legExit','leg-exit-sibling-reduced',{legObservation:'leg-exit-sibling-reduced',legStopSameOrder:true})]};
  assert.deepEqual(patchOrderTicketPreferences(db,owner,{practiceScenario:{source,result}})?.practiceScenario,{source,result});
  for(const bad of [{...result.steps[2],legObservation:'leg-exit-other'},{...result.steps[2],outcome:'leg-exit-other'},{...result.steps[2],legStopSize:-1},{...result.steps[2],legStopSameOrder:'yes'}]){
   assert.equal(patchOrderTicketPreferences(db,owner,{practiceScenario:{source,result:{...result,steps:[result.steps[0],result.steps[1],bad]}}})?.practiceScenario?.result,null);
  }
  // Leg steps never mix into another plan shape.
  const mixed=JSON.stringify({schema:'rr-practice-automated-v1',name:'mixed',steps:[{op:'bracketPairEntry',side:'buy',stopTicks:300,targetTicks:300},{op:'legResize'},{op:'nativeExit'}]});
  assert.equal(patchOrderTicketPreferences(db,owner,{practiceScenario:{source:mixed,result:null}}),null);
  assert.equal(readReplayChartSettings(db,owner)?.orderTicketPreferences?.practiceScenario?.source,source);
 }finally{db.close();}
});

test('plans of waiting entries are stored one by one, checked and bounded',()=>{
 const db=new Database(':memory:');db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
 for(const id of ['owner','other'])db.prepare('INSERT INTO profiles (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)').run(id,id+'@example.test','','2026-01-01');
 const plan=(n:number,more={})=>({tag:'rrp-en-'+n,accountId:7,contractId:'CON.F.US.MGC.G27',orderId:n,side:'long',type:'limit',size:2,stop:{ticks:80},target:null,seen:null,applied:false,placedAt:1,...more});
 const put=(v:unknown)=>patchOrderTicketPreferences(db as any,'owner',v)?.waitingEntries;
 put({waitingEntry:plan(1)});assert.equal(put({waitingEntry:plan(2)})?.length,2);
 assert.deepEqual(put({waitingEntry:plan(1,{target:{price:3660}})})?.map(p=>[p.tag,p.target]),[['rrp-en-2',null],['rrp-en-1',{price:3660}]]);
 assert.equal(patchOrderTicketPreferences(db as any,'owner',{presets:[1,2,3,4,5]})?.waitingEntries?.length,2);
 for(const bad of [plan(3,{side:'up'}),plan(3,{stop:{ticks:0}}),plan(3,{extra:1}),{...plan(3),tag:'x'}])assert.equal(patchOrderTicketPreferences(db as any,'owner',{waitingEntry:bad}),null);
 for(let n=10;n<60;n++)put({waitingEntry:plan(n)});assert.equal(readReplayChartSettings(db as any,'owner')?.orderTicketPreferences?.waitingEntries?.length,40);
 assert.equal(put({removeWaitingEntry:'rrp-en-59'})?.length,39);assert.equal(patchOrderTicketPreferences(db as any,'other',{removeWaitingEntry:'rrp-en-58'})?.waitingEntries,undefined);
});
