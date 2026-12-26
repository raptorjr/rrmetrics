// Exercise the real import components with fixture-only file handles and network responses.
const assert = require('node:assert/strict');
const {mkdtemp, rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const path = require('node:path');
const webpack = require('webpack');
const {chromium} = require('playwright');
const {account, orders, opening, partial, closing, order, trades} = require('./fixtures/topstep-csv.cjs');

async function run() {
  const output = await mkdtemp(path.join(tmpdir(), 'rr-csv-preview-'));
  let browser;
  try {
    const config = require('../webpack.config');
    await new Promise((resolve, reject) => {
      webpack({
        ...config,
        entry: {preview: './scripts/csv-import-preview.fixture.jsx'},
        output: {...config.output, path: output},
        optimization: {minimize: false},
      }, (error, stats) => {
        if (error || stats.hasErrors()) reject(error || Error(stats.toString('errors-only')));
        else resolve();
      });
    });
    browser = await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath: process.env.CHROMIUM_PATH} : {});
    const page = await browser.newPage({locale: 'en-US'});
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(({files,otherFiles}) => {
      const folder=name=>({
        name,
        async isSameEntry(other){return name===other.name;},
        async queryPermission(){return window.__folderPermission||'granted';},
        async *entries(){
          const entries=name==='Generic CSV folder'?{'generic-new.csv':'Symbol,OpenDate,CloseDate,OpenPrice,ClosePrice,Qty,Side,Gross P/L,Fees,Commissions,Account,Currency\nMES,2026-01-04T23:58:00Z,2026-01-05T00:02:00Z,100,102,2,Long,20,1.2,0.8,Generic Demo,USD'}:name==='Other CSV folder'?otherFiles:files;
          for(const [filename,contents] of Object.entries({...entries,...(window.__extraFolderFiles||{})})){
            yield [filename,{kind:'file',async getFile(){return new File([contents],filename,{type:'text/csv',lastModified:1});}}];
          }
        }
      });
      window.showDirectoryPicker=async options=>{
        if(options.mode!=='read')throw Error('Unexpected folder permission mode');
        window.__folderPickCount=(window.__folderPickCount||0)+1;
        return folder(window.__folderName||'Synthetic CSV folder');
      };
      // Synthetic directory handles contain functions and cannot be structured
      // cloned. Substitute ONLY the CSV handle store to exercise restoration
      // after a real reload; all other IndexedDB databases remain native.
      const open=indexedDB.open.bind(indexedDB);
      indexedDB.open=(name,version)=>{
        if(name!=='rrmetrics-csv-folder')return open(name,version);
        const req={};
        setTimeout(()=>{
          req.result={close(){},transaction(){
            const tx={objectStore(){return {
              get(key){const item={};const stored=localStorage.getItem('fixture-handle:'+key);item.result=stored?folder(stored):undefined;setTimeout(()=>tx.oncomplete?.(),0);return item;},
              put(handle,key){if(handle)localStorage.setItem('fixture-handle:'+key,handle.name);else localStorage.removeItem('fixture-handle:'+key);setTimeout(()=>tx.oncomplete?.(),0);return {};},
              delete(key){localStorage.removeItem('fixture-handle:'+key);setTimeout(()=>tx.oncomplete?.(),0);return {};}
            };}};
            return tx;
          }};req.onsuccess?.();
        },0);return req;
      };
    }, {files:{'orders.csv':orders(opening,partial,closing),'trades.csv':trades,'unrelated.csv':'Name,Email\nPerson,person@example.invalid','music.mp3':'not a CSV'},
        otherFiles:{'background-trades.csv':trades,'wrong.csv':orders(opening,partial,closing)}});
    const origin = 'http://localhost:41735';
    let acknowledged=false, savedSettings=null, writes=0,historyWrites=0,historyPreviews=0,importEnabled=null,settingWrites=0,failSetting=false;
    let namedProviders={},providerFile='',genericDecisions=false,genericOverlap=null,genericEnabled=false,genericSettingWrites=0,topstepReads=0,folderReads=0,formatWrites=0,savedFormats=[],genericAccounts=[],genericBatches=[],genericWrites=0,genericHistoryWrites=0,genericWatches=[],genericUploads=0,revisionWrites=0,manageWrites=0,rateWrites=0;
    let ordinaryPreviews=0,staleCreate=false,apiCostsComplete=false,remainingMarket=false,failSupplementPreview=false,lastPreview=null;
    let staleApply=false,blockPreview=false,historyCostsNeeded=false,quietAllSaved=false,historyReads=0,failHistoryRead=false,extraHistory=[],remoteLatest=null;
    const otherAccount='Other saved fixture account';
    let accountLinked=true;
    let backgroundWatches=[],backgroundReads=0,ignoredPending=0,browserStarts=0,browserUploads=0,browserSaved=0;
    const uploaded=new Set();
    const backgroundDigest='a'.repeat(64),invalidDigest='b'.repeat(64);
    const pendingRows=()=>[
      {digest:backgroundDigest,filename:'background-trades.csv',bytes:Buffer.byteLength(trades),reviewable:true,status:'review',message:'Import needs review.',firstSeen:'2026-07-02T22:31:00Z'},
      {digest:invalidDigest,filename:'wrong.csv',bytes:5,reviewable:false,status:'review',message:'Check the original export.',firstSeen:'2026-07-02T22:31:00Z'}
    ];
    const batches=[
      {id:'batch-orders',filename:'orders.csv',format:'TopstepX Orders',sourceRows:3},
      {id:'batch-trades',filename:'trades.csv',format:'TopstepX Trades',sourceRows:2},
      {id:'batch-disjoint',filename:'disjoint.csv',format:'TopstepX Orders',sourceRows:2}
    ].map(b=>({...b,status:'active',importedAt:'2026-07-01T22:30:00Z',excludedAt:null}));
    await page.addInitScript(()=>{
      localStorage.setItem('rrmetrics_date_format','dmy-dot');
      localStorage.setItem('rrmetrics_time_format','24h');
      localStorage.setItem('rrmetrics_time_zone','Europe/Oslo');
    });
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      const pathname = url.pathname;
      if (url.origin === origin) {
        if (pathname === '/') return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script src="/previewBundle.js"></script>',
        });
        if (['/preview.css', '/previewBundle.js'].includes(pathname)) {
          return route.fulfill({path: path.join(output, pathname.slice(1))});
        }
        if(['/assets/img/topstep.png','/assets/img/tradeify.png','/assets/img/tradovate.png','/assets/img/logo.svg'].includes(pathname)){
          // Use the same asset URLs as the app; the fixture has no static asset server.
          return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#7185c7"/></svg>'});
        }
        if(pathname==='/api/csv/generic/folders')return route.fulfill({json:{profile:'fixture',watches:genericWatches}});
        if(pathname.startsWith('/api/csv/generic/folders/')){
          const action=pathname.split('/').pop(),body=route.request().postDataJSON(),account=body.sourceAccount;
          assert.equal(body.profile,'fixture');assert.ok(genericAccounts.some(a=>a.id===account));
          let w=genericWatches.find(w=>w.account===account);
          if(action==='mode'){
            if(!w){w={account,mode:body.mode,enabled:false,pending:[]};genericWatches.push(w);}
            w.mode=body.mode;w.enabled=false;
          }else if(action==='browser-check')return route.fulfill({json:{profile:'fixture',account,allowed:w?.enabled===true}});
          else if(action==='browser-start'){assert.equal(w.mode,'browser');w.enabled=true;}
          else if(action==='browser-ingest'){
            assert.equal(w.mode,'browser');assert.equal(w.enabled,true);genericUploads++;
            const f=body.files[0];assert.equal(f.name,'generic-new.csv');assert.ok(Buffer.from(f.base64,'base64').toString().includes('2026-01-04'));
            w.pending=[{digest:'b'.repeat(64),filename:f.name,bytes:Buffer.from(f.base64,'base64').length,message:'This format needs fixed values.',firstSeen:'2026-01-05T00:02:00Z',file:f}];
          }else if(action==='pending'){
            const p=w.pending.find(p=>p.digest===body.digest);return route.fulfill({json:{profile:'fixture',account,file:p.file}});
          }else if(action==='ignore'){w.pending=w.pending.filter(p=>p.digest!==body.digest);}
          return route.fulfill({json:{profile:'fixture',watches:genericWatches,account,imported:false}});
        }
        if(pathname==='/api/csv/providers'){
          if(route.request().method()==='POST'){const body=route.request().postDataJSON();assert.equal(body.profile,'fixture');assert.equal(typeof body.enabled,'boolean');namedProviders={...namedProviders,[body.provider]:body.enabled};}
          return route.fulfill({json:{profile:'fixture',providers:namedProviders}});
        }
        if(pathname.endsWith('/time-zone')){
          const body=route.request().postDataJSON(),account=genericAccounts.find(a=>a.id===pathname.split('/')[5]);
          assert.equal(body.expectedZone,account.format.definition.conventions.zone);account.format.definition.conventions.zone=body.zone;
          return route.fulfill({json:{profile:'fixture',account}});
        }
        if(['/api/csv/generic/preview','/api/csv/generic/import'].includes(pathname)&&route.request().postDataJSON().newAccount?.provider){
          const body=route.request().postDataJSON(),a=body.newAccount;
          assert.equal(a.provider,'tradeify');assert.equal(a.currency,'USD');assert.equal(body.format.name,undefined);
          assert.equal(Buffer.from(body.file.base64,'base64').toString(),providerFile);
          assert.deepEqual(body.marketRates,{MESZ6:{fees:'0.74',commissions:'0.50'}});assert.equal(body.format.definition.conventions.zone,'America/New_York');
          const saved=pathname.endsWith('/import');
          if(saved){assert.equal(body.token,'provider-token');genericAccounts=[{...a,sourceAccountName:a.name,format:{id:'provider-format',version:1,name:'Tradovate report',definition:body.format.definition},formatId:'provider-format',formatVersion:1,marketRates:body.marketRates}];}
          return route.fulfill({json:{profile:'fixture',account:{id:a.id,name:a.name,currency:'USD'},sourceRows:1,distinctTrades:1,newTrades:1,alreadySaved:0,fileStatus:'new',token:'provider-token',saved,
            results:[{row:2,instrument:'MESZ6',entryTime:'2026-12-18T14:35:00Z',exitTime:'2026-12-18T14:40:00Z',gross:-10,net:-11.24,fees:0.74,commissions:0.5}]}});
        }
        if(pathname==='/api/csv/generic/accounts')return route.fulfill({json:{profile:'fixture',accounts:genericAccounts}});
        if(pathname.startsWith('/api/csv/generic/accounts/')){
          const account=genericAccounts.find(a=>a.id===pathname.split('/')[5]);
          assert.ok(account);
          const detail=()=>({...account,fixedValues:account.fixedValues??{},marketRates:account.marketRates??{},markets:['MES'],latestFormat:savedFormats.find(f=>f.id===account.format.id)??account.format});
          if(pathname.includes('/revision/')){
            const body=route.request().postDataJSON(),latest=detail().latestFormat;
            assert.equal(body.profile,'fixture');assert.equal(body.formatId,account.format.id);
            assert.equal(body.expectedVersion,account.format.version);assert.equal(body.targetVersion,latest.version);
            const result={profile:'fixture',accountId:account.id,fromVersion:account.format.version,toVersion:latest.version,fromName:account.format.name,toName:latest.name,definitionChanged:true,changedFields:['commissions'],changedConventions:[],headersChanged:false,removedFixedValues:['commissions'],removedRateCount:0,pauseAutomatic:true,token:'fixture-revision-token'};
            if(pathname.endsWith('/apply')){
              assert.equal(body.token,result.token);revisionWrites++;
              account.format=latest;account.formatVersion=latest.version;account.fixedValues={};
              const watch=genericWatches.find(w=>w.account===account.id);if(watch){watch.enabled=false;watch.mode='manual';}
              result.saved=true;result.account=detail();
            }
            return route.fulfill({json:result});
          }
          if(pathname.endsWith('/overlaps')){
            if(route.request().method()==='POST'){
              const body=route.request().postDataJSON();assert.deepEqual([body.profile,body.key,body.present,body.missing],['fixture','manual::Broker',genericOverlap.present,genericOverlap.missing]);
              assert.equal(body.choice,'skip');genericOverlap={...genericOverlap,choice:'skip',present:0,missing:1};
              return route.fulfill({json:{profile:'fixture',accountId:account.id,changed:1,kept:0,overlaps:[genericOverlap],saved:true}});
            }
            return route.fulfill({json:{profile:'fixture',accountId:account.id,overlaps:genericOverlap?[genericOverlap]:[]}});
          }
          if(pathname.includes('/manage/')){
            const body=route.request().postDataJSON();assert.equal(body.profile,'fixture');assert.ok(['rename','remove'].includes(body.action));
            const result={profile:'fixture',accountId:account.id,action:body.action,oldName:account.name,name:body.name,sourceAccountName:account.sourceAccountName,tradeCount:1,activeFiles:1,removedFiles:0,pendingFiles:0,ignoredFiles:1,token:'fixture-manage-token'};
            if(pathname.endsWith('/apply')){
              assert.equal(body.token,result.token);manageWrites++;result.saved=true;
              if(body.action==='rename')account.name=body.name;
              else{genericAccounts=genericAccounts.filter(a=>a.id!==account.id);genericBatches=genericBatches.filter(b=>b.accountId!==account.id);genericWatches=genericWatches.filter(w=>w.account!==account.id);}
            }
            return route.fulfill({json:result});
          }
          if(pathname.endsWith('/market-rates')){
            const body=route.request().postDataJSON();assert.equal(body.profile,'fixture');assert.equal(body.formatId,account.format.id);assert.equal(body.formatVersion,account.format.version);
            assert.deepEqual(body.expectedMarketRates,account.marketRates??{});account.marketRates=body.marketRates;rateWrites++;
          }
          if(pathname.endsWith('/fixed-values')){
            const body=route.request().postDataJSON();assert.equal(body.profile,'fixture');
            assert.deepEqual(body.expectedFixedValues,account.fixedValues??{});
            account.fixedValues=Object.fromEntries(Object.entries(body.fixedValues).filter(([,value])=>value.trim()));
          }
          return route.fulfill({json:{profile:'fixture',account:detail()}});
        }
        if(['/api/csv/generic/preview','/api/csv/generic/import'].includes(pathname)){
          const body=route.request().postDataJSON(),account=genericAccounts.find(a=>a.id===body.accountId)??body.newAccount;
          assert.equal(body.profile,'fixture');
          assert.match(account.id,/^[a-f0-9-]{36}$/);
          assert.equal(Buffer.from(body.file.base64,'base64').toString(),genericFile.buffer.toString());
          const prior=genericBatches.find(b=>b.accountId===account.id);
          const result={profile:'fixture',account:{id:account.id,name:account.name,currency:account.currency},sourceRows:1,distinctTrades:1,newTrades:prior?0:1,alreadySaved:prior?1:0,fileStatus:prior?'already-saved':'new',token:'fixture-import-token',results:[{row:2,instrument:'MES',entryTime:'2026-01-02T23:58:00Z',exitTime:'2026-01-03T00:02:00Z',gross:20,net:18,fees:1.2,commissions:0.8}]};
          if(genericDecisions){
            const before={entryPrice:100,exitPrice:102,quantity:2,gross:20,net:18,fees:1.2,commissions:0.8};
            Object.assign(result,{fileStatus:'new',changedTrades:1,editedChanges:1,identicalTrades:1,deletedTrades:1,replacesRemovedFile:true,overlaps:[{key:'manual::Broker',name:'Broker',trades:1,choice:null},{key:'manual::Copy',name:'Copy',trades:1,choice:'separate'}],
              changes:[{instrument:'MES',entryTime:'2026-01-02T23:58:00Z',edited:true,before,after:{...before,net:17.5,commissions:1.3}}]});
            if(pathname.endsWith('/import')){assert.equal(body.changedTrades,'update');assert.equal(body.confirmIdentical,true);assert.deepEqual(body.overlapChoices,{'manual::Broker':'separate'});genericOverlap={key:'manual::Broker',name:'Broker',choice:'separate',present:1,missing:0};}
          }
          if(pathname.endsWith('/import')){
            assert.equal(body.token,result.token);genericWrites++;
            if(!prior){
              const format=body.format.definition?{...body.format,id:'journal-format',version:1}:savedFormats.find(f=>f.id===body.format.id);
              genericAccounts.push({...result.account,sourceAccountName:'Generic Demo',marketRates:body.rememberMarketRates?body.marketRates:{},fixedValues:body.rememberFixedValues?body.fixedValues:{},format,formatId:format.id,formatVersion:format.version,lastImport:'2026-01-03T00:02:00Z'});
              genericBatches.push({id:'fixture-batch',accountId:account.id,filename:body.file.name,status:'active',sourceRows:1,importedAt:'2026-01-03T00:02:00Z'});
            }
            result.saved=true;
          }
          return route.fulfill({json:result});
        }
        if(pathname==='/api/csv/generic/batches'){
          const accountId=new URL(route.request().url()).searchParams.get('accountId');
          return route.fulfill({json:{profile:'fixture',accountId,batches:genericBatches.filter(b=>b.accountId===accountId)}});
        }
        if(pathname.startsWith('/api/csv/generic/batches/')){
          const body=route.request().postDataJSON(),batch=genericBatches.find(b=>b.accountId===body.accountId&&b.id===pathname.split('/')[5]);
          assert.ok(batch);assert.equal(body.profile,'fixture');
          const result={profile:'fixture',accountId:body.accountId,batchId:batch.id,action:body.action,filename:batch.filename,removedTrades:body.action==='exclude'?1:0,restoredTrades:body.action==='restore'?1:0,retainedTrades:0,token:'fixture-history-token'};
          if(pathname.endsWith('/apply')){assert.equal(body.token,result.token);genericHistoryWrites++;batch.status=body.action==='exclude'?'excluded':'active';result.saved=true;}
          return route.fulfill({json:result});
        }
        if(pathname==='/api/csv/generic/formats'){
          if(route.request().method()==='GET')return route.fulfill({json:{profile:'fixture',formats:savedFormats}});
          const body=route.request().postDataJSON(),old=savedFormats.find(t=>t.id===body.id);
          if(body.profile!=='fixture'||body.account!==undefined||body.files!==undefined||JSON.stringify(body.definition??{}).includes('Generic Demo'))errors.push('Invalid format scope or account-specific data');
          if(body.action!=='create'&&(!old||body.version!==old.version))return route.fulfill({status:400,json:{error:'Format changed'}});
          const format={id:old?.id??'fixture-format-'+(savedFormats.length+1),version:(old?.version??0)+1,name:body.name||old.name,definition:body.definition??old.definition,archived:body.action==='archive'};
          formatWrites++;savedFormats=[...savedFormats.filter(t=>t.id!==format.id),format];
          return route.fulfill({json:{profile:'fixture',format}});
        }
        if(pathname==='/api/csv/generic/availability'){
          if(route.request().method()==='POST'){
            const body=route.request().postDataJSON();
            if(body.profile!=='fixture'||typeof body.enabled!=='boolean')errors.push('Invalid generic CSV setting request');
            genericEnabled=body.enabled;genericSettingWrites++;
          }else if(route.request().method()!=='GET')errors.push('Unexpected generic availability request');
          return route.fulfill({json:{profile:'fixture',enabled:genericEnabled}});
        }
        if(pathname==='/api/csv/topstep/availability'){
          if(route.request().method()==='POST'){
            const body=route.request().postDataJSON();
            if(body.profile!=='fixture'||typeof body.enabled!=='boolean')errors.push('Invalid CSV setting request');
            if(failSetting){failSetting=false;return route.fulfill({status:400,json:{error:'Setting write failed'}});}
            importEnabled=body.enabled;settingWrites++;if(!body.enabled)backgroundWatches=backgroundWatches.map(w=>({...w,enabled:false}));
          }else if(route.request().method()!=='GET')errors.push('Unexpected availability request');
          return route.fulfill({json:{profile:'fixture',enabled:importEnabled??!!savedSettings}});
        }
        if(pathname==='/api/csv/topstep/folders'){
          folderReads++;
          return route.fulfill({json:{profile:'fixture',watches:backgroundWatches}});
        }
        if(['/mode','/browser-start','/browser-check','/browser-ingest'].some(action=>pathname==='/api/csv/topstep/folders'+action)){
          const body=route.request().postDataJSON(),name=body.sourceAccount,action=pathname.split('/').pop();
          if(body.profile!=='fixture'||![account,otherAccount].includes(name))errors.push('Invalid folder settings scope');
          const existing=backgroundWatches.find(w=>w.account===name);
          const watch=existing??{account:name,mode:'manual',enabled:false,folder:null,folderKey:null,lastScan:null,error:null,lastImport:null,pending:[]};
          if(action==='browser-check')return route.fulfill({json:{profile:'fixture',account:name,allowed:watch.mode==='browser'&&watch.enabled&&watch.browserOwner===body.browserOwner}});
          if(action==='mode'){
            if(!['manual','browser'].includes(body.mode))errors.push('Unexpected import mode');
            Object.assign(watch,{mode:body.mode,enabled:false,browserOwner:null});
          }else if(action==='browser-start'){
            if(watch.mode!=='browser'||!/^[a-f0-9]{32}$/.test(body.browserOwner))errors.push('Invalid browser start');
            Object.assign(watch,{enabled:true,browserOwner:body.browserOwner});browserStarts++;
          }else if(action==='browser-ingest'){
            if(!watch.enabled||watch.mode!=='browser'||watch.browserOwner!==body.browserOwner||importEnabled===false)errors.push('Import without active browser permission');
            const expected=name===account?{'orders.csv':orders(opening,partial,closing),'trades.csv':trades}:{'background-trades.csv':trades,'wrong.csv':orders(opening,partial,closing)};
            let unseen=false;
            for(const f of body.files??[]){
              if(!expected[f.name]||f.base64!==Buffer.from(expected[f.name]).toString('base64'))errors.push('Unexpected browser file or bytes '+f.name);
              const key=JSON.stringify([name,f.base64]);if(!uploaded.has(key)){uploaded.add(key);unseen=true;}
            }
            browserUploads++;
            if(unseen&&name===otherAccount)watch.pending=pendingRows();
            if(unseen&&name===account)browserSaved++;
            return route.fulfill({json:{profile:'fixture',account:name,watches:backgroundWatches,imported:unseen&&name===account}});
          }
          if(!existing)backgroundWatches.push(watch);
          return route.fulfill({json:{profile:'fixture',watches:backgroundWatches}});
        }
        if(pathname.startsWith('/api/csv/topstep/folders/')&&!['pending','ignore'].includes(pathname.split('/').pop())){
          errors.push('Retired folder endpoint called: '+pathname);
          return route.fulfill({status:404,json:{error:'Retired endpoint'}});
        }
        if(pathname==='/api/csv/topstep/folders/pending'){
          const body=route.request().postDataJSON();
          if(body.profile!=='fixture'||body.sourceAccount!==otherAccount||JSON.stringify(body.digests)!==JSON.stringify([backgroundDigest]))errors.push('Invalid pending review scope');
          backgroundReads++;
          return route.fulfill({json:{profile:'fixture',account:otherAccount,files:[{digest:backgroundDigest,name:'background-trades.csv',base64:Buffer.from(trades).toString('base64')}]}});
        }
        if(pathname==='/api/csv/topstep/folders/ignore'){
          const body=route.request().postDataJSON();
          if(body.profile!=='fixture'||body.sourceAccount!==otherAccount||body.digest!==invalidDigest)errors.push('Invalid pending ignore scope');
          backgroundWatches=backgroundWatches.map(w=>({...w,pending:w.pending.filter(p=>p.digest!==body.digest)}));ignoredPending++;
          return route.fulfill({json:{profile:'fixture',watches:backgroundWatches}});
        }
        if(pathname==='/api/csv/topstep'){
          topstepReads++;
          const activeFiles=batches.filter(b=>b.status==='active').length;
          const summary={name:account,positions:batches[2].status==='active'?2:1,records:7,start:Date.parse('2026-07-01T22:30:00Z'),
            end:Date.parse('2026-07-01T22:31:00Z'),activeFiles,removedFiles:3-activeFiles,lastImport:'2026-07-01T22:30:00Z',linked:accountLinked};
          return route.fulfill({json:{profile:'fixture',providerAccounts:[account],acknowledged,
            accounts:savedSettings?[{name:account,...savedSettings},{name:otherAccount,feeMode:'unknown',costs:{}}]:[],
            summaries:savedSettings?[summary,{name:otherAccount,positions:0,records:0,start:null,end:null,activeFiles:0,removedFiles:0,lastImport:null,linked:false}]:[]}});
        }
        if(pathname==='/api/csv/topstep/help'){
          acknowledged=true;
          return route.fulfill({json:{ok:true}});
        }
        if(['/api/csv/topstep/preview','/api/csv/topstep/import'].includes(pathname)){
          const body=route.request().postDataJSON();
          const settings={feeMode:body.feeMode,costs:body.costs};
          const hasTrades=(body.files??[]).some(f=>/trades\.csv$/.test(f.name));
          const hasOrders=(body.files??[]).some(f=>!/trades\.csv$/.test(f.name));
          const unresolved=hasTrades&&body.feeMode==='unknown';
          const missingCosts=!apiCostsComplete&&!hasTrades&&hasOrders&&!Object.values(body.costs??{}).some(r=>r.fee!==undefined&&r.commission!==undefined);
          const extraCosts=remainingMarket&&hasOrders&&!Object.entries(body.costs??{}).some(([key,r])=>JSON.parse(key)[1]==='MES'&&r.fee!==undefined&&r.commission!==undefined);
          if(pathname.endsWith('/preview')){
            ordinaryPreviews++;lastPreview=body;
            if(failSupplementPreview&&hasTrades){failSupplementPreview=false;return route.fulfill({status:400,json:{error:'Supplement preview unavailable. Retry.'}});}
          }
          const missingIssue=contract=>({reason:'Missing Orders costs',contract,count:1,action:'Import matching Trades or set fees and commissions per side in Trading cost settings.'});
          const issues=[...(unresolved?[{reason:'Trades fee interpretation required',contract:'MGCH5',count:1,action:'Choose whether reported fees include commissions.'}]:[]),
            ...(missingCosts?[missingIssue('MGCH5')]:[]),...(extraCosts?[missingIssue('MESH5')]:[])];
          const hadSaved=!!savedSettings;
          const fileResults=(body.files??[]).map(f=>({filename:f.name,sourceRows:f.name==='orders.csv'?3:2,status:hadSaved?'already-saved':'new'}));
          if(pathname.endsWith('/import')){
            if(staleCreate){staleCreate=false;return route.fulfill({status:400,json:{error:'Preview changed or no complete positions. Review the latest preview and retry.'}});}
            if(body.token!=='fixture-token'||body.sourceAccount!==account||body.profile!=='fixture'||body.records!==undefined||body.files?.length!==3)errors.push('Invalid journal request');
            // Both native File objects from the mocked folder and a manual upload
            // must transport their actual bytes, not collapsed browser records.
            const expected={'orders.csv':orders(opening,partial,closing),'trades.csv':trades,
              'disjoint.csv':orders(order('short',30,'Ask','Opening',210,1),order('cover',40,'Bid','Closing',208,1))};
            for(const file of body.files??[]){
              if(!Object.hasOwn(expected,file.name)||Buffer.from(file.base64,'base64').toString('base64')!==Buffer.from(expected[file.name]).toString('base64'))
                errors.push('Unexpected original file bytes: '+file.name);
              delete expected[file.name];
            }
            if(Object.keys(expected).length)errors.push('Missing original files');
            savedSettings=settings;writes++;
          }
          return route.fulfill({json:{settings,name:body.sourceAccount,net:134,token:'fixture-token',display:body.sourceAccount,accountId:44,scale:1,
            positions:unresolved||missingCosts||extraCosts?0:2,reported:quietAllSaved?2:1,estimated:quietAllSaved?0:1,matched:quietAllSaved?0:1,added:hadSaved?0:1,warnings:[],fileResults,issues}});
        }
        if(pathname==='/api/csv/topstep/batches'){
          const scope=url.searchParams.get('sourceAccount');
          if(route.request().method()!=='GET'||![account,otherAccount].includes(scope))errors.push('Unexpected history scope');
          historyReads++;
          if(failHistoryRead){failHistoryRead=false;return route.fulfill({status:503,json:{error:'Fixture history unavailable'}});}
          return route.fulfill({json:{batches:scope===account&&savedSettings?[...extraHistory,...batches,...(remoteLatest?[remoteLatest]:[])]:[]}});
        }
        const history=pathname.match(/^\/api\/csv\/topstep\/batches\/([^/]+)\/(preview|apply)$/);
        if(history){
          const batch=batches.find(b=>b.id===history[1]),body=route.request().postDataJSON();
          const excluding=body.action==='exclude';
          if(!savedSettings||!batch||body.profile!=='fixture'||body.sourceAccount!==account||
            !['exclude','restore'].includes(body.action)||route.request().method()!=='POST'){
            errors.push('Unexpected history request');
            return route.fulfill({status:400,json:{error:'Wrong scope'}});
          }
          if(batch.status!==(excluding?'active':'excluded'))return route.fulfill({status:400,json:{error:'File status changed. Select it again.'}});
          const changesPosition=batch.id==='batch-disjoint';
          const canRetain=historyCostsNeeded&&excluding&&batch.id==='batch-trades';
          const retaining=canRetain&&body.retainCosts===true;
          const needsCosts=canRetain&&!retaining;
          const costKey=JSON.stringify([account,'MGC']);
          const hasCosts=body.costs?.[costKey]?.fee==='0.75'&&body.costs?.[costKey]?.commission==='0.25';
          const confirmation=excluding&&batch.id==='batch-trades'?'separate':null;
          const token='fixture-history-'+batch.id+'-'+body.action+'-'+historyWrites+(retaining?'-retain':needsCosts&&hasCosts?'-costs':'');
          const result={batch,sourceAccount:account,action:body.action,token,
            sourceRecordsAdded:excluding?0:2,sourceRecordsRemoved:excluding?2:0,sourceRecordsChanged:0,
            removed:changesPosition&&excluding?1:0,restored:changesPosition&&!excluding?1:0,updated:needsCosts&&hasCosts?1:0,keptApi:0,retained:1,
            confirmation,retention:{positions:canRetain?1:0,enabled:retaining},issues:[],warnings:[],effects:changesPosition?[{id:'position',ticker:'MGC',enterTime:'2026-07-01T22:30:00Z',exitTime:'2026-07-01T22:31:00Z',action:excluding?'remove':'restore',
              beforeNet:excluding?18.5:null,afterNet:excluding?null:18.5,beforeFees:excluding?1:null,afterFees:excluding?null:1,beforeCommissions:excluding?0.5:null,afterCommissions:excluding?null:0.5}]:
              needsCosts&&hasCosts?[{id:'position',ticker:'MGC',enterTime:'2026-07-01T22:30:00Z',exitTime:'2026-07-01T22:31:00Z',action:'update',beforeNet:18.5,afterNet:18,beforeFees:1,afterFees:1.5,beforeCommissions:0.5,afterCommissions:0.5}]:[]};
          if(history[2]==='preview'){
            historyPreviews++;
            if(body.token!==undefined)errors.push('Unexpected preview token');
            if(blockPreview)return route.fulfill({json:{...result,token:null,blocked:{message:'A file-only position has notes. Review the affected trade. No changes saved.',report:null}}});
            if(needsCosts&&!hasCosts)return route.fulfill({json:{...result,token:null,blocked:{
              message:'Removing this file would also remove its trading cost evidence. Enter the actual historical rates.',
              report:{settings:{feeMode:'separate',costs:{}},issues:[{contract:'MGCH5',reason:'Missing Orders costs',count:1}],warnings:[]}}}});
            return route.fulfill({json:result});
          }
          if(body.token!==token||confirmation&&body.confirmedFeeMode!==confirmation||needsCosts&&!hasCosts)errors.push('History mutation without exact preview/confirmation');
          if(staleApply){staleApply=false;return route.fulfill({status:400,json:{error:'File history preview changed. Review the new preview and confirm again.'}});}
          historyWrites++;
          batch.status=excluding?'excluded':'active';batch.excludedAt=excluding?'2026-07-01T22:32:00Z':null;
          return route.fulfill({json:{...result,batch,applied:true}});
        }
        if (pathname === '/api/csv-test/accounts' && route.request().method() === 'GET') {
          return route.fulfill({json: {accounts: []}});
        }
      }
      errors.push('Unexpected network request: ' + pathname);
      return route.abort();
    });
    await page.goto(origin);
    const checkbox=page.getByRole('region',{name:'Topstep provider settings'}).getByRole('checkbox',{name:'Enable CSV import'});
    const genericCheckbox=page.getByRole('region',{name:'Generic CSV provider settings'}).getByRole('checkbox',{name:'Enable CSV import'});
    const menuItem=page.getByRole('link',{name:'CSV import',exact:true});
    const providerSettings=page.getByRole('link',{name:'Settings',exact:true});
    await checkbox.waitFor();await page.waitForFunction(()=>!document.querySelector('input[type=checkbox]').disabled);
    assert.equal(await checkbox.isChecked(),false);
    assert.equal(await menuItem.count(),0);
    assert.equal(await page.getByRole('heading',{name:'New CSV account'}).count(),0);
    assert.equal(await page.getByRole('button',{name:'TopstepX import guide',exact:true}).count(),0);
    // The generic provider can independently reveal Tools, with no Topstep
    // account/folder fetch and no attempt to reinterpret a recognized export.
    await genericCheckbox.waitFor();
    assert.equal(await genericCheckbox.isChecked(),false);
    await genericCheckbox.click();
    await menuItem.waitFor();
    assert.equal(genericEnabled,true);
    assert.equal(importEnabled,null);
    await page.reload();
    await menuItem.waitFor();
    assert.equal(await genericCheckbox.isChecked(),true);
    assert.equal(await checkbox.isChecked(),false);
    await menuItem.click();
    const genericOnlyGroup=page.getByRole('region',{name:'Generic CSV imports'});
    const genericOnlyWorkspace=page.locator('[aria-label="CSV import workspace"]');
    const genericOnlyWizard=page.getByRole('dialog',{name:'New generic CSV account',exact:true});
    await genericOnlyGroup.waitFor();
    assert.equal(await page.getByRole('region',{name:'TopstepX CSV imports'}).count(),0);
    assert.equal(await page.getByText('Isolated test accounts',{exact:true}).count(),0);
    assert.equal(topstepReads,0);assert.equal(folderReads,0);
    await genericOnlyWorkspace.evaluate(el=>{
      const dt=new DataTransfer();
      dt.items.add(new File(['Symbol,OpenDate,CloseDate,OpenPrice,ClosePrice,Qty,Side\nMES,2026-01-01T10:00Z,2026-01-01T11:00Z,100,101,1,Long'],'generic-only.csv',{type:'text/csv'}));
      el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
    });
    await genericOnlyWizard.getByLabel('Account name',{exact:true}).waitFor();
    await genericOnlyWizard.getByRole('button',{name:'Cancel',exact:true}).click();
    await genericOnlyWizard.waitFor({state:'hidden'});
    await genericOnlyGroup.locator('input[type=file]').setInputFiles({name:'orders.csv',mimeType:'text/csv',buffer:Buffer.from(orders(opening,partial,closing))});
    await genericOnlyWizard.getByRole('alert').getByText(/Enable CSV import for Topstep in provider settings/).waitFor();
    await genericOnlyWizard.getByRole('button',{name:'Cancel',exact:true}).click();
    await genericOnlyWizard.waitFor({state:'hidden'});
    assert.equal(topstepReads,0);assert.equal(folderReads,0);assert.equal(writes,0);
    await providerSettings.click();
    await genericCheckbox.click();
    await menuItem.waitFor({state:'detached'});
    assert.equal(genericEnabled,false);assert.equal(genericSettingWrites,2);
    failSetting=true;
    await checkbox.click();
    await page.getByRole('alert').getByText(/Could not save CSV import setting/).waitFor();
    assert.equal(await checkbox.isChecked(),false);
    assert.equal(await menuItem.count(),0);
    await checkbox.click();await menuItem.waitFor();
    assert.equal(importEnabled,true);
    assert.equal(await checkbox.isChecked(),true);
    assert.equal(await page.getByRole('heading',{name:'New CSV account'}).count(),0);
    const open=()=>menuItem.click();
    await open();
    const providerGroup=page.getByRole('region',{name:'TopstepX CSV imports'});
    await providerGroup.getByRole('heading',{name:'TopstepX',exact:true}).waitFor();
    const dropHelp=page.getByRole('button',{name:'About CSV drag and drop',exact:true});
    const dropNote=page.getByRole('note').filter({hasText:'Drop CSV files on an existing account tile'});
    await dropHelp.waitFor();
    assert.equal(await dropHelp.innerText(),'?');
    assert.equal(await dropHelp.evaluate(el=>el.parentElement?.previousElementSibling?.textContent),'CSV import');
    assert.equal(await dropHelp.getAttribute('aria-expanded'),'false');
    assert.equal(await dropNote.count(),0);
    const beforeDropHelp=[ordinaryPreviews,writes,historyWrites,settingWrites];
    await dropHelp.click();
    await dropNote.waitFor();
    assert.match(await dropNote.innerText(),/New CSV account to create one/);
    assert.match(await dropNote.innerText(),/Drop files elsewhere in the CSV import view/);
    assert.match(await dropNote.innerText(),/identifies the account when possible, or asks you to choose/);
    assert.match(await dropNote.innerText(),/wizard asks for any missing information/);
    assert.equal(await dropHelp.getAttribute('aria-expanded'),'true');
    await page.keyboard.press('Escape');
    await dropNote.waitFor({state:'hidden'});
    assert.equal(await dropHelp.getAttribute('aria-expanded'),'false');
    assert.equal(await dropHelp.evaluate(el=>el===document.activeElement),true);
    assert.deepEqual([ordinaryPreviews,writes,historyWrites,settingWrites],beforeDropHelp);
    const guideTrigger=providerGroup.getByRole('button',{name:'TopstepX import guide',exact:true});
    const guide=page.getByRole('dialog',{name:'Import TopstepX history'});
    const comparison=guide.getByRole('table',{name:'Orders and Trades CSV comparison'});
    await guideTrigger.waitFor();
    assert.equal(await guideTrigger.innerText(),'?');
    assert.equal(await guideTrigger.getAttribute('aria-haspopup'),'dialog');
    assert.equal(await guideTrigger.evaluate(el=>el.previousElementSibling?.textContent),'TopstepX');
    assert.equal(await guide.count(),0);
    assert.equal(await page.getByText('Prefer Trades',{exact:true}).count(),0);
    const tile=page.locator('[aria-label="CSV accounts"]').locator('div').filter({has:page.getByRole('heading',{name:'New CSV account',exact:true})}).last();
    const tileInput=tile.locator('input[type=file]');
    const wizard=page.getByRole('dialog',{name:'New CSV account'});
    const alerts=page.getByRole('alert');
    const popup=()=>wizard.getByRole('button',{name:'Continue',exact:true}).click();
    const cancel=async()=>{await wizard.getByRole('button',{name:'Cancel',exact:true}).click();await wizard.waitFor({state:'hidden'});};
    const csv=(name,content)=>({name,mimeType:'text/csv',buffer:Buffer.from(content)});
    const ordersFile=csv('orders.csv',orders(opening,partial,closing)),tradesFile=csv('trades.csv',trades);
    const disjoint=csv('disjoint.csv',orders(order('short',30,'Ask','Opening',210,1),order('cover',40,'Bid','Closing',208,1)));
    const workspace=page.locator('[aria-label="CSV import workspace"]');
    const newDropTile=page.locator('[data-csv-drop-tile="new"]');
    const routeDialog=page.getByRole('dialog',{name:'Import dropped CSV files'});
    const cancelRoute=async()=>{await routeDialog.getByRole('button',{name:'Cancel'}).click();await routeDialog.waitFor({state:'hidden'});};
    const drop=async(target,files,{hover=false}={})=>target.evaluate((el,{files,hover})=>{
      const dt=new DataTransfer();
      for(const f of files)dt.items.add(new File([f.content],f.name,{type:f.type}));
      el.dispatchEvent(new DragEvent(hover?'dragover':'drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
    },{files:files.map(f=>({name:f.name,content:f.buffer.toString(),type:f.mimeType})),hover});
    // Generic CSV uses a peer provider group and the same file-first interaction.
    // The first iteration is read-only: no new accounts, template or journal writes.
    const genericGroup=page.getByRole('region',{name:'Generic CSV imports'});
    const genericTile=genericGroup.locator('[data-csv-drop-tile="generic-new"]');
    const genericWizard=page.getByRole('dialog',{name:'New generic CSV account',exact:true});
    const genericFile=csv('generic.csv','Symbol,OpenDate,CloseDate,OpenPrice,ClosePrice,Qty,Side,Gross P/L,Fees,Commissions,Account,Currency\nMES,2026-01-02T23:58:00Z,2026-01-03T00:02:00Z,100,102,2,Long,20,1.2,0.8,Generic Demo,USD');
    assert.equal(await genericGroup.count(),0,'Topstep-only workspace hides generic tiles');
    await drop(workspace,[genericFile]);
    await routeDialog.getByRole('alert').getByText(/Unrecognized or ambiguous/).waitFor();
    assert.equal(await routeDialog.getByRole('button',{name:'Map generic CSV',exact:true}).count(),0);
    await cancelRoute();
    await providerSettings.click();
    await genericCheckbox.click();
    await page.waitForFunction(()=>{const el=document.querySelector('[aria-label="Generic CSV provider settings"] input');return el?.checked&&!el.disabled;});
    assert.equal(await checkbox.isChecked(),true);
    await open();
    await providerGroup.waitFor();
    const beforeGeneric=[ordinaryPreviews,writes,historyWrites,settingWrites];
    await genericGroup.getByRole('heading',{name:'Generic CSV',exact:true}).waitFor();
    await genericTile.getByRole('button',{name:'Select CSV file',exact:true}).waitFor();
    await genericTile.locator('input[type=file]').setInputFiles(genericFile);
    await genericWizard.getByLabel('Account name',{exact:true}).waitFor();
    assert.equal(await genericWizard.getByLabel('Account name',{exact:true}).inputValue(),'Generic Demo');
    assert.equal(await genericWizard.getByLabel('P/L and cost currency (if known)',{exact:true}).inputValue(),'USD');
    await genericWizard.getByRole('button',{name:'Continue',exact:true}).click();
    const instrumentMap=genericWizard.getByLabel('Instrument',{exact:true});
    await instrumentMap.waitFor();
    assert.equal(await instrumentMap.inputValue(),'column:Symbol');
    assert.equal(await genericWizard.getByLabel('Entry time',{exact:true}).inputValue(),'column:OpenDate');
    assert.equal(await genericWizard.getByLabel('Fees (excluding commissions)',{exact:true}).inputValue(),'none');
    // Explicitly identify fees as excluding commissions. Review preserves
    // missing information rather than estimating it.
    await genericWizard.getByLabel('Fees (excluding commissions)',{exact:true}).selectOption('column:Fees');
    const noFormatQuestions=async()=>{
      for(const name of ['Number interpretation','Date interpretation','Trading cost interpretation','Source time zone','Source decimal separator','Source date format','Source trading cost sign'])
        assert.equal(await genericWizard.getByLabel(name,{exact:true}).count(),0,'Unnecessary format question: '+name);
    };
    await noFormatQuestions();
    await instrumentMap.selectOption('fixed');
    await genericWizard.getByLabel('Instrument fixed value',{exact:true}).fill('ES');
    await genericWizard.getByRole('button',{name:'Review',exact:true}).click();
    const mapped=genericWizard.getByRole('table',{name:'Mapped trade preview'});
    await mapped.waitFor();
    await mapped.getByRole('cell',{name:'ES',exact:true}).waitFor();
    await mapped.getByRole('cell',{name:'18.00 USD',exact:true}).waitFor();
    await mapped.getByText('03.01.2026 00:58',{exact:true}).waitFor();
    await mapped.getByText('03.01.2026 01:02',{exact:true}).waitFor();
    assert.equal(await genericWizard.getByRole('button',{name:/Import to journal|Save account/}).count(),0);
    await genericWizard.getByRole('button',{name:'Back',exact:true}).click();
    assert.equal(await instrumentMap.inputValue(),'fixed');
    assert.equal(await genericWizard.getByLabel('Instrument fixed value',{exact:true}).inputValue(),'ES');
    await page.setViewportSize({width:390,height:844});
    const genericBounds=await genericWizard.boundingBox();
    assert.ok(genericBounds&&genericBounds.x>=0&&genericBounds.x+genericBounds.width<=390,'Generic wizard fits mobile viewport');
    await genericWizard.getByRole('button',{name:'Review',exact:true}).click();
    await mapped.waitFor();
    await genericWizard.getByRole('button',{name:'Close',exact:true}).click();
    await genericWizard.waitFor({state:'hidden'});
    await page.setViewportSize({width:1280,height:720});
    // Named providers share a report format but are separate importers: own
    // setting, row, icon and accounts. Only a name, time zone and costs are asked.
    const performance=csv('Performance.csv','symbol,_priceFormat,_priceFormatType,_tickSize,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,duration\nMESZ6,-2,0,0.25,104,103,1,6002.00,6000.00,$(10.00),12/18/2026 09:40:00,12/18/2026 09:35:00,5min');
    providerFile=performance.buffer.toString();
    const chooser=page.getByRole('dialog',{name:'Import CSV',exact:true});
    await genericTile.locator('input[type=file]').setInputFiles(performance);
    await chooser.getByRole('alert').getByText(/Turn on CSV import for your provider in Settings first/).waitFor();
    await chooser.getByRole('button',{name:'Cancel',exact:true}).click();
    const providerToggle=label=>page.getByRole('region',{name:label+' provider settings'}).getByRole('checkbox',{name:'Enable CSV import'});
    const tradeifyRow=page.getByRole('region',{name:'Tradeify CSV imports'}),tradovateRow=page.getByRole('region',{name:'Tradovate CSV imports'});
    await providerSettings.click();
    for(const label of ['Tradeify','Tradovate']){await providerToggle(label).click();await page.waitForFunction(name=>{const el=document.querySelector('[aria-label="'+name+' provider settings"] input');return el?.checked&&!el.disabled;},label);}
    assert.deepEqual(namedProviders,{tradeify:true,tradovate:true});
    await menuItem.click();
    await tradeifyRow.waitFor();await tradovateRow.waitFor();await genericGroup.waitFor();
    // A recognized file dropped on the wrong row asks which provider it is for.
    await genericTile.locator('input[type=file]').setInputFiles(performance);
    await chooser.getByRole('region',{name:'Choose provider'}).getByRole('button',{name:'Tradeify',exact:true}).waitFor();
    assert.equal(await chooser.getByRole('region',{name:'Choose provider'}).getByRole('button').count(),2);
    await chooser.getByRole('button',{name:'Cancel',exact:true}).click();
    const providerWizard=page.getByRole('dialog',{name:'New Tradeify account',exact:true});
    await tradeifyRow.locator('input[type=file]').setInputFiles(genericFile);
    await providerWizard.getByRole('alert').getByText(/not a Tradovate Performance or Position History report or a NinjaTrader Trades export/).waitFor();
    await providerWizard.getByRole('button',{name:'Cancel',exact:true}).click();
    if(process.env.RR_CSV_SHOT)await page.screenshot({path:process.env.RR_CSV_SHOT+'-rows.png'});
    // A prop firm account can also come from NinjaTrader, which reports costs.
    await tradeifyRow.locator('input[type=file]').setInputFiles(csv('NinjaTrader Grid.csv','Trade number,Instrument,Account,Strategy,Market pos.,Qty,Entry price,Exit price,Entry time,Exit time,Entry name,Exit name,Profit,Cum. net profit,Commission,Clearing Fee,Exchange Fee,IP Fee,NFA Fee,MAE,MFE,ETD,Bars,\n1,MES 12-26,EVAL-1,,Long,1,6000.25,6001.25,12/18/2026 9:30:00 AM,12/18/2026 9:31:00 AM,E,X,$3.76,$3.76,$0.62,$0.10,$0.35,$0.15,$0.02,$0.00,$0.00,$0.00,1,'));
    await providerWizard.getByText(/Profit in this file is already after costs/).waitFor();
    assert.equal(await providerWizard.getByLabel('Account name',{exact:true}).inputValue(),'EVAL-1');
    assert.equal(await providerWizard.getByRole('region',{name:'Market trading costs'}).count(),0,'reported costs are not asked for');
    await providerWizard.getByLabel('Time zone in the file',{exact:true}).fill('Europe/Oslo');
    assert.equal(await providerWizard.getByRole('button',{name:'Review import',exact:true}).isEnabled(),true);
    await providerWizard.getByRole('button',{name:'Cancel',exact:true}).click();
    await tradeifyRow.locator('input[type=file]').setInputFiles(performance);
    await providerWizard.getByLabel('Account name',{exact:true}).fill('Prop fixture');
    assert.equal(await providerWizard.getByText('Map columns',{exact:true}).count(),0);
    const providerReview=providerWizard.getByRole('button',{name:'Review import',exact:true});
    assert.equal(await providerReview.isEnabled(),false);
    await providerWizard.getByLabel('Time zone in the file',{exact:true}).fill('America/New_York');
    await providerWizard.getByLabel('MESZ6 fees round-trip rate',{exact:true}).fill('0.74');
    assert.equal(await providerReview.isEnabled(),false,'missing costs are never assumed');
    await providerWizard.getByLabel('MESZ6 commissions round-trip rate',{exact:true}).fill('0.50');
    if(process.env.RR_CSV_SHOT)await page.screenshot({path:process.env.RR_CSV_SHOT+'-tradeify.png'});
    await page.setViewportSize({width:390,height:844});
    const providerBounds=await providerWizard.boundingBox();
    assert.ok(providerBounds&&providerBounds.x>=0&&providerBounds.x+providerBounds.width<=390,'Provider import fits mobile viewport');
    await page.setViewportSize({width:1280,height:720});
    await providerReview.click();
    await providerWizard.getByText('-11.24 USD',{exact:true}).first().waitFor();
    await providerWizard.getByRole('button',{name:'Import to journal',exact:true}).click();
    await providerWizard.waitFor({state:'hidden'});
    await tradeifyRow.getByRole('heading',{name:'Prop fixture',exact:true}).waitFor();
    assert.equal(await tradovateRow.getByRole('heading',{name:'Prop fixture'}).count(),0);
    assert.equal(await genericGroup.getByRole('heading',{name:'Prop fixture'}).count(),0);
    await tradeifyRow.getByRole('button',{name:'Settings for Prop fixture'}).click();
    const providerAccount=page.getByRole('dialog',{name:'Tradeify account · Prop fixture'});
    assert.equal(await providerAccount.getByText('Format revision',{exact:true}).count(),0);
    await providerAccount.getByLabel('Time zone in the file',{exact:true}).fill('America/Chicago');
    await providerAccount.getByRole('button',{name:'Save time zone',exact:true}).click();
    await providerAccount.getByRole('status').getByText(/Time zone saved/).waitFor();
    assert.equal(genericAccounts[0].format.definition.conventions.zone,'America/Chicago');
    await providerAccount.getByRole('button',{name:'Close',exact:true}).last().click();
    genericAccounts=[];
    await providerSettings.click();
    for(const label of ['Tradeify','Tradovate']){await providerToggle(label).click();await page.waitForFunction(name=>{const el=document.querySelector('[aria-label="'+name+' provider settings"] input');return el&&!el.checked&&!el.disabled;},label);}
    await menuItem.click();await genericGroup.waitFor();
    assert.equal(await tradeifyRow.count(),0);
    // The usual decimal-comma file, unambiguous source dates and negative
    // trading costs are handled without any extra settings or questions.
    const europeanFile=csv('european.csv','Symbol;OpenDate;CloseDate;OpenPrice;ClosePrice;Qty;Side;Gross P/L;Fees;Commissions;Account;Currency\nMES;13/04/2026 10:00Z;13/04/2026 11:00Z;1.234,50;1.235,50;2;Long;20,00;-1,20;-0,80;Generic Demo;USD');
    const openGenericMapping=async file=>{
      await genericTile.locator('input[type=file]').setInputFiles(file);
      await genericWizard.getByLabel('Account name',{exact:true}).waitFor();
      await genericWizard.getByRole('button',{name:'Continue',exact:true}).click();
      await instrumentMap.waitFor();
      await genericWizard.getByLabel('Fees (excluding commissions)',{exact:true}).selectOption('column:Fees');
    };
    await openGenericMapping(europeanFile);
    await noFormatQuestions();
    await genericWizard.getByRole('button',{name:'Review',exact:true}).click();
    await mapped.getByRole('cell',{name:'18.00 USD',exact:true}).waitFor();
    await mapped.getByText('1234.5',{exact:true}).waitFor();
    await mapped.getByText('13.04.2026 12:00',{exact:true}).waitFor();
    await genericWizard.getByRole('button',{name:'Close',exact:true}).click();
    await genericWizard.waitFor({state:'hidden'});
    // A genuinely ambiguous file shows real values and both interpretations.
    // Explicit answers are required; mixed signs never silently become charges.
    const ambiguousFile=csv('ambiguous.csv','Symbol;OpenDate;CloseDate;OpenPrice;ClosePrice;Qty;Side;Gross P/L;Fees;Commissions;Account;Currency\nMES;03/04/2026 10:00;03/04/2026 11:00;1,234;1,235;2;Long;20;1;-1;Generic Demo;USD');
    await openGenericMapping(ambiguousFile);
    const numberQuestion=genericWizard.getByLabel('Number interpretation',{exact:true});
    const dateQuestion=genericWizard.getByLabel('Date interpretation',{exact:true});
    const costQuestion=genericWizard.getByLabel('Trading cost interpretation',{exact:true});
    const zoneQuestion=genericWizard.getByLabel('Source time zone',{exact:true});
    await numberQuestion.waitFor();
    assert.deepEqual(await numberQuestion.locator('option').allTextContents(),['Choose interpretation','1234 (comma separates thousands)','1.234 (comma is decimal)']);
    assert.deepEqual(await dateQuestion.locator('option').allTextContents(),['Choose interpretation','03.04.2026 (day / month / year)','04.03.2026 (month / day / year)']);
    assert.equal(await costQuestion.count(),0);
    await genericWizard.getByRole('button',{name:'Review',exact:true}).click();
    await genericWizard.getByRole('alert').getByText(/interpret the example number/).waitFor();
    await numberQuestion.selectOption('comma');
    await dateQuestion.selectOption('dmy');
    await zoneQuestion.fill('UTC');
    await costQuestion.waitFor();
    assert.deepEqual(await costQuestion.locator('option').allTextContents(),['Choose interpretation','Positive amounts, e.g. 1','Negative amounts, e.g. -1']);
    await costQuestion.selectOption('positive');
    await genericWizard.getByRole('button',{name:'Review',exact:true}).click();
    await genericWizard.getByRole('alert').getByText(/Trading cost sign disagrees/).waitFor();
    await genericWizard.getByRole('button',{name:'Back',exact:true}).click();
    assert.equal(await numberQuestion.inputValue(),'comma');
    assert.equal(await dateQuestion.inputValue(),'dmy');
    assert.equal(await zoneQuestion.inputValue(),'UTC');
    await genericWizard.getByLabel('Commissions',{exact:true}).selectOption('fixed');
    await genericWizard.getByLabel('Commissions fixed value',{exact:true}).fill('1');
    assert.equal(await costQuestion.count(),0);
    await genericWizard.getByRole('button',{name:'Review',exact:true}).click();
    await mapped.getByText('1.234',{exact:true}).waitFor();
    await mapped.getByText('03.04.2026 12:00',{exact:true}).waitFor();
    await mapped.getByRole('cell',{name:'18.00 USD',exact:true}).waitFor();
    await genericWizard.getByRole('button',{name:'Close',exact:true}).click();
    await genericWizard.waitFor({state:'hidden'});
    // Workspace drops offer a deliberate generic mapping only after a
    // single structurally valid non-Topstep file is recognized.
    await drop(workspace,[genericFile]);
    await routeDialog.getByRole('button',{name:'Map generic CSV',exact:true}).click();
    await genericWizard.getByLabel('Account name',{exact:true}).waitFor();
    await genericWizard.getByRole('button',{name:'Cancel',exact:true}).click();
    await genericWizard.waitFor({state:'hidden'});
    await drop(genericTile,[genericFile],{hover:true});
    assert.ok((await genericTile.getAttribute('class')).includes('border-accent'));
    await drop(genericTile,[genericFile]);
    await genericWizard.getByLabel('Account name',{exact:true}).waitFor();
    assert.equal(await routeDialog.count(),0);
    await genericWizard.getByRole('button',{name:'Cancel',exact:true}).click();
    await genericWizard.waitFor({state:'hidden'});
    // Known Topstep files cannot be deliberately remapped as generic.
    await drop(genericTile,[ordersFile]);
    await genericWizard.getByRole('alert').getByText(/recognized TopstepX export/).waitFor();
    await genericWizard.getByRole('button',{name:'Cancel',exact:true}).click();
    await genericWizard.waitFor({state:'hidden'});
    assert.deepEqual([ordinaryPreviews,writes,historyWrites,settingWrites],beforeGeneric);
    assert.equal(formatWrites,0,'Preview and cancel never save a template');
    // Store a reusable format from a fully validated preview.
    await openGenericMapping(genericFile);
    await genericWizard.getByRole('button',{name:'Review',exact:true}).click();
    await mapped.getByRole('cell',{name:'18.00 USD',exact:true}).waitFor();
    await genericWizard.getByLabel('Format name',{exact:true}).fill('Fixture broker');
    await genericWizard.getByRole('button',{name:'Save format',exact:true}).click();
    await genericWizard.getByRole('status').getByText(/Format saved/).waitFor();
    assert.equal(formatWrites,1);
    assert.equal(savedFormats[0].definition.mapping.fees.column,'Fees');
    await genericWizard.getByRole('button',{name:'Close',exact:true}).click();
    await genericWizard.waitFor({state:'hidden'});
    // New account and filename: reuse the mapping without another mapping step.
    const secondGeneric=csv('another-account-export.csv',genericFile.buffer.toString().replace('Generic Demo','Other Generic'));
    await genericTile.locator('input[type=file]').setInputFiles(secondGeneric);
    await genericWizard.getByLabel('CSV format',{exact:true}).waitFor().catch(async error=>{console.error('Recognized format dialog:',await genericWizard.innerText().catch(()=>'<closed>'),'saved format:',JSON.stringify(savedFormats));throw error;});
    assert.equal(await genericWizard.getByLabel('CSV format',{exact:true}).inputValue(),savedFormats[0].id);
    assert.equal(await genericWizard.getByLabel('Account name',{exact:true}).inputValue(),'Other Generic');
    await genericWizard.getByRole('button',{name:'Continue',exact:true}).click();
    await mapped.getByRole('cell',{name:'18.00 USD',exact:true}).waitFor();
    assert.equal(await instrumentMap.count(),0);
    await genericWizard.getByRole('button',{name:'Back',exact:true}).click();
    await genericWizard.getByLabel('Commissions',{exact:true}).selectOption('fixed');
    await genericWizard.getByLabel('Commissions fixed value',{exact:true}).fill('0.8');
    await genericWizard.getByRole('button',{name:'Review',exact:true}).click();
    await genericWizard.getByRole('button',{name:'Save new format version',exact:true}).click();
    await genericWizard.getByRole('status').getByText(/Format saved/).waitFor();
    assert.equal(formatWrites,2);
    assert.deepEqual(savedFormats[0].definition.mapping.commissions,{mode:'fixed'});
    await genericWizard.getByRole('button',{name:'Close',exact:true}).click();
    await genericWizard.waitFor({state:'hidden'});
    await genericTile.locator('input[type=file]').setInputFiles(secondGeneric);
    await genericWizard.getByLabel('CSV format',{exact:true}).waitFor();
    await genericWizard.getByRole('button',{name:'Continue',exact:true}).click();
    await genericWizard.getByLabel('Commissions fixed value',{exact:true}).waitFor();
    assert.equal(await genericWizard.getByLabel('Commissions fixed value',{exact:true}).inputValue(),'');
    await genericWizard.getByRole('button',{name:'Cancel',exact:true}).click();
    await genericWizard.waitFor({state:'hidden'});
    // Management reloads the server-backed list, supports rename and archive,
    // and restores a format without changing its mapping or trade data.
    await providerSettings.click();
    const formatManager=page.getByRole('region',{name:'Saved CSV formats'});
    await formatManager.getByRole('button',{name:'Settings for Fixture broker'}).click();
    const formatDialog=page.getByRole('dialog',{name:'CSV format · Fixture broker'});
    await formatDialog.getByLabel('Format name',{exact:true}).fill('Renamed broker');
    await formatDialog.getByRole('button',{name:'Save name'}).click();
    await formatDialog.waitFor({state:'hidden'});
    await page.reload();
    await formatManager.getByRole('button',{name:'Settings for Renamed broker'}).click();
    const renamedDialog=page.getByRole('dialog',{name:'CSV format · Renamed broker'});
    await renamedDialog.getByRole('button',{name:'Archive format'}).click();
    await renamedDialog.waitFor({state:'hidden'});
    await formatManager.getByText('Archived formats (1)',{exact:true}).click();
    await formatManager.getByRole('button',{name:'Settings for Renamed broker'}).click();
    await renamedDialog.getByRole('button',{name:'Restore format'}).click();
    await renamedDialog.waitFor({state:'hidden'});
    assert.equal(formatWrites,5);
    assert.equal(savedFormats[0].archived,false);
    assert.deepEqual([ordinaryPreviews,writes,historyWrites,settingWrites],beforeGeneric);

    await genericCheckbox.click();
    await page.waitForFunction(()=>{const el=document.querySelector('[aria-label="Generic CSV provider settings"] input');return el&&!el.checked&&!el.disabled;});
    assert.equal(await checkbox.isChecked(),true);
    assert.equal(await menuItem.count(),1,'Disabling generic does not hide the Topstep tool');
    await open();
    await providerGroup.waitFor();
    assert.equal(await genericGroup.count(),0);
    assert.equal(genericSettingWrites,4);
    // New tile accepts direct drops without involving the workspace router.
    await newDropTile.waitFor();
    await drop(newDropTile,[ordersFile],{hover:true});
    assert.ok((await newDropTile.getAttribute('class')).includes('border-accent'));
    assert.equal(await page.getByText('Drop CSV files to import',{exact:true}).count(),0);
    await drop(newDropTile,[ordersFile]);
    await wizard.getByRole('combobox',{name:'Topstep account'}).waitFor();
    assert.equal(await routeDialog.count(),0);
    assert.equal(await wizard.getByRole('combobox',{name:'Topstep account'}).inputValue(),account);
    await drop(workspace,[tradesFile]);
    assert.equal(await routeDialog.count(),0);
    await cancel();
    // A background drop highlights only during drag, detects Orders and starts
    // the existing new-account wizard with no extra destination-selection step.
    await drop(workspace,[ordersFile],{hover:true});
    await page.getByText('Drop CSV files to import',{exact:true}).waitFor();
    await drop(workspace,[ordersFile]);
    await wizard.getByRole('combobox',{name:'Topstep account'}).waitFor();
    assert.equal(await page.getByText('Drop CSV files to import',{exact:true}).count(),0);
    await cancel();
    // Account-less Trades with no saved CSV accounts enters the new-account
    // wizard, where account identity must still be typed explicitly.
    await drop(workspace,[tradesFile]);
    await wizard.getByLabel('Topstep account name').waitFor();
    assert.equal(await wizard.getByLabel('Topstep account name').inputValue(),'');
    await cancel();
    // An unsupported export mixed with a valid file is rejected as a whole.
    await drop(workspace,[ordersFile,csv('unsupported.csv','not,a,topstep,header\n1,2,3,4')]);
    await routeDialog.getByRole('alert').getByText(/Unrecognized or ambiguous/).waitFor();
    assert.equal(await routeDialog.getByRole('button',{name:'Continue'}).count(),0);
    await cancelRoute();
    assert.equal(writes,0);assert.equal(ordinaryPreviews,0);
    // The new-account tile is the initial action: no account mapping, guide
    // modal, folder picker or generic staging view interrupts the file picker.
    await tile.getByRole('button',{name:'Select CSV file',exact:true}).waitFor();
    assert.equal(await tile.locator('img[src="/assets/img/topstep.png"]').count(),1);
    assert.equal(await page.getByRole('dialog').count(),0);
    assert.equal(await page.getByRole('button',{name:'Choose folder'}).count(),0);
    assert.equal(await page.getByRole('combobox',{name:'Trades export account'}).count(),0);
    await guideTrigger.click();
    await guide.waitFor();
    await guide.getByText('Prefer Trades',{exact:true}).waitFor();
    await guide.getByText(/import both exports for the same account and dates/).waitFor();
    assert.deepEqual(await comparison.getByRole('columnheader').allTextContents(),['Feature','Orders','Trades']);
    for(const [label,ordersValue,tradesValue] of [
      ['Account name','Included','Not included'],
      ['Completed trades','Reconstructed','Reported'],
      ['Gross P/L','Calculated','Reported'],
      ['Fees & commissions','Need rates or matching evidence','Reported'],
      ['Order history','Included','Not included'],
    ]){
      const row=comparison.getByRole('row').filter({has:page.getByRole('rowheader',{name:label,exact:true})});
      assert.deepEqual(await row.getByRole('cell').allTextContents(),[ordersValue,tradesValue]);
    }
    await guide.getByRole('button',{name:'Close',exact:true}).click();
    await guide.waitFor({state:'hidden'});
    assert.equal(acknowledged,true);
    assert.equal(await guideTrigger.evaluate(el=>document.activeElement===el),true);
    assert.equal(writes,0);assert.equal(ordinaryPreviews,0);
    // Unrecognized/malformed files and cancellation create no account.
    await tileInput.setInputFiles(csv('invalid.csv','bad,header\n1,2'));
    await wizard.getByRole('alert').getByText(/Unrecognized or ambiguous/).waitFor();
    assert.equal(await wizard.getByRole('button',{name:'Continue'}).isEnabled(),false);
    await cancel();
    assert.equal(writes,0);assert.equal(ordinaryPreviews,0);
    // Orders with several account names requires an explicit partition choice;
    // the user must see which other records are excluded.
    await tileInput.setInputFiles(csv('mixed.csv',orders(opening,order('other',10,'Bid','Opening',200,1,otherAccount))));
    const mixed=wizard.getByRole('combobox',{name:'Topstep account',exact:true});
    await mixed.waitFor();
    assert.equal(await mixed.inputValue(),'');
    assert.equal(await wizard.getByRole('button',{name:'Continue'}).isEnabled(),false);
    await mixed.selectOption(account);
    await wizard.getByRole('alert').getByText(/Orders for Other saved fixture account are not included/).waitFor();
    await cancel();assert.equal(writes,0);assert.equal(ordinaryPreviews,0);
    // Account-less Trades never inherits a known provider account.
    await tileInput.setInputFiles(tradesFile);
    const tradeAccount=wizard.getByLabel('Topstep account name');
    await tradeAccount.waitFor();
    assert.equal(await tradeAccount.inputValue(),'');
    assert.equal(await wizard.getByRole('button',{name:'Continue'}).isEnabled(),false);
    await tradeAccount.fill(account);
    await popup();
    const fee=wizard.getByRole('combobox',{name:'Trades fee interpretation'});
    await fee.waitFor();
    assert.equal(await wizard.getByRole('button',{name:'Continue'}).isEnabled(),false);
    await fee.selectOption('separate');
    await popup();
    await wizard.getByRole('button',{name:'Create account & import'}).waitFor();
    await cancel();assert.equal(writes,0);
    // Orders identify the account, without asking about irrelevant Trades fees.
    // Server missing-cost evidence triggers only the historical rate questions.
    await tileInput.setInputFiles(ordersFile);
    const detected=wizard.getByRole('combobox',{name:'Topstep account'});
    await detected.waitFor();
    assert.equal(await detected.inputValue(),account);
    await popup();
    const feeRate=wizard.getByRole('spinbutton',{name:'Fees / side'});
    await feeRate.waitFor();
    assert.equal(await wizard.getByRole('combobox',{name:'Trades fee interpretation'}).count(),0);
    assert.equal(await wizard.getByRole('button',{name:'Continue'}).isEnabled(),false);
    await feeRate.fill('0.5');
    await wizard.getByRole('spinbutton',{name:'Commission / side'}).fill('0.25');
    await popup();
    await wizard.getByRole('button',{name:'Create account & import'}).waitFor();
    await cancel();assert.equal(writes,0);
    // Complete API cost evidence means the Orders wizard skips all cost questions.
    apiCostsComplete=true;
    await page.setViewportSize({width:390,height:844});
    await tileInput.setInputFiles(ordersFile);
    await detected.waitFor();
    await popup();
    await wizard.getByRole('button',{name:'Create account & import'}).waitFor();
    assert.equal(await wizard.getByRole('spinbutton').count(),0);
    assert.equal(await wizard.getByRole('combobox',{name:'Trades fee interpretation'}).count(),0);
    const rect=await wizard.boundingBox();
    assert.ok(rect&&rect.x>=0&&rect.x+rect.width<=390&&rect.y>=0&&rect.y+rect.height<=844);
    await cancel();assert.equal(writes,0);
    await page.setViewportSize({width:1280,height:720});
    apiCostsComplete=false;
    // Supplemental Trades can answer one market while leaving another market
    // unresolved. Keep the account and manual answer, ignore byte-identical
    // supplements (even renamed), and ask only the remaining rate question.
    remainingMarket=true;
    const multiMarket=csv('two-markets.csv',orders(opening,partial,closing,
      order('mes-open',30,'Bid','Opening',210,1).replace('MGCH5','MESH5'),
      order('mes-close',40,'Ask','Closing',211,1).replace('MGCH5','MESH5')));
    const supplement=wizard.locator('input[aria-label="Add Trades CSV"]');
    const staged=wizard.locator('[aria-label="Files in this import"]');
    const addTrades=wizard.getByRole('button',{name:'Add Trades CSV',exact:true});
    await tileInput.setInputFiles(multiMarket);
    await detected.waitFor();
    await popup();
    await addTrades.waitFor();
    await staged.getByText('two-markets.csv',{exact:true}).waitFor();
    const beforeWrong=ordinaryPreviews;
    await supplement.setInputFiles(ordersFile);
    await wizard.getByRole('alert').getByText(/Select a TopstepX Trades export, not Orders/).waitFor();
    assert.equal(ordinaryPreviews,beforeWrong);
    assert.equal(await staged.getByText('two-markets.csv',{exact:true}).count(),1);
    await supplement.setInputFiles(csv('invalid-trades.csv','bad,header\n1,2'));
    await wizard.getByRole('alert').getByText(/Unrecognized or ambiguous/).waitFor();
    assert.equal(ordinaryPreviews,beforeWrong);
    const mgc=wizard.locator('div.rounded-lg').filter({has:page.getByText('MGCH5',{exact:true})}).last();
    const manualFee=mgc.getByRole('spinbutton',{name:'Fees / side'});
    await manualFee.fill('0.5');
    // Clearing a partially entered answer must allow inference, not pin an
    // explicit unknown commission into the combined request.
    const manualCommission=mgc.getByRole('spinbutton',{name:'Commission / side'});
    await manualCommission.fill('0.25');
    await manualCommission.fill('');
    failSupplementPreview=true;
    await supplement.setInputFiles(tradesFile);
    await wizard.getByRole('alert').getByText(/Supplement preview unavailable/).waitFor();
    assert.equal(await staged.getByText('trades.csv',{exact:true}).count(),0);
    assert.equal(await manualFee.inputValue(),'0.5');
    await supplement.setInputFiles(tradesFile);
    await fee.waitFor();
    await staged.getByText('trades.csv',{exact:true}).waitFor();
    assert.equal(lastPreview.sourceAccount,account);
    assert.deepEqual(lastPreview.files.map(f=>f.name),['two-markets.csv','trades.csv']);
    assert.deepEqual(lastPreview.costs[JSON.stringify([account,'MGC'])],{fee:'0.5'});
    const beforeRepeat=ordinaryPreviews;
    await supplement.setInputFiles(csv('renamed-trades.csv',trades));
    await wizard.getByText('These Trades files are already included.').waitFor();
    assert.equal(ordinaryPreviews,beforeRepeat);
    assert.equal(await staged.getByText('trades.csv',{exact:true}).count(),1);
    await fee.selectOption('separate');
    await popup();
    await wizard.getByText('MESH5',{exact:true}).waitFor();
    assert.equal(await wizard.getByRole('spinbutton').count(),2);
    assert.equal(await wizard.getByText('MGCH5',{exact:true}).count(),0);
    await wizard.getByRole('spinbutton',{name:'Fees / side'}).fill('0.5');
    await wizard.getByRole('spinbutton',{name:'Commission / side'}).fill('0.25');
    await popup();
    await wizard.getByRole('button',{name:'Create account & import'}).waitFor();
    assert.equal(lastPreview.feeMode,'separate');
    assert.deepEqual(lastPreview.costs[JSON.stringify([account,'MGC'])],{fee:'0.5'});
    assert.deepEqual(lastPreview.costs[JSON.stringify([account,'MES'])],{fee:'0.5',commission:'0.25'});
    await cancel();assert.equal(writes,0);
    remainingMarket=false;
    // A complete first import starts with Orders, adds Trades from the
    // wizard, transports the exact combined bytes, and writes only on confirm.
    await tileInput.setInputFiles([ordersFile,disjoint]);
    await detected.waitFor();
    await popup();
    await addTrades.waitFor();
    await supplement.setInputFiles(tradesFile);
    await fee.waitFor();
    await fee.selectOption('separate');
    await popup();
    await wizard.getByRole('button',{name:'Create account & import'}).waitFor();
    assert.equal(await wizard.getByRole('spinbutton').count(),0);
    assert.equal(lastPreview.sourceAccount,account);
    for(const name of ['orders.csv','disjoint.csv','trades.csv'])await wizard.getByText(name,{exact:true}).waitFor();
    assert.equal(writes,0);
    staleCreate=true;
    await wizard.getByRole('button',{name:'Create account & import'}).click();
    await wizard.getByRole('alert').getByText(/Preview changed/).waitFor();
    assert.equal(writes,0);
    await wizard.getByRole('button',{name:'Retry preview'}).click();
    await wizard.getByRole('button',{name:'Create account & import'}).click();
    await wizard.waitFor({state:'hidden'});
    await page.getByText(/Created .*1 new positions/).waitFor();
    assert.equal(writes,1);
    // Compact cards remain the only normal account UI. The highlighted
    // card does not open a dialog until the gear or import action is used.
    const accountCard=page.getByRole('button',{name:'Open CSV account '+account});
    const otherCard=page.getByRole('button',{name:'Open CSV account '+otherAccount});
    const accountTile=page.getByRole('article',{name:'CSV account '+account,exact:true});
    const otherTile=page.getByRole('article',{name:'CSV account '+otherAccount,exact:true});
    const gear=name=>page.getByRole('button',{name:'CSV settings for '+name,exact:true});
    const settings=page.getByRole('dialog',{name:/^CSV settings · /});
    const review=page.getByRole('dialog',{name:/^Import CSV · /});
    const closeReview=async()=>{await review.getByRole('button',{name:'Close',exact:true}).click();await review.waitFor({state:'hidden'});};
    const openReview=async()=>{await accountTile.getByRole('button',{name:'Review CSV import for '+account}).click();await review.waitFor();};
    const closeSettings=async()=>{await settings.getByRole('button',{name:'Close',exact:true}).click();await settings.waitFor({state:'hidden'});};
    const openSettings=async name=>{await gear(name).click();await settings.waitFor();await settings.getByRole('heading',{name:'CSV settings · '+name,exact:true}).waitFor();};
    const hiddenDetails=async()=>{
      assert.equal(await page.getByRole('heading',{name:'Import review'}).count(),0);
      assert.equal(await page.getByRole('heading',{name:'Saved CSV files'}).count(),0);
      assert.equal(await page.getByRole('button',{name:'Choose folder'}).count(),0);
    };
    const linkedToggle=page.getByRole('button',{name:/API-linked accounts/});
    const linkedRegion=page.getByRole('region',{name:'API-linked CSV accounts'});
    const normalGrid=page.locator('[aria-label="CSV accounts"]');
    await linkedToggle.waitFor();
    assert.equal(await linkedToggle.getAttribute('aria-expanded'),'false');
    assert.equal(await accountCard.count(),0,'Linked account starts collapsed');
    await otherTile.waitFor();
    assert.equal(await normalGrid.getByRole('article',{name:'CSV account '+otherAccount,exact:true}).count(),1);
    assert.equal(await normalGrid.getByRole('heading',{name:'New CSV account'}).count(),1);
    await linkedToggle.click();
    await accountCard.waitFor();
    assert.equal(await linkedRegion.getByRole('article',{name:'CSV account '+account,exact:true}).count(),1);
    assert.equal(await normalGrid.getByRole('article',{name:'CSV account '+account,exact:true}).count(),0);
    await hiddenDetails();
    assert.equal(await accountTile.locator('img[src="/assets/img/topstep.png"]').count(),1);
    assert.equal(await accountTile.getByText(/CSV positions|Active files|Source dates|Topstep API account|Removed files/).count(),0);
    assert.equal(await accountCard.getAttribute('aria-pressed'),'true');
    assert.equal(await accountTile.getByText('Selected',{exact:true}).count(),0);
    assert.ok((await accountTile.getAttribute('class')).includes('border-accent'),'Selected tile is visually highlighted');
    await accountCard.click();
    assert.equal(await settings.count(),0);
    await page.setViewportSize({width:1920,height:1080});
    const gridBox=await page.locator('[aria-label="CSV accounts"]').boundingBox();
    const cardBox=await accountTile.boundingBox(),gearBox=await gear(account).boundingBox();
    assert.ok(gridBox&&cardBox&&cardBox.width<gridBox.width/4,'Account cards should be compact rather than one third of the desktop grid');
    assert.ok(gearBox&&gearBox.x>=cardBox.x&&gearBox.x+gearBox.width<=cardBox.x+cardBox.width&&gearBox.y<cardBox.y+35,'Gear stays at the top-right of the tile');
    // An unambiguous Orders workspace drop routes to the exact saved account
    // even though a separate generic destination dialog is not needed.
    await linkedToggle.click();
    assert.equal(await linkedToggle.getAttribute('aria-expanded'),'false');
    assert.equal(await accountCard.count(),0);
    await drop(workspace,[ordersFile]);
    await review.waitFor();
    // The fixture's saved settings came from Trades evidence, not a manual
    // rate, so an Orders-only mock preview still has a cost question.
    await review.getByRole('heading',{name:'Trading costs needed'}).waitFor();
    assert.equal(lastPreview.sourceAccount,account);
    assert.equal(await routeDialog.count(),0);
    assert.equal(writes,1);
    await closeReview();
    await linkedToggle.getByText('· 1 account needs review',{exact:true}).waitFor();
    assert.equal(await linkedToggle.getAttribute('aria-expanded'),'false');
    await linkedToggle.click();
    await openReview();
    await review.getByRole('button',{name:'Clear preview'}).click();
    await closeReview();
    assert.equal(await linkedToggle.getByText(/account needs review/).count(),0);
    // Account-less Trades must not inherit the highlighted tile.
    const destination=routeDialog.getByRole('combobox',{name:'Destination account'});
    await drop(workspace,[tradesFile]);
    await destination.waitFor();
    assert.equal(await destination.inputValue(),'');
    assert.equal(await routeDialog.getByRole('button',{name:'Continue'}).isEnabled(),false);
    await routeDialog.getByRole('alert').getByText(/Trades exports do not identify the account/).waitFor();
    await cancelRoute();
    // With mixed account-bearing Orders, explicitly select a partition. For a
    // new detected account, the choice carries into the existing new wizard.
    const newName='New drop account';
    await drop(workspace,[csv('mixed-drop.csv',orders(opening,order('new-drop',10,'Bid','Opening',200,1,newName)))]);
    await destination.waitFor();
    assert.equal(await destination.inputValue(),'');
    await destination.selectOption('account:'+newName);
    await routeDialog.getByRole('button',{name:'Continue'}).click();
    await wizard.getByRole('combobox',{name:'Topstep account'}).waitFor();
    assert.equal(await wizard.getByRole('combobox',{name:'Topstep account'}).inputValue(),newName);
    await cancel();
    // Even a single named Orders file alongside Trades requires confirmation
    // that the account-less export really belongs to that account.
    await drop(workspace,[ordersFile,tradesFile]);
    await destination.waitFor();
    assert.equal(await destination.inputValue(),'account:'+account);
    await routeDialog.getByRole('alert').getByText(/every dropped Trades file belongs/).waitFor();
    await cancelRoute();
    assert.equal(writes,1);
    // Existing-account staging supports the same watched folder and a manual
    // upload initiated directly from the tile. Closing the popup preserves it.
    await openSettings(account);
    const assertCleanSettings=async()=>{
      assert.equal(await settings.locator('input[type=file]').count(),0);
      assert.equal(await settings.getByRole('button',{name:'Select CSV files',exact:true}).count(),0);
      assert.equal(await settings.getByText('Drop TopstepX CSV files here').count(),0);
      assert.equal(await settings.getByRole('heading',{name:'Import review'}).count(),0);
      assert.equal(await settings.getByRole('button',{name:'Clear preview'}).count(),0);
      assert.equal(await settings.getByRole('button',{name:'Import to journal'}).count(),0);
      assert.equal(await settings.getByText(/Execution diagnostics|Staged file history/).count(),0);
      assert.equal(await settings.getByText(account,{exact:true}).count(),0);
      assert.equal(await settings.getByText(/Topstep API account:/).count(),0);
    };
    await assertCleanSettings();
    for(const [name,help] of [
      ['automatic import',/while RR is open/],
      ['trading cost settings',/Orders-only rates use USD/],
      ['saved CSV files',/Older CSV history without file tracking remains protected/],
    ]){
      const info=settings.getByRole('button',{name:'About '+name,exact:true});
      assert.equal(await settings.getByText(help).count(),0);
      await info.click();
      await settings.getByRole('note').waitFor();
      assert.match(await settings.getByRole('note').innerText(),help);
      await info.click();
      assert.equal(await settings.getByRole('note').count(),0);
    }
    const automatic=settings.getByRole('checkbox',{name:'Enable automatic browser import',exact:true});
    assert.equal(await automatic.isChecked(),false);
    assert.equal(await settings.getByRole('radio').count(),0);
    assert.equal(await settings.getByRole('button',{name:'Choose folder',exact:true}).count(),0);
    const noExtraControls=async()=>{
      assert.equal(await settings.getByRole('button',{name:/Test folder access|Start monitoring|Pause monitoring|Disconnect folder/}).count(),0);
      assert.equal(await settings.getByText(/Background monitoring|RR backend|Last browser check/).count(),0);
    };
    await noExtraControls();
    await automatic.click();
    const folder=settings.getByRole('button',{name:'Choose folder',exact:true});
    await folder.waitFor();
    assert.equal(browserStarts,0);
    const autoSave=page.waitForResponse(r=>r.url().endsWith('/folders/browser-ingest')&&r.request().postDataJSON().sourceAccount===account);
    await folder.click();
    await settings.getByText('Synthetic CSV folder · Read only').waitFor();
    await noExtraControls();
    await closeSettings();
    await hiddenDetails();
    await providerSettings.click();
    // No CSV workspace is mounted when the folder discovery completes.
    await autoSave;assert.equal(browserSaved,1);assert.equal(writes,1);
    await checkbox.click();
    await menuItem.waitFor({state:'detached'});
    await checkbox.click();
    await menuItem.waitFor();
    await open();
    await linkedToggle.waitFor();
    assert.equal(await linkedToggle.getAttribute('aria-expanded'),'false');
    await linkedToggle.click();
    await openSettings(account);
    await settings.getByText('Synthetic CSV folder · Read only').waitFor();
    assert.equal(await automatic.isChecked(),true);
    const pickCount=await page.evaluate(()=>window.__folderPickCount||0);
    await automatic.click();
    await settings.getByRole('button',{name:'Change folder',exact:true}).waitFor({state:'hidden'});
    assert.equal(await automatic.isChecked(),false);
    assert.equal(backgroundWatches.find(w=>w.account===account).mode,'manual');
    await automatic.click();
    await settings.getByText('Synthetic CSV folder · Read only').waitFor();
    assert.equal(await automatic.isChecked(),true);
    assert.equal(await page.evaluate(()=>window.__folderPickCount||0),pickCount,'Re-enable remembers folder without another picker');
    await page.evaluate(()=>{window.__folderPermission='prompt';window.dispatchEvent(new Event('focus'));});
    await settings.getByRole('alert').getByText(/Folder access is no longer granted/).waitFor();
    await page.evaluate(()=>{delete window.__folderPermission;window.dispatchEvent(new Event('focus'));});
    assert.equal(browserSaved,1);
    await closeSettings();
    // The independent manual review path still stages original files.
    await accountTile.locator('input[type=file]').setInputFiles([ordersFile,tradesFile]);
    await review.waitFor();
    await review.getByRole('button',{name:'Import to journal'}).waitFor();
    const advanced=review.locator('details[aria-label="Advanced import details"]');
    const advancedSummary=advanced.locator(':scope > summary');
    const diagnostics=review.getByText(/Execution diagnostics \(/,{selector:'summary'}).locator('..');
    const costsSummary=review.getByText('Trading cost settings',{selector:'summary',exact:true});
    const stagedSummary=review.getByText(/Staged file history \(/,{selector:'summary'});
    const assertQuietReview=async()=>{
      await advancedSummary.waitFor();
      assert.equal(await advanced.getAttribute('open'),null);
      assert.equal(await costsSummary.isVisible(),false);
      assert.equal(await stagedSummary.isVisible(),false);
      assert.equal(await review.getByText(/Execution diagnostics \(/,{selector:'summary'}).isVisible(),false);
      assert.equal(await review.getByText(/source records · .*journal-ready positions/).isVisible(),false);
      assert.equal(await review.getByText(account,{exact:true}).count(),0);
      assert.equal(await review.getByRole('spinbutton').count(),0);
    };
    await assertQuietReview();
    await review.getByText('No new positions',{exact:true}).waitFor();
    await review.getByText('After import: 2 CSV-supported positions · Net P/L $134.00',{exact:true}).waitFor();
    await review.getByText('Includes estimated trading costs for 1 position.',{exact:true}).waitFor();
    await advancedSummary.click();
    await review.getByText('5 source records · 1 journal-ready positions · Net P/L $115.50').waitFor();
    // All three technical disclosures are direct siblings, with identical
    // typography and alignment, without a separate card around history.
    const technicalRows=await advanced.locator(':scope > div > details > summary').evaluateAll(rows=>rows.map(row=>{
      const style=getComputedStyle(row),parent=getComputedStyle(row.parentElement),box=row.getBoundingClientRect();
      return {fontSize:style.fontSize,fontWeight:style.fontWeight,lineHeight:style.lineHeight,display:style.display,color:style.color,
        padding:parent.padding,border:parent.borderTopWidth,x:box.x,width:box.width,height:box.height};
    }));
    assert.equal(technicalRows.length,3,'Cost settings, diagnostics and staged history are peers');
    for(const row of technicalRows){
      assert.deepEqual(row,technicalRows[0],'Technical disclosures share computed style and alignment');
      assert.equal(row.padding,'0px');
      assert.equal(row.border,'0px');
    }
    assert.equal(await diagnostics.getAttribute('open'),null);
    await costsSummary.click();
    assert.equal(await review.getByRole('spinbutton',{name:/Fees \/ side/}).inputValue(),'0.5');
    assert.equal(await review.getByRole('spinbutton',{name:/Commission \/ side/}).inputValue(),'0.25');
    await costsSummary.click();
    await diagnostics.locator(':scope > summary').click();
    await review.getByText('Exact execution group match',{exact:false}).waitFor();
    await diagnostics.locator(':scope > summary').click();
    await stagedSummary.click();
    await advanced.getByText(/TopstepX Orders · .*new · .*duplicate/).waitFor();
    await stagedSummary.click();
    await advancedSummary.click();
    await assertQuietReview();
    await closeReview();
    await openSettings(account);
    await assertCleanSettings();
    await settings.getByText('Synthetic CSV folder · Read only').waitFor();
    await closeSettings();
    await accountTile.locator('input[type=file]').setInputFiles(disjoint);
    await review.waitFor();
    assert.equal(await settings.count(),0);
    assert.equal(await review.getByRole('button',{name:'Choose folder'}).count(),0);
    await review.getByRole('button',{name:'Import to journal'}).waitFor();
    await assertQuietReview();
    await review.getByText('After import: 2 CSV-supported positions · Net P/L $134.00',{exact:true}).waitFor();
    await advancedSummary.click();
    await review.getByText('7 source records · 2 journal-ready positions · Net P/L $134.00').waitFor();
    await review.getByText(/1 with reported costs · 1 with estimated costs/).waitFor();
    await review.getByText('1 reported / 1 estimated costs',{exact:true}).waitFor();
    await advancedSummary.click();
    await review.getByRole('button',{name:'Import to journal'}).click();
    await review.getByText(/Saved .*0 new positions/).waitFor();
    await review.getByText('These staged files are already saved. Add more files when ready.').waitFor();
    assert.equal(writes,2);
    // Saved history is server-backed and independently scoped, with explicit
    // preview and confirmation; a cancelled/blocked/stale preview cannot write.
    const savedFiles=page.locator('section').filter({has:page.getByRole('heading',{name:'Saved CSV files'})});
    await closeReview();
    await hiddenDetails();
    assert.equal(await accountCard.getByText(/Source dates/).count(),0);
    await accountCard.getByText(/Last file import: 02\.07\.2026 00:30/).waitFor();
    assert.equal(await accountCard.getAttribute('aria-pressed'),'true');
    await openSettings(account);
    await assertCleanSettings();
    await settings.getByRole('heading',{name:'Account details'}).waitFor();
    await settings.getByText(/Source dates: 02\.07\.2026/).waitFor();
    assert.equal(await settings.getByText(/Topstep API account:/).count(),0);
    await settings.getByText('CSV positions',{exact:true}).waitFor();
    await settings.getByText('Active files',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Import to journal'}).count(),0);
    await savedFiles.getByRole('button',{name:'Remove disjoint.csv'}).waitFor();
    const olderToggle=savedFiles.getByRole('button',{name:/Older files/});
    const olderRegion=savedFiles.getByRole('region',{name:'Older saved CSV files'});
    assert.equal(await olderToggle.getAttribute('aria-expanded'),'false');
    assert.equal(await olderToggle.innerText(),'▸ Older files (2)');
    assert.equal(await savedFiles.getByRole('button',{name:'Remove trades.csv'}).count(),0);
    assert.equal(await savedFiles.getByRole('button',{name:'Refresh saved files'}).count(),0);
    const closeControl=settings.getByRole('button',{name:'Close',exact:true});
    const closeBox=await closeControl.boundingBox(),settingsBox=await settings.boundingBox();
    assert.ok(await closeControl.evaluate(el=>el.parentElement===el.parentElement.parentElement.lastElementChild),'Close is after the settings content');
    assert.ok(closeBox&&settingsBox&&closeBox.y>=settingsBox.y&&settingsBox.y+settingsBox.height-closeBox.y-closeBox.height>=-1&&settingsBox.y+settingsBox.height-closeBox.y-closeBox.height<40&&settingsBox.x+settingsBox.width-closeBox.x-closeBox.width>=-1&&settingsBox.x+settingsBox.width-closeBox.x-closeBox.width<48,'Close sits at the visible bottom-right of the popup: '+JSON.stringify({closeBox,settingsBox}));
    await savedFiles.getByText(/Imported 02\.07\.2026 00:30/).first().waitFor();
    const exclude=()=>savedFiles.getByRole('button',{name:'Remove disjoint.csv'}).click();
    const modal=page.getByRole('dialog',{name:'Remove saved CSV file'});
    await exclude();
    await modal.getByText('Remove position',{exact:true}).waitFor();
    await modal.getByText(/02\.07\.2026 00:30 – 02\.07\.2026 00:31/).waitFor();
    assert.equal(historyWrites,0);
    await modal.getByRole('button',{name:'Cancel'}).click();
    await modal.waitFor({state:'hidden'});
    assert.equal(historyWrites,0);
    await exclude();
    await modal.getByText('Remove position',{exact:true}).waitFor();
    staleApply=true;
    await modal.getByRole('button',{name:'Remove file',exact:true}).click();
    await modal.getByRole('alert').getByText(/File history preview changed/).waitFor();
    assert.equal(await modal.getByRole('button',{name:'Remove file',exact:true}).isEnabled(),false);
    assert.equal(historyWrites,0);
    await modal.getByRole('button',{name:'Retry preview'}).click();
    await modal.getByText('Remove position',{exact:true}).waitFor();
    await modal.getByRole('button',{name:'Remove file',exact:true}).click();
    await modal.waitFor({state:'hidden'});
    assert.equal(historyWrites,1);
    await closeSettings();
    assert.equal(await accountCard.getByText(/removed/).count(),0);
    await openSettings(account);
    await settings.getByText('Removed files',{exact:true}).waitFor();
    await savedFiles.getByRole('button',{name:'Restore disjoint.csv'}).click();
    const restored=page.getByRole('dialog',{name:'Restore saved CSV file'});
    await restored.getByText('Restore position',{exact:true}).waitFor();
    assert.equal(historyWrites,1);
    await restored.getByRole('button',{name:'Restore file',exact:true}).click();
    await restored.waitFor({state:'hidden'});
    assert.equal(historyWrites,2);
    await page.waitForFunction(()=>{const button=document.querySelector('[aria-label="Remove disjoint.csv"]');return button&&!button.disabled;});
    const beforeOlder=historyReads;
    await olderToggle.click();
    await olderRegion.getByRole('button',{name:'Remove trades.csv'}).waitFor();
    assert.equal(historyReads,beforeOlder+1,'Expanding older history re-reads the server');
    await page.waitForFunction(()=>!document.querySelector('[aria-label="Remove trades.csv"]').disabled);
    blockPreview=true;
    await savedFiles.getByRole('button',{name:'Remove trades.csv'}).click();
    await modal.getByRole('alert').getByText(/position has notes/).waitFor();
    assert.equal(await modal.getByRole('button',{name:'Remove file',exact:true}).count(),0);
    assert.equal(await modal.getByRole('button',{name:'Retry preview'}).count(),0);
    await modal.getByRole('button',{name:'Close'}).click();
    blockPreview=false;
    historyCostsNeeded=true;
    await savedFiles.getByRole('button',{name:'Remove trades.csv'}).click();
    const retainCheck=modal.getByRole('checkbox',{name:'Retain existing trading costs'});
    await retainCheck.waitFor();
    assert.equal(await retainCheck.isChecked(),true);
    await modal.getByText(/P\/L will remain unchanged/).waitFor();
    assert.equal(await modal.getByRole('heading',{name:'Trading costs needed'}).count(),0);
    assert.equal(await modal.getByText('Positions removed',{exact:true}).count(),0);
    await retainCheck.uncheck();
    await modal.getByRole('heading',{name:'Trading costs needed'}).waitFor();
    assert.equal(await retainCheck.isChecked(),false);
    await retainCheck.check();
    await modal.getByText(/P\/L will remain unchanged/).waitFor();
    await retainCheck.uncheck();
    await modal.getByRole('heading',{name:'Trading costs needed'}).waitFor();
    const reviewRemoval=modal.getByRole('button',{name:'Review removal',exact:true});
    assert.equal(await reviewRemoval.isEnabled(),false);
    assert.equal(await modal.getByRole('button',{name:'Add Trades CSV'}).count(),0);
    assert.equal(await modal.getByRole('button',{name:'Remove file',exact:true}).count(),0);
    await modal.getByRole('spinbutton',{name:'Fees / side'}).fill('0.75');
    assert.equal(await reviewRemoval.isEnabled(),false);
    await modal.getByRole('spinbutton',{name:'Commission / side'}).fill('0.25');
    assert.equal(await reviewRemoval.isEnabled(),true);
    await reviewRemoval.click();
    await modal.getByText('Update costs',{exact:true}).waitFor();
    assert.equal(historyWrites,2);
    await modal.getByRole('button',{name:'Edit trading costs'}).click();
    assert.equal(await modal.getByRole('spinbutton',{name:'Fees / side'}).inputValue(),'0.75');
    await reviewRemoval.click();
    await modal.getByText('Update costs',{exact:true}).waitFor();
    await modal.getByRole('button',{name:'Cancel'}).click();
    assert.equal(historyWrites,2);
    await savedFiles.getByRole('button',{name:'Remove trades.csv'}).click();
    await retainCheck.waitFor();
    assert.equal(await retainCheck.isChecked(),true);
    await modal.getByText(/P\/L will remain unchanged/).waitFor();
    const feeCheck=modal.getByRole('checkbox',{name:/I confirm the remembered Trades fee interpretation/});
    await feeCheck.waitFor();
    assert.equal(await modal.getByRole('button',{name:'Remove file',exact:true}).isEnabled(),false);
    await feeCheck.check();
    assert.equal(await modal.getByRole('button',{name:'Remove file',exact:true}).isEnabled(),true);
    await modal.getByRole('button',{name:'Remove file',exact:true}).click();
    await modal.waitFor({state:'hidden'});
    assert.equal(historyWrites,3);
    historyCostsNeeded=false;
    await savedFiles.getByRole('button',{name:'Restore trades.csv'}).click();
    await restored.getByRole('button',{name:'Restore file',exact:true}).click();
    await restored.waitFor({state:'hidden'});
    assert.equal(historyWrites,4);
    assert.ok(historyPreviews>=7);
    // A direct drop on the existing card opens review and preserves the
    // previous valid staging; rejection is still shown, never silently ignored.
    await closeSettings();
    await accountTile.evaluate((el,fixture)=>{
      const dt=new DataTransfer();
      dt.items.add(new File([fixture.content],'invalid.csv',{type:'text/csv'}));
      el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
    },{content:orders(order('bad',50,'Bid','Opening',201,0))});
    await review.waitFor();
    await review.getByRole('alert').getByText(/invalid.csv: Row 2: Invalid quantity.*select the corrected file/).waitFor();
    assert.equal(await review.getByRole('alert').count(),1);
    await review.getByRole('button',{name:'Import to journal'}).waitFor();
    await assertQuietReview();
    await advancedSummary.click();
    assert.equal(await diagnostics.getAttribute('open'),null);
    await review.getByText('7 source records · 2 journal-ready positions · Net P/L $134.00').waitFor();
    await advancedSummary.click();
    await review.getByRole('alert').getByText(/invalid.csv: Row 2: Invalid quantity/).waitFor();
    await closeReview();
    await hiddenDetails();
    await accountTile.getByText('Review needed',{exact:true}).waitFor();
    await openReview();
    await review.getByRole('alert').getByText(/invalid.csv: Row 2: Invalid quantity/).waitFor();
    await closeReview();
    // Directly selecting a file for a different account requests a switch
    // first; cancellation cannot assign Trades to the previous account.
    const beforeSwitch=ordinaryPreviews;
    await drop(workspace,[tradesFile]);
    await destination.waitFor();
    await destination.selectOption('account:'+otherAccount);
    await routeDialog.getByRole('button',{name:'Continue'}).click();
    const routedSwitch=page.getByRole('dialog',{name:'Switch CSV account?'});
    await routedSwitch.getByRole('button',{name:'Cancel'}).click();
    assert.equal(await accountCard.getAttribute('aria-pressed'),'true');
    assert.equal(ordinaryPreviews,beforeSwitch);
    await otherTile.locator('input[type=file]').setInputFiles(tradesFile);
    const switching=page.getByRole('dialog',{name:'Switch CSV account?'});
    await switching.getByRole('button',{name:'Cancel'}).click();
    assert.equal(await accountCard.getAttribute('aria-pressed'),'true');
    assert.equal(ordinaryPreviews,beforeSwitch);
    assert.equal(await settings.count(),0);
    // Gear opening for another account follows the same guarded switch, then
    // shows only the selected destination's saved history.
    await gear(otherAccount).click();
    await switching.getByRole('button',{name:'Switch account'}).click();
    await settings.waitFor();
    await savedFiles.getByText('No tracked files for this account.').waitFor();
    assert.equal(await settings.getByText(/Topstep API account:/).count(),0);
    assert.equal(await settings.getByText('Synthetic CSV folder · Read only').count(),0);
    await closeSettings();
    assert.equal(await otherCard.getAttribute('aria-pressed'),'true');
    assert.equal(await otherTile.getByText('Selected',{exact:true}).count(),0);
    await accountCard.click();
    await hiddenDetails();
    await openSettings(account);
    await savedFiles.getByRole('button',{name:'Remove disjoint.csv'}).waitFor();
    await assertCleanSettings();
    assert.equal(await accountTile.getByRole('button',{name:'Review CSV import for '+account}).count(),0);
    await closeSettings();
    await accountTile.locator('input[type=file]').setInputFiles({name:'not-csv.txt',mimeType:'text/plain',buffer:Buffer.from('invalid')});
    await review.getByRole('alert').getByText('Only CSV files are supported.').waitFor();
    await closeReview();
    await openReview();
    await review.getByRole('alert').getByText('Only CSV files are supported.').waitFor();
    await review.getByRole('button',{name:'Clear preview'}).click();
    await closeReview();
    await hiddenDetails();
    // A new-account attempt cannot silently relabel an existing account.
    await tileInput.setInputFiles(tradesFile);
    await tradeAccount.fill(account);
    await wizard.getByRole('alert').getByText(/already has a CSV account/).waitFor();
    assert.equal(await wizard.getByRole('button',{name:'Continue'}).isEnabled(),false);
    await cancel();
    assert.equal(await accountCard.getAttribute('aria-pressed'),'true');
    await hiddenDetails();
    assert.equal(writes,2);
    await page.reload();
    await open();
    await tile.getByRole('button',{name:'Select CSV file',exact:true}).waitFor();
    assert.equal(await page.getByRole('dialog').count(),0);
    assert.equal(await page.getByRole('button',{name:'Choose folder'}).count(),0);
    await page.setViewportSize({width:390,height:844});
    await otherCard.click();
    await hiddenDetails();
    const phoneCard=await otherTile.boundingBox();
    assert.ok(phoneCard&&phoneCard.x>=0&&phoneCard.x+phoneCard.width<=390&&phoneCard.width>250,'Mobile tiles fit without becoming unreadably narrow');
    await openSettings(otherAccount);
    await savedFiles.getByText('No tracked files for this account.').waitFor();
    assert.equal(await savedFiles.getByRole('button',{name:'Remove disjoint.csv'}).count(),0);
    const phonePopup=await settings.boundingBox();
    assert.ok(phonePopup&&phonePopup.x>=0&&phonePopup.x+phonePopup.width<=390&&phonePopup.y>=0&&phonePopup.y+phonePopup.height<=844,'Settings popup fits mobile viewport');
    assert.ok(await settings.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Settings popup has no horizontal overflow');
    await closeSettings();
    await linkedToggle.waitFor();
    assert.equal(await linkedToggle.getAttribute('aria-expanded'),'false');
    await linkedToggle.click();
    await openSettings(account);
    await savedFiles.getByRole('button',{name:'Remove disjoint.csv'}).waitFor();
    // Remembered cost settings are available without opening any staged review.
    assert.equal(await settings.locator('select').filter({hasText:'Fees already include commissions'}).inputValue(),'separate');
    await closeSettings();
    // For the usual already-saved Trades review, avoid zero-valued metrics,
    // duplicate source/account totals and any visible technical controls.
    quietAllSaved=true;
    await accountTile.locator('input[type=file]').setInputFiles(tradesFile);
    await review.getByRole('button',{name:'Import to journal'}).waitFor();
    await assertQuietReview();
    await review.getByText('No new positions',{exact:true}).waitFor();
    const mainReview=review.locator('section').filter({has:page.getByRole('heading',{name:'Import review',exact:true})});
    await mainReview.getByText('trades.csv',{exact:true}).waitFor();
    await mainReview.getByText('Already saved',{exact:true}).waitFor();
    assert.equal(await review.getByText(/matched with API|estimated trading costs/).count(),0);
    const phoneReview=await review.boundingBox();
    assert.ok(phoneReview&&phoneReview.x>=0&&phoneReview.x+phoneReview.width<=390&&phoneReview.y>=0&&phoneReview.y+phoneReview.height<=844);
    assert.ok(await review.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Collapsed review fits mobile without horizontal overflow');
    await review.getByRole('button',{name:'Clear preview'}).click();
    await closeReview();
    quietAllSaved=false;
    // Existing accounts ask only questions returned by the merged server
    // preview. Complete API evidence bypasses the question screen even for
    // Orders with no local reported costs. Closing and clearing do not write.
    apiCostsComplete=true;
    await accountTile.locator('input[type=file]').setInputFiles(ordersFile);
    await review.getByRole('button',{name:'Import to journal'}).waitFor();
    assert.equal(await review.getByRole('heading',{name:'Trading costs needed'}).count(),0);
    assert.equal(await review.getByRole('button',{name:'Continue',exact:true}).count(),0);
    assert.equal(await review.getByRole('spinbutton').count(),0);
    await review.getByRole('button',{name:'Clear preview'}).click();
    await closeReview();
    assert.equal(writes,2);
    apiCostsComplete=false;
    // Add a Trades export without cancelling or repeating the initial upload.
    // Only final confirmation may write the combined original file bytes.
    await accountTile.locator('input[type=file]').setInputFiles([ordersFile,disjoint]);
    const question=review.locator('section').filter({has:page.getByRole('heading',{name:'Trading costs needed'})});
    const existingFiles=question.locator('[aria-label="Files in this import"]');
    const existingSupplement=question.locator('input[aria-label="Add Trades CSV"]');
    await question.waitFor();
    assert.equal(await advanced.getAttribute('open'),null);
    assert.equal(await stagedSummary.isVisible(),false);
    assert.equal(await review.getByRole('heading',{name:'Import review'}).count(),0);
    assert.equal(await question.getByRole('combobox',{name:'Trades fee interpretation'}).count(),0);
    assert.equal(await question.getByRole('button',{name:'Continue'}).isEnabled(),false);
    assert.equal(await review.getByRole('button',{name:'Import to journal'}).count(),0);
    await existingSupplement.setInputFiles(tradesFile);
    await review.getByRole('button',{name:'Import to journal'}).waitFor();
    assert.equal(await question.count(),0);
    assert.deepEqual(lastPreview.files.map(f=>f.name),['orders.csv','disjoint.csv','trades.csv']);
    assert.equal(writes,2);
    await review.getByRole('button',{name:'Import to journal'}).click();
    await review.getByText(/Saved .*0 new positions/).waitFor();
    await review.getByText('These staged files are already saved. Add more files when ready.').waitFor();
    assert.equal(writes,3);
    await review.getByRole('button',{name:'Clear preview'}).click();
    await closeReview();
    // The combined server preview can partially resolve cost questions. A
    // rejected supplemental file or failed read-only preview preserves the
    // original staging and draft, including across close/reopen.
    remainingMarket=true;
    await accountTile.locator('input[type=file]').setInputFiles(multiMarket);
    await question.waitFor();
    await existingFiles.getByText('two-markets.csv',{exact:true}).waitFor();
    const existingMgc=question.locator('div.rounded-lg').filter({has:page.getByText('MGCH5',{exact:true})}).last();
    const existingFee=existingMgc.getByRole('spinbutton',{name:'Fees / side'});
    await existingFee.fill('0.5');
    await closeReview();
    await openReview();
    assert.equal(await existingFee.inputValue(),'0.5');
    const priorSupplementPreviews=ordinaryPreviews;
    await existingSupplement.setInputFiles(ordersFile);
    await question.getByRole('alert').getByText(/Select a TopstepX Trades export, not Orders/).waitFor();
    assert.equal(ordinaryPreviews,priorSupplementPreviews);
    await existingSupplement.setInputFiles(csv('bad.csv','bad,header\n1,2'));
    await question.getByRole('alert').getByText(/Unrecognized or ambiguous/).waitFor();
    assert.equal(ordinaryPreviews,priorSupplementPreviews);
    failSupplementPreview=true;
    await existingSupplement.setInputFiles(tradesFile);
    await question.getByRole('alert').getByText(/Supplement preview unavailable/).waitFor();
    assert.equal(await existingFiles.getByText('trades.csv',{exact:true}).count(),0);
    assert.equal(await existingFee.inputValue(),'0.5');
    await existingSupplement.setInputFiles(tradesFile);
    await existingFiles.getByText('trades.csv',{exact:true}).waitFor();
    await question.getByText('MESH5',{exact:true}).waitFor();
    assert.equal(await question.getByText('MGCH5',{exact:true}).count(),0);
    assert.equal(await question.getByRole('spinbutton').count(),2);
    assert.deepEqual(lastPreview.files.map(f=>f.name),['two-markets.csv','trades.csv']);
    assert.deepEqual(lastPreview.costs[JSON.stringify([account,'MGC'])],{fee:'0.5'});
    const beforeExistingRepeat=ordinaryPreviews;
    await existingSupplement.setInputFiles(csv('duplicate-trades.csv',trades));
    await question.getByText('These Trades files are already included.').waitFor();
    assert.equal(ordinaryPreviews,beforeExistingRepeat);
    assert.equal(await existingFiles.getByText('trades.csv',{exact:true}).count(),1);
    await question.getByRole('spinbutton',{name:'Fees / side'}).fill('0.5');
    await question.getByRole('spinbutton',{name:'Commission / side'}).fill('0.25');
    await question.getByRole('button',{name:'Continue'}).click();
    await review.getByRole('button',{name:'Import to journal'}).waitFor();
    assert.deepEqual(lastPreview.costs[JSON.stringify([account,'MES'])],{fee:'0.5',commission:'0.25'});
    assert.equal(writes,3);
    await review.getByRole('button',{name:'Clear preview'}).click();
    await closeReview();
    remainingMarket=false;
    // A saved account with unknown fee interpretation asks precisely that
    // question, never for account identity or irrelevant Orders rates.
    await otherCard.click();
    await otherTile.locator('input[type=file]').setInputFiles(tradesFile);
    await question.getByRole('combobox',{name:'Trades fee interpretation'}).waitFor();
    assert.equal(await question.getByRole('spinbutton').count(),0);
    assert.equal(await question.getByRole('button',{name:'Add Trades CSV'}).count(),0);
    assert.equal(await question.getByRole('button',{name:'Continue'}).isEnabled(),false);
    await question.getByRole('combobox',{name:'Trades fee interpretation'}).selectOption('separate');
    await question.getByRole('button',{name:'Continue'}).click();
    await review.getByRole('button',{name:'Import to journal'}).waitFor();
    assert.equal(lastPreview.sourceAccount,otherAccount);
    await review.getByRole('button',{name:'Clear preview'}).click();
    await closeReview();
    assert.equal(writes,3);
    await page.setViewportSize({width:390,height:844});
    await guideTrigger.click();
    await guide.waitFor();
    await comparison.waitFor();
    const guideBounds=await guide.boundingBox();
    assert.ok(guideBounds&&guideBounds.x>=0&&guideBounds.x+guideBounds.width<=390&&guideBounds.y>=0&&guideBounds.y+guideBounds.height<=844,'Guide fits mobile viewport');
    assert.ok(await guide.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Guide has no horizontal overflow');
    assert.ok(await comparison.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Comparison has no horizontal overflow');
    await guide.getByRole('button',{name:'Close',exact:true}).click();
    await guide.waitFor({state:'hidden'});
    assert.equal(writes,3);
    await guideTrigger.click();
    await guide.waitFor();
    await page.keyboard.press('Escape');
    await guide.waitFor({state:'hidden'});
    await page.setViewportSize({width:1280,height:720});
    // The real sidebar gates the workspace; disabling it preserves all journals.
    await providerSettings.click();
    await checkbox.waitFor();
    assert.equal(await checkbox.isChecked(),true);
    await checkbox.click();
    await menuItem.waitFor({state:'detached'});
    assert.equal(await page.getByRole('heading',{name:'New CSV account'}).count(),0);
    await page.reload();
    await checkbox.waitFor();
    await page.waitForFunction(()=>!document.querySelector('input[type=checkbox]').disabled);
    assert.equal(await checkbox.isChecked(),false);
    assert.equal(await menuItem.count(),0);
    await checkbox.click();
    await menuItem.waitFor();
    await open();
    await linkedToggle.waitFor();
    assert.equal(await linkedToggle.getAttribute('aria-expanded'),'false');
    assert.equal(await accountCard.count(),0);
    await otherCard.waitFor();
    await linkedToggle.click();
    await accountCard.waitFor();
    await openSettings(account);
    await savedFiles.getByRole('button',{name:'Remove disjoint.csv'}).waitFor();
    // Simulate many daily files and a new import on another device while
    // the settings popup is open. Expanding refreshes the whole metadata
    // list but only older rows scroll, and the newest stays outside it.
    extraHistory=Array.from({length:40},(_,i)=>({id:'historical-'+i,filename:'daily-'+i+'.csv',format:'TopstepX Trades',sourceRows:1,status:'active',importedAt:new Date(Date.UTC(2026,0,i+1)).toISOString(),excludedAt:null}));
    remoteLatest={id:'remote-new',filename:'latest-import.csv',format:'TopstepX Trades',sourceRows:1,status:'active',importedAt:'2026-07-02T22:30:00Z',excludedAt:null};
    failHistoryRead=true;
    const beforeFailure=historyReads;
    await olderToggle.click();
    await savedFiles.getByRole('alert').getByText('Fixture history unavailable').waitFor();
    assert.equal(historyReads,beforeFailure+1);
    assert.equal(await savedFiles.getByRole('button',{name:'Remove disjoint.csv'}).isEnabled(),false,'Cached rows cannot act after a failed refresh');
    await savedFiles.getByRole('button',{name:'Retry',exact:true}).click();
    await savedFiles.getByRole('button',{name:'Remove latest-import.csv'}).waitFor();
    assert.equal(historyReads,beforeFailure+2);
    assert.equal(await olderToggle.getAttribute('aria-expanded'),'true');
    assert.equal(await olderToggle.innerText(),'▾ Older files (43)');
    assert.equal(await olderRegion.getByRole('button',{name:'Remove latest-import.csv'}).count(),0);
    assert.equal(await olderRegion.getByRole('button',{name:'Remove disjoint.csv'}).count(),1);
    assert.equal(await olderRegion.getByRole('button').count(),43);
    const scrollInfo=await olderRegion.evaluate(el=>({height:el.clientHeight,scrollHeight:el.scrollHeight,overflow:getComputedStyle(el).overflowY}));
    assert.ok(scrollInfo.height<=260&&scrollInfo.scrollHeight>scrollInfo.height&&scrollInfo.overflow==='auto','Long history is independently scrollable with bounded height');
    await olderToggle.click();
    assert.equal(await olderToggle.getAttribute('aria-expanded'),'false');
    assert.equal(await olderRegion.count(),0);
    assert.equal(await savedFiles.getByRole('button',{name:'Remove disjoint.csv'}).count(),0);
    assert.equal(historyReads,beforeFailure+2,'Collapsing does not reload');
    await olderToggle.click();
    await olderRegion.getByRole('button',{name:'Remove disjoint.csv'}).waitFor();
    await page.waitForFunction(()=>!document.querySelector('[aria-label="Remove disjoint.csv"]').disabled);
    assert.equal(historyReads,beforeFailure+3,'Reopening refreshes again');
    await page.setViewportSize({width:390,height:844});
    const mobileHistory=await olderRegion.boundingBox(),mobileDialog=await settings.boundingBox(),mobileClose=await settings.getByRole('button',{name:'Close',exact:true}).boundingBox();
    assert.ok(mobileHistory&&mobileHistory.height<=260&&mobileDialog&&mobileDialog.height<=844*.9+2,'Long history stays bounded on mobile');
    assert.ok(mobileClose&&mobileDialog&&mobileClose.y>=mobileDialog.y&&mobileClose.y+mobileClose.height<=mobileDialog.y+mobileDialog.height+1,'Close stays within the mobile popup');
    await closeSettings();
    assert.equal(writes,3);
    assert.equal(importEnabled,true);
    assert.equal(settingWrites,5);
    // Another account gets its own folder; insufficient or ambiguous data
    // remains in the same existing pending-files wizard, even in Manual mode.
    await page.setViewportSize({width:1280,height:720});
    await openSettings(otherAccount);
    assert.equal(await automatic.isChecked(),false);
    await automatic.click();
    // A directory already enrolled for the first account cannot be reused.
    await settings.getByRole('button',{name:'Choose folder',exact:true}).click();
    await settings.getByRole('alert').getByText(/Choose a different folder for this account/).waitFor();
    await page.evaluate(()=>window.__folderName='Other CSV folder');
    const otherUpload=page.waitForResponse(r=>r.url().endsWith('/folders/browser-ingest')&&r.request().postDataJSON().sourceAccount===otherAccount);
    await settings.getByRole('button',{name:'Choose folder',exact:true}).click();
    await settings.getByText('Other CSV folder · Read only').waitFor();
    await otherUpload;
    await noExtraControls();
    await settings.getByText('Pending files (2)',{exact:true}).waitFor();
    await settings.getByRole('button',{name:'Ignore wrong.csv',exact:true}).click();
    const ignoreDialog=page.getByRole('dialog',{name:'Ignore pending CSV file?'});
    await ignoreDialog.getByRole('button',{name:'Ignore',exact:true}).click();
    await settings.getByText('Pending files (1)',{exact:true}).waitFor();
    assert.equal(ignoredPending,1);
    await closeSettings();
    await accountCard.click();
    await otherTile.getByText('Review pending files (1)',{exact:true}).waitFor();
    await otherTile.getByRole('button',{name:'Review CSV import for '+otherAccount}).click();
    await question.getByRole('combobox',{name:'Trades fee interpretation'}).waitFor();
    assert.equal(backgroundReads,1);assert.equal(writes,3);
    assert.equal(lastPreview.sourceAccount,otherAccount);
    assert.equal(lastPreview.files[0].base64,Buffer.from(trades).toString('base64'));
    await review.getByRole('button',{name:'Clear preview'}).click();
    await closeReview();
    await openSettings(otherAccount);
    await automatic.click();
    await settings.getByRole('button',{name:'Change folder',exact:true}).waitFor({state:'hidden'});
    assert.equal(await automatic.isChecked(),false);
    assert.equal(await settings.getByRole('button',{name:'Change folder',exact:true}).count(),0);
    assert.equal(backgroundWatches.find(w=>w.account===otherAccount).mode,'manual');
    assert.equal(backgroundWatches.find(w=>w.account===otherAccount).pending.length,1);
    await closeSettings();
    assert.equal(writes,3);
    const beforeReloadUploads=browserUploads;
    const restoredBrowserUpload=page.waitForResponse(r=>r.url().endsWith('/folders/browser-ingest')&&r.request().postDataJSON().sourceAccount===account);
    await page.reload();
    await menuItem.waitFor();
    await restoredBrowserUpload;
    assert.ok(browserUploads>beforeReloadUploads,'Remembered browser folder scanned without opening Tools after reload');
    assert.equal(browserSaved,1,'Repeat bytes not imported again');
    assert.equal(backgroundWatches.find(w=>w.account===otherAccount).mode,'manual');
    await open();
    await openSettings(otherAccount);
    assert.equal(await automatic.isChecked(),false,'Paused setting survives reopening RR');
    const picksAfterReload=await page.evaluate(()=>window.__folderPickCount||0);
    const resumeOther=page.waitForResponse(r=>r.url().endsWith('/folders/browser-ingest')&&r.request().postDataJSON().sourceAccount===otherAccount);
    await automatic.click();
    await settings.getByText('Other CSV folder · Read only').waitFor();
    assert.equal(await page.evaluate(()=>window.__folderPickCount||0),picksAfterReload,'Paused folder persisted across reload');
    await resumeOther;
    assert.equal(browserSaved,1,'Re-enable does not duplicate saved files');
    await automatic.click();
    await settings.getByRole('button',{name:'Change folder',exact:true}).waitFor({state:'hidden'});
    assert.equal(await automatic.isChecked(),false);
    await closeSettings();
    await providerSettings.click();
    await page.evaluate(()=>localStorage.clear()); // No device-local feature flag.
    await page.reload();
    await menuItem.waitFor();
    assert.equal(await checkbox.isChecked(),true,'Server preference survives clearing browser storage');
    importEnabled=null; // Existing journal with no prior explicit setting.
    await page.reload();
    await menuItem.waitFor();
    assert.equal(await checkbox.isChecked(),true,'Existing CSV accounts are visible by default');
    // The authoritative link status, not the account name or old selection,
    // controls grouping. No data or settings change when the flag changes.
    accountLinked=false;
    await page.reload();
    await menuItem.waitFor();
    await open();
    await normalGrid.getByRole('article',{name:'CSV account '+account,exact:true}).waitFor();
    assert.equal(await linkedToggle.count(),0);
    assert.equal(await normalGrid.getByRole('article').count(),2);
    // Disabling Topstep with Generic still enabled leaves the tool and only
    // the generic mapping group. Disabling the last provider hides the tool.
    await providerSettings.click();
    await genericCheckbox.click();
    await page.waitForFunction(()=>{const el=document.querySelector('[aria-label="Generic CSV provider settings"] input');return el?.checked&&!el.disabled;});
    await checkbox.click();
    await page.waitForFunction(()=>{const el=document.querySelector('[aria-label="Topstep provider settings"] input');return el&&!el.checked&&!el.disabled;});
    await menuItem.waitFor();
    await open();
    await genericGroup.waitFor();
    assert.equal(await providerGroup.count(),0);
    // Confirmed import is the only write. Same account + same bytes is idempotent.
    await genericTile.locator('input[type=file]').setInputFiles(genericFile);
    await genericWizard.getByLabel('CSV format',{exact:true}).waitFor();
    await genericWizard.getByRole('button',{name:'Continue',exact:true}).click();
    await genericWizard.getByLabel('Commissions fixed value',{exact:true}).fill('0.8');
    await genericWizard.getByRole('button',{name:'Review',exact:true}).click();
    const rememberValues=genericWizard.getByRole('checkbox',{name:/Remember these fixed values/});
    assert.equal(await rememberValues.isChecked(),true);await rememberValues.uncheck();
    await genericWizard.getByRole('button',{name:'Review journal import',exact:true}).click();
    await genericWizard.getByRole('region',{name:'Journal import confirmation'}).waitFor();
    assert.equal(genericWrites,0);
    await genericWizard.getByRole('button',{name:'Import to journal',exact:true}).click();
    await genericWizard.waitFor({state:'hidden'});
    assert.equal(genericWrites,1);
    const savedTile=genericGroup.locator('[data-csv-drop-tile="generic-'+genericAccounts[0].id+'"]');
    await savedTile.getByRole('heading',{name:'Generic Demo',exact:true}).waitFor();
    await savedTile.locator('input[type=file]').setInputFiles(genericFile);
    const savedWizard=page.getByRole('dialog',{name:'Import generic CSV · Generic Demo'});
    await savedWizard.getByText(/Saved format:/).waitFor();
    assert.equal(await savedWizard.getByLabel('Account name',{exact:true}).isDisabled(),true);
    await savedWizard.getByRole('button',{name:'Continue',exact:true}).click();
    await savedWizard.getByLabel('Commissions fixed value',{exact:true}).fill('0.8');
    assert.equal(await savedWizard.getByLabel('Instrument',{exact:true}).isDisabled(),true);
    await savedWizard.getByRole('button',{name:'Review',exact:true}).click();
    await savedWizard.getByRole('button',{name:'Review journal import',exact:true}).click();
    await savedWizard.getByText(/exact file is already saved/).waitFor();
    await savedWizard.getByRole('button',{name:'Import to journal',exact:true}).click();
    await savedWizard.waitFor({state:'hidden'});
    assert.equal(genericWrites,2);assert.equal(genericBatches.length,1);
    // Changed and identical trades each need an explicit choice before import.
    genericDecisions=true;
    await savedTile.locator('input[type=file]').setInputFiles(genericFile);
    await savedWizard.getByText(/Saved format:/).waitFor();
    await savedWizard.getByRole('button',{name:'Continue',exact:true}).click();
    await savedWizard.getByLabel('Commissions fixed value',{exact:true}).fill('0.8');
    await savedWizard.getByRole('button',{name:'Review',exact:true}).click();
    await savedWizard.getByRole('button',{name:'Review journal import',exact:true}).click();
    await savedWizard.getByRole('list',{name:'Changed trades'}).getByText(/Commissions: 0.8 → 1.3/).waitFor();
    await savedWizard.getByText(/edited in the journal/).waitFor();
    await savedWizard.getByText(/1 trade you deleted or left out earlier will stay out/).waitFor();
    const decide=savedWizard.getByRole('button',{name:'Import to journal',exact:true});
    assert.equal(await decide.isEnabled(),false);
    await savedWizard.getByRole('radio',{name:/Update them to the values in this file/}).check();
    assert.equal(await decide.isEnabled(),false);
    await savedWizard.getByRole('checkbox',{name:/Import them as separate trades/}).check();
    assert.equal(await decide.isEnabled(),false);
    assert.equal(await savedWizard.getByText(/already in Copy/).count(),0,'an answered account is not asked about again');
    await savedWizard.getByRole('group',{name:'1 trade is already in Broker'}).getByRole('radio',{name:/They are separate trades/}).check();
    assert.equal(await decide.isEnabled(),true);
    const decisionBounds=await savedWizard.boundingBox();
    assert.ok(decisionBounds&&decisionBounds.x>=0&&decisionBounds.x+decisionBounds.width<=page.viewportSize().width,'Import decisions fit the viewport');
    if(process.env.RR_CSV_SHOT)await page.screenshot({path:process.env.RR_CSV_SHOT+'-decisions.png'});
    await decide.click();
    await savedWizard.waitFor({state:'hidden'});
    genericDecisions=false;assert.equal(genericWrites,3);
    await savedTile.getByRole('button',{name:'Settings for Generic Demo'}).click();
    const genericHistory=page.getByRole('dialog',{name:'Generic CSV account · Generic Demo'});
    const sharedTrades=genericHistory.getByRole('region',{name:'Trades in other accounts'});
    await sharedTrades.getByText('1 trade in both, kept as separate trades').waitFor();
    await sharedTrades.getByRole('button',{name:'Remove copies here'}).click();
    await page.getByRole('button',{name:'Remove copies',exact:true}).click();
    await sharedTrades.getByText('1 trade removed.').waitFor();
    await sharedTrades.getByRole('button',{name:'Add here too'}).waitFor();
    await genericHistory.getByRole('button',{name:'Remove',exact:true}).click();
    await genericHistory.getByRole('region',{name:'File action preview'}).waitFor();
    assert.equal(genericHistoryWrites,0);
    await genericHistory.getByRole('button',{name:'Confirm removal'}).click();
    await genericHistory.getByRole('button',{name:'Restore',exact:true}).click();
    assert.equal(genericHistoryWrites,1);
    await genericHistory.getByRole('button',{name:'Confirm restore'}).click();
    await genericHistory.getByRole('button',{name:'Remove',exact:true}).waitFor();
    assert.equal(genericHistoryWrites,2);
    const genericAutomatic=genericHistory.getByRole('checkbox',{name:'Enable automatic browser import'});
    await genericAutomatic.click();
    await page.evaluate(()=>{window.__folderName='Generic CSV folder';});
    await genericHistory.getByRole('button',{name:'Choose folder',exact:true}).click();
    await genericHistory.getByText('Generic CSV folder · Read only').waitFor();
    await genericHistory.getByText('generic-new.csv',{exact:true}).waitFor({timeout:20000});
    assert.equal(genericUploads,1);
    await genericHistory.getByRole('button',{name:'Review',exact:true}).click();
    await savedWizard.getByLabel('Account name',{exact:true}).waitFor();
    await savedWizard.getByRole('button',{name:'Cancel',exact:true}).click();
    await savedWizard.waitFor({state:'hidden'});
    await savedTile.getByRole('button',{name:'Settings for Generic Demo'}).click();
    await genericHistory.getByRole('button',{name:'Ignore',exact:true}).click();
    await page.getByRole('dialog',{name:'Ignore pending CSV file?'}).getByRole('button',{name:'Ignore',exact:true}).click();
    await genericHistory.getByText('generic-new.csv',{exact:true}).waitFor({state:'hidden'});
    await genericAutomatic.click();
    await genericHistory.getByRole('button',{name:'Change folder',exact:true}).waitFor({state:'hidden'});
    const fixedValue=genericHistory.getByLabel('Commissions saved fixed value',{exact:true});
    assert.equal(await fixedValue.inputValue(),'');
    await fixedValue.fill('0.8');
    await genericHistory.getByRole('button',{name:'Save fixed values',exact:true}).click();
    await genericHistory.getByText('Fixed values saved.',{exact:true}).waitFor();
    assert.deepEqual(genericAccounts[0].fixedValues,{commissions:'0.8'});
    await genericHistory.getByRole('button',{name:'Close',exact:true}).click();
    await savedTile.locator('input[type=file]').setInputFiles(genericFile);
    await savedWizard.getByText(/Saved format:/).waitFor();
    await savedWizard.getByRole('button',{name:'Continue',exact:true}).click();
    await savedWizard.getByRole('table',{name:'Mapped trade preview'}).waitFor();
    await savedWizard.getByRole('button',{name:'Back',exact:true}).click();
    assert.equal(await savedWizard.getByLabel('Commissions fixed value',{exact:true}).inputValue(),'0.8');
    await savedWizard.getByRole('button',{name:'Cancel',exact:true}).click();
    await savedWizard.waitFor({state:'hidden'});
    // A shared mapping update must not change a pinned account until confirmed.
    const pinnedVersion=genericAccounts[0].formatVersion;
    await genericTile.locator('input[type=file]').setInputFiles(secondGeneric);
    await genericWizard.getByLabel('CSV format',{exact:true}).waitFor();
    await genericWizard.getByRole('button',{name:'Continue',exact:true}).click();
    await genericWizard.getByLabel('Commissions',{exact:true}).selectOption('market');
    await genericWizard.getByLabel('MES commissions round-trip rate',{exact:true}).fill('0.4');
    await genericWizard.getByRole('button',{name:'Review',exact:true}).click();
    await mapped.getByRole('cell',{name:'18.00 USD',exact:true}).waitFor();
    await genericWizard.getByRole('button',{name:'Save new format version',exact:true}).click();
    await genericWizard.getByRole('status').getByText(/Format saved/).waitFor();
    assert.equal(genericAccounts[0].formatVersion,pinnedVersion);
    assert.equal(savedFormats[0].definition.mapping.commissions.mode,'market');
    assert.ok(!JSON.stringify(savedFormats[0].definition).includes('0.4'));
    await genericWizard.getByRole('button',{name:'Close',exact:true}).click();
    await genericWizard.waitFor({state:'hidden'});
    await savedTile.getByRole('button',{name:'Settings for Generic Demo'}).click();
    await genericHistory.getByRole('button',{name:'Review format update'}).click();
    const revisionPreview=genericHistory.locator('[aria-label="Format revision preview"]');
    await revisionPreview.getByText(/Fixed value → Market rate/).waitFor();
    await revisionPreview.getByText(/Automatic import will switch to Manual/).waitFor();
    assert.equal(revisionWrites,0);
    await revisionPreview.getByRole('button',{name:'Cancel update'}).click();
    assert.equal(revisionWrites,0);
    await genericHistory.getByRole('button',{name:'Review format update'}).click();
    await revisionPreview.getByRole('button',{name:'Use latest revision'}).click();
    const gearRate=genericHistory.getByLabel('MES commissions round-trip rate',{exact:true});
    await gearRate.waitFor();
    assert.equal(revisionWrites,1);
    assert.deepEqual(genericAccounts[0].fixedValues,{});
    assert.equal(genericBatches.length,1);
    assert.equal(await gearRate.inputValue(),'');
    await gearRate.fill('0.4');
    await genericHistory.getByRole('button',{name:'Save market rates'}).click();
    await genericHistory.getByText('Market rates saved.',{exact:true}).waitFor();
    assert.equal(rateWrites,1);
    assert.deepEqual(genericAccounts[0].marketRates,{MES:{commissions:'0.4'}});
    await genericHistory.getByRole('button',{name:'Close',exact:true}).click();
    await savedTile.locator('input[type=file]').setInputFiles(genericFile);
    await savedWizard.getByText(/Saved format:/).waitFor();
    await savedWizard.getByRole('button',{name:'Continue',exact:true}).click();
    await savedWizard.getByRole('table',{name:'Mapped trade preview'}).waitFor();
    await savedWizard.getByRole('button',{name:'Back',exact:true}).click();
    assert.equal(await savedWizard.getByLabel('MES commissions round-trip rate',{exact:true}).inputValue(),'0.4');
    await savedWizard.getByRole('button',{name:'Cancel',exact:true}).click();
    await savedWizard.waitFor({state:'hidden'});
    // Rename preserves the same account tile and broker source identity.
    const stableId=genericAccounts[0].id;
    await savedTile.getByRole('button',{name:'Settings for Generic Demo'}).click();
    const management=genericHistory.locator('[aria-label="Account management"]');
    await management.getByLabel('RR account name').fill('My renamed account');
    await management.getByRole('button',{name:'Review rename'}).click();
    const actionPreview=management.locator('[aria-label="Account action preview"]');
    await actionPreview.getByText(/Rename Generic Demo to My renamed account/).waitFor();
    assert.equal(manageWrites,0);
    await actionPreview.getByRole('button',{name:'Confirm rename'}).click();
    await genericHistory.waitFor({state:'hidden'});
    await savedTile.getByRole('heading',{name:'My renamed account',exact:true}).waitFor();
    assert.equal(genericAccounts[0].id,stableId);
    assert.equal(genericAccounts[0].sourceAccountName,'Generic Demo');
    assert.equal(genericBatches.length,1);
    assert.equal(manageWrites,1);
    await savedTile.getByRole('button',{name:'Settings for My renamed account'}).click();
    const renamedGear=page.getByRole('dialog',{name:'Generic CSV account · My renamed account'});
    await renamedGear.getByText('CSV source account: Generic Demo',{exact:true}).waitFor();
    await renamedGear.getByRole('button',{name:'Review account removal'}).click();
    const removePreview=renamedGear.locator('[aria-label="Account action preview"]');
    const permanent=removePreview.getByRole('button',{name:'Permanently remove account'});
    await permanent.waitFor();
    assert.equal(await permanent.isDisabled(),true);
    await removePreview.getByRole('checkbox',{name:/I understand this account removal is permanent/}).check();
    await removePreview.getByRole('button',{name:'Cancel action'}).click();
    assert.equal(manageWrites,1);
    await renamedGear.getByRole('button',{name:'Review account removal'}).click();
    await permanent.waitFor();
    assert.equal(await permanent.isDisabled(),true);
    await removePreview.getByRole('checkbox',{name:/I understand this account removal is permanent/}).check();
    await permanent.click();
    await renamedGear.waitFor({state:'hidden'});
    await savedTile.waitFor({state:'detached'});
    assert.equal(manageWrites,2);
    assert.equal(genericAccounts.length,0);assert.equal(genericBatches.length,0);assert.equal(genericWatches.length,0);
    assert.equal(savedFormats.length,1);assert.equal(genericWrites,3);
    await providerSettings.click();
    await genericCheckbox.click();
    await menuItem.waitFor({state:'detached'});
    assert.equal(writes,3);
    assert.deepEqual(errors, []);
  } finally {
    try { await browser?.close(); }
    finally { await rm(output, {recursive: true, force: true}); }
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
