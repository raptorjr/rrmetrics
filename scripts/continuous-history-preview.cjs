// Run from the repository root with Playwright and Chromium installed.
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const webpack = require('webpack');
const { chromium } = require('playwright');
const { getAppliedTheme } = require('../shared/appThemes');

async function verifyPreview() {
  const output = await mkdtemp(path.join(tmpdir(), 'rr-preview-'));
  let browser;
  try {
    const config = require('../webpack.config');
    await new Promise((resolve, reject) => {
      webpack({
        ...config,
        entry: { preview: './scripts/continuous-history-preview.fixture.jsx' },
        output: { ...config.output, path: output },
        optimization: { minimize: false },
      }, (error, stats) => {
        if (error || stats.hasErrors()) reject(error || new Error(stats.toString('errors-only')));
        else resolve();
      });
    });

    browser = await chromium.launch(process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {});
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    // HTTP-intercepted fixture only; production requires trusted HTTPS.
    await page.addInitScript(()=>{if(!crypto.randomUUID)crypto.randomUUID=()=> '12345678-1234-4234-9234-123456789abc';});
    page.on('pageerror', error => errors.push(error.message));
    const injected=new Set();
    page.on('console', message => {
      if(message.text()==='Failed to load resource: net::ERR_FAILED'&&injected.delete(message.location().url))return;
      if(message.type()==='error'&&!(message.location().url.includes('/api/economic-calendar/archive')&&message.text().includes('400 (Bad Request)')))errors.push(message.text());
    });
    const bars = [];
    for (let day = 0; bars.length < 252; day++) {
      if (day % 7 >= 5) continue;
      const open = 3100 + day * 1.8 + 55 * Math.sin(day / 10);
      const close = open + (day % 2 ? 14 : -13);
      bars.push({ time: Date.UTC(2025, 11, 8 + day) / 1000, open, close,
        high: Math.max(open, close) + 8, low: Math.min(open, close) - 6, volume: 1200 + day * 25 });
    }
    const requestedTimeframes=[];
    const navStart=Date.UTC(2026,0,5,15),navEnd=navStart+119*60000,navSource='c'.repeat(64);
    const navBars=Array.from({length:120},(_,i)=>({timestamp:navStart+i*60000,open:20000+i*.25,high:20000+i*.25+.5,low:20000+i*.25-.5,close:20000+i*.25,volume:10}));
    let navRevision=0,navCheckpoint=null,navIndexReads=0;
    const scanner={liveEnabled:true,schedulerStarted:true,devices:1,sources:[{id:'scanner-fixture',enabled:true,monitoringEnabled:true,monitorState:'listening',lastTradeAt:Date.UTC(2026,10,9,23,30),subscribedContracts:['CON.F.US.MGC.G27'],contracts:[{contract_id:'CON.F.US.MGC.G27',name:'MGC',tick_size:.1}]}],alerts:[]};
    let scannerRequests=[],sharedDrawings={revision:0,drawings:[]},mobileLayout=null,touchSequence=0;
    let failAccessories=false;
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://preview.test') return route.abort();
      if (url.pathname === '/') return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script src="/previewBundle.js"></script>',
      });
      if (['/preview.css', '/previewBundle.js'].includes(url.pathname)) {
        return route.fulfill({ path: path.join(output, url.pathname.slice(1)) });
      }
      if(url.pathname==='/api/market-data/query'&&url.searchParams.get('instrument')==='MNQ'&&Date.parse(url.searchParams.get('replayStart')??url.searchParams.get('start'))===navStart){
        if(url.searchParams.has('replayIndex')){navIndexReads++;return route.fulfill({json:{replaySource:navSource,totalBars:120,pages:[{firstIndex:0,count:120,startTime:new Date(navStart).toISOString(),endTime:new Date(navEnd).toISOString()}]}});}
        return route.fulfill({json:{replaySource:navSource,bars:navBars.filter(b=>b.timestamp>=Date.parse(url.searchParams.get('start'))&&b.timestamp<=Date.parse(url.searchParams.get('end')))}});
      }
      if(url.pathname==='/api/backtesting/replay-sessions/navigation-fixture/checkpoint'){
        const body=route.request().postDataJSON();assert.equal(body.revision,navRevision);
        navCheckpoint=body.checkpoint;return route.fulfill({json:{revision:++navRevision}});
      }
      if(url.pathname==='/api/backtesting/order-ticket-preferences')return route.fulfill({json:{settings:{presets:[1,2,3,5,10]}}});
      if(url.pathname==='/api/backtesting/concentration-settings')return route.fulfill({json:{profileKey:'fixture',settings:{...require('../client/utils/concentrationTimer').DEFAULT_SETTINGS,enabled:false}}});
      if(url.pathname==='/api/strategies/published')return route.fulfill({json:{strategies:[]}});
      if(url.pathname==='/api/backtesting/live-layout/provider-mobile'){
        if(route.request().method()==='PUT'){mobileLayout=route.request().postDataJSON();assert.equal(mobileLayout.layout,'1x1');assert.equal(mobileLayout.cells.length,1);assert.deepEqual(mobileLayout.rrDrawings,{});assert.deepEqual(mobileLayout.cells[0].chart.drawings,[]);}
        return route.fulfill({json:{layout:mobileLayout}});
      }
      if(failAccessories&&['/api/backtesting/live-drawings/read','/api/level-alerts/status'].includes(url.pathname)){injected.add(url.href);return route.abort();}
      if(url.pathname.startsWith('/api/backtesting/live-drawings/')){
        const body=route.request().postDataJSON();assert.equal(body.sourceId,'scanner-fixture');assert.equal(body.contractId,'CON.F.US.MGC.G27');
        if(url.pathname.endsWith('/write')){
         if(body.revision!==sharedDrawings.revision)return route.fulfill({status:409,json:{...sharedDrawings,error:'Conflict'}});
         sharedDrawings={revision:sharedDrawings.revision+1,drawings:body.drawings};
         scanner.alerts=scanner.alerts.filter(a=>!a.attached_drawing_id||body.drawings.some(d=>d.id===a.attached_drawing_id));
         for(const a of scanner.alerts)if(a.attached_drawing_id)a.level=body.drawings.find(d=>d.id===a.attached_drawing_id).anchors[0].price;
        }
        return route.fulfill({json:sharedDrawings});
      }
      if(url.pathname.startsWith('/api/level-alerts/')){
        const action=url.pathname.split('/').at(-1),body=route.request().postDataJSON();
        if(action!=='status')scannerRequests.push({action,body});
        if(action==='create'){
          assert.equal(body.sourceId,'scanner-fixture');assert.equal(body.contractId,'CON.F.US.MGC.G27');
          assert.equal(body.shared.revision,sharedDrawings.revision);assert.ok(sharedDrawings.drawings.some(d=>d.id===body.shared.originalDrawingId));
          sharedDrawings={revision:sharedDrawings.revision+1,drawings:sharedDrawings.drawings.filter(d=>d.id!==body.shared.originalDrawingId)};
          scanner.alerts.push({id:'fixture-alert',source_id:body.sourceId,contract_id:body.contractId,drawing_id:body.drawing.id,drawing_type:body.drawing.type,drawing_time:body.drawing.time,level:body.level,name:body.name,direction:body.direction,status:'armed'});
        }else if(action==='create-touch'){
          if(body.attachment){
            assert.equal(body.attachment.revision,sharedDrawings.revision);
            assert.ok(sharedDrawings.drawings.some(d=>d.id===body.attachment.id&&d.anchors[0].price===body.level));
          }
          if(!body.attachment||!scanner.alerts.some(a=>a.attached_drawing_id===body.attachment.id)){
            scanner.alerts.push({id:'touch-'+(++touchSequence),source_id:body.sourceId,contract_id:body.contractId,attached_drawing_id:body.attachment?.id||null,drawing_id:null,level:body.level,name:body.name,timeframe:body.timeframe,condition:'touch',status:'armed'});
          }
        }else if(action==='update-row'){
          const a=scanner.alerts.find(a=>a.id===body.id);assert.ok(a);assert.equal(Object.keys(body).length,2);
          if(body.timeframe!==undefined)a.timeframe=body.timeframe;
          else{assert.ok(!a.attached_drawing_id&&!a.drawing_id);a.level=body.level;}
        }else if(action==='pause'||action==='arm'){
          const a=scanner.alerts.find(a=>a.id===body.id);assert.ok(a);a.status=action==='arm'?'armed':'paused';
        }else if(action==='edit-touch'){
          const a=scanner.alerts.find(a=>a.id===body.id);assert.ok(a);
          if(a.attached_drawing_id)assert.equal(a.level,body.level);
          Object.assign(a,{level:body.level,timeframe:body.timeframe});
        }else if(action==='events'){
          assert.ok(scanner.alerts.some(a=>a.id===body.id));
          return route.fulfill({json:{events:[{id:'fixture-event',trade_ms:Date.UTC(2026,10,9,23,45),contract_id:'CON.F.US.MGC.G27',price:3800,level:3800,deliveries:[]}]}});
        }else if(action==='remove'){
          scanner.alerts=scanner.alerts.filter(a=>a.id!==body.id);
        }else if(action==='drawing-change'){
          const a=scanner.alerts.find(a=>a.drawing_id===body.drawingId);assert.ok(a);
          if(body.removed){scanner.alerts=scanner.alerts.filter(x=>x.id!==a.id);}
          else{a.level=body.level;a.drawing_time=body.time;}
        }else assert.equal(action,'status');
        return route.fulfill({json:action==='create'?{...scanner,sharedDrawings}:scanner});
      }
      if(url.pathname==='/api/position-monitor/status')return route.fulfill({json:{running:true,devices:1,sources:[],messages:[]}});
      if(url.pathname==='/api/notifications/status')return route.fulfill({json:{publicKey:'AA',serverNow:Date.now(),devices:[],currentId:null}});
      if (url.pathname.startsWith('/api/') && url.pathname !== '/api/live/market-continuous-preview') return route.fulfill({json:{}});
      assert.equal(url.pathname, '/api/live/market-continuous-preview');
      const request=route.request().postDataJSON(),tf=request.timeframe??'1d';
      assert.ok(['1d','1h','2h','4h'].includes(tf));
      assert.deepEqual(request, { connectionId: 1, contractId: 'CON.F.US.MGC.G27', ...(tf==='1d'?{}:{timeframe:tf}) });
      requestedTimeframes.push(tf);
      const size=tf==='2h'?2:tf==='4h'?4:1;
      const hourlyBars=tf==='1d'?bars:Array.from({length:252/size},(_,i)=>{
        const open=3100+Math.sin(i/7)*30+i/2,close=open+(i%2?8:-8);
        return {time:Date.UTC(2026,0,1)/1000+i*size*3600,open,close,high:Math.max(open,close)+3,low:Math.min(open,close)-3,volume:100*size,
          sourceContractId:'CON.F.US.MGC.G27',adjustmentTicks:0,source:size===1?'native-hourly':'aggregated-hourly',observedHours:size};
      });
      return route.fulfill({ json: {
        anchor: 'CON.F.US.MGC.G27', marketKey: 'F.US.MGC', tickSize: 0.1,
        policy: tf==='1d'?'dominant-delivery-prior-native-close-daily-preview-v1':'dominant-delivery-prior-native-close-hourly-preview-v1',
        ...(tf==='1d'?{}:{timeframe:tf}),
        chartApproved: false, intradayBoundariesVerified: false, reason: 'search-boundary',
        from: tf==='1d'?'2025-12-08':'2026-01-01', bars:hourlyBars, missingWeekdays: [],
        segments: ['G26', 'J26', 'M26', 'Q26', 'Z26', 'G27'].map((delivery, i) => ({
          contractId: `CON.F.US.MGC.${delivery}`, adjustmentTicks: 150 * (5 - i),
          firstTradingDate: new Date(bars[i * 42].time * 1000).toISOString().slice(0, 10),
        })),
        counts: tf==='1d'?{ hourly: 248, native: 2, holiday: 2 }:{observedHours:252,partialBuckets:0,mixedBuckets:0,omittedHours:0},
      } });
    });

    const palette = getAppliedTheme().palettes.dark;
    const colors = [palette.positive, palette.negative].map(color => Number.parseInt(color.slice(1), 16));
    const dialog = page.getByRole('dialog', { name: 'MGC · Continuous history preview' });
    const open = () => page.getByRole('button', { name: 'Open MGC preview' }).click();
    async function expectCandles(width, previousWidth) {
      await page.waitForFunction(({ colors, width, previousWidth }) => {
        const canvas = document.querySelector('dialog canvas');
        if (!canvas || canvas.width < width || canvas.width === previousWidth || canvas.height < 200) return false;
        const ctx = canvas.getContext('2d');
        const pixels = ctx.getImageData(0, 0, canvas.width - 100, canvas.height - 30).data;
        const counts = [0, 0];
        for (let i = 0; i < pixels.length; i += 4) {
          const color = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
          if (pixels[i + 3] === 255 && color === colors[0]) counts[0]++;
          if (pixels[i + 3] === 255 && color === colors[1]) counts[1]++;
        }
        return counts.every(count => count > 50);
      }, { colors, width, previousWidth }, { timeout: 10000 });
      const size = await dialog.locator('canvas').first().evaluate(canvas => [canvas.width, canvas.height]);
      console.log(`MGC candle colors rendered at ${size.join(' × ')}`);
      assert.equal(await dialog.getByRole('alert').count(), 0);
      return size;
    }
    await page.goto('http://preview.test/');
    await open();
    await dialog.getByText(/252 daily candles · 6 deliveries/).waitFor();
    const [initialWidth] = await expectCandles(1200);
    await page.setViewportSize({ width: 840, height: 650 });
    await expectCandles(700, initialWidth);
    await dialog.getByRole('button', { name: 'Close' }).click();
    assert.equal(await dialog.count(), 0);
    await open();
    await expectCandles(700);
    if (process.env.PREVIEW_SCREENSHOT) await dialog.screenshot({ path: process.env.PREVIEW_SCREENSHOT });
    for(const [label,count] of [['1H',252],['2H',126],['4H',63],['1D',252]]){
      const button=dialog.getByRole('button',{name:label,exact:true});
      await button.click();
      await dialog.getByText(new RegExp(count+' '+(label==='1D'?'daily':label)+' candles · 6 deliveries')).waitFor();
      assert.equal(await button.getAttribute('aria-pressed'),'true');
      if(label!=='1D')await dialog.getByText(/252 observed native hours/).waitFor();
      await expectCandles(700);
    }
    assert.deepEqual(requestedTimeframes,['1d','1d','1h','2h','4h','1d']);
    assert.deepEqual(errors, []);
    await dialog.getByRole('button', { name: 'Close' }).click();
    // The prior 840px viewport tests the responsive history modal, not the
    // full desktop header. At narrower widths the market slot scrolls.
    await page.setViewportSize({width:1440,height:900});
    await page.getByRole('button', { name: 'Open Live fixture' }).click();
    const liveStatus = page.locator('[data-live-workspace] [data-rr-history-status]');
    const sessions=page.locator('[data-rr-session-indicators]'),exchange=sessions.locator('[data-rr-session="exchange"]'),trading=sessions.locator('[data-rr-session="provider"]');
    await exchange.waitFor();assert.equal(await exchange.textContent(),'2h');assert.equal(await trading.textContent(),'1h 10m');
    assert.equal(await trading.getAttribute('data-state'),'open');
    assert.equal(await page.locator('.tcw-statusbar [data-tcw-part~="statusBar.market"]:visible').count(),0);
    await page.evaluate(()=>window.liveSessionFixture.setClock(Date.parse('2026-12-07T21:08Z')));
    await page.waitForFunction(()=>document.querySelector('[data-rr-session="provider"]')?.dataset.state==='warning');
    assert.equal(await trading.textContent(),'2m');
    await page.evaluate(()=>window.liveSessionFixture.setClock(Date.parse('2026-12-07T21:10Z')));
    await page.waitForFunction(()=>document.querySelector('[data-rr-session="provider"]')?.dataset.state==='closed');
    assert.equal(await exchange.getAttribute('data-state'),'open');
    await trading.click();
    const tradingDialog=page.getByRole('dialog',{name:'Provider trading session'});
    await tradingDialog.getByText(/Topstep trading closed/).waitFor();
    await tradingDialog.getByRole('button',{name:'Close'}).click();
    await page.evaluate(()=>window.liveSessionFixture.setClock(Date.parse('2026-12-07T22:00Z')));
    await trading.waitFor({state:'detached'});assert.equal(await exchange.getAttribute('data-state'),'closed');
    await page.evaluate(()=>{window.liveSessionFixture.setClock(Date.parse('2026-12-07T20:00Z'));window.liveSessionFixture.setProvider(false);});
    await page.waitForFunction(()=>document.querySelector('[data-rr-session="exchange"]')?.dataset.state==='open');
    assert.equal(await trading.count(),0);
    await page.evaluate(()=>window.liveSessionFixture.setProvider(true));await trading.waitFor();
    const bar=sessions.locator('xpath=ancestor::div[contains(@class,"tcw-statusbar")]');
    const chart=page.locator('[data-live-workspace] .tcw-grid-cell').first(),before=await chart.boundingBox();
    const sessionBefore=await sessions.boundingBox();
    await page.evaluate(()=>window.liveSessionFixture.setNotice('Account synchronization interrupted · trading paused.'));
    const accountStatus=page.locator('[data-rr-account-status]');
    await accountStatus.waitFor();
    const sessionAfter=await sessions.boundingBox(),accountBox=await accountStatus.boundingBox();
    assert.ok(accountBox.x+accountBox.width<=sessionAfter.x+1,'Account notice appears before both session indicators');
    assert.ok(Math.abs(sessionAfter.x-sessionBefore.x)<1,'Session countdowns must not jump left when an account notice appears');
    const after=await chart.boundingBox();assert.ok(Math.abs(after.height-before.height)<1&&Math.abs(after.y-before.y)<1,'Status changes must not resize the chart');
    assert.ok(await bar.count()===1);
    await page.evaluate(()=>window.liveSessionFixture.setNotice(null));
    await page.locator('[data-rr-account-status]').waitFor({state:'detached'});
    assert.ok(Math.abs((await sessions.boundingBox()).x-sessionBefore.x)<1,'Session countdowns stay anchored after notice clears');
    const marketStrip=page.locator('[data-rr-market-daily-strip]');
    await marketStrip.getByRole('button',{name:/MGC \+0.26%/}).waitFor();
    const marketButton=marketStrip.getByRole('button',{name:/MGC \+0.26%/});
    await marketButton.click();
    assert.equal(await marketButton.getAttribute('aria-pressed'),'true');
    const connections=await page.getByRole('button',{name:'Connections fixture'}).boundingBox();
    const strip=await marketStrip.boundingBox(),account=await page.locator('[data-fixture-account]').boundingBox();
    assert.ok(connections.x+connections.width<=strip.x&&strip.x+strip.width<=account.x,'Market strip must be between connections and account');
    assert.ok(Math.abs(connections.y+connections.height/2-strip.y-strip.height/2)<2&&Math.abs(account.y+account.height/2-strip.y-strip.height/2)<2,'Header groups must be vertically aligned');
    const percentCell=marketStrip.locator('[data-rr-daily-percent]');
    const stableBefore=await percentCell.boundingBox();
    // DOM-only width regression: missing/negative/positive text must not
    // change the percentage slot width or move the centered account.
    const headerGeometry=await percentCell.evaluate(el=>{const old=el.textContent,account=document.querySelector('[data-fixture-account]'),positions=[];for(const value of ['—','-12.34%','+0.01%']){el.textContent=value;positions.push([el.getBoundingClientRect().width,account.getBoundingClientRect().x]);}el.textContent=old;return positions;});
    assert.ok(headerGeometry.every(([width,x])=>Math.abs(width-stableBefore.width)<1&&Math.abs(x-account.x)<1));
    await page.setViewportSize({width:840,height:650});
    const narrowSlot=await page.locator('[data-rr-market-strip-slot]').boundingBox(),narrowAccount=await page.locator('[data-fixture-account]').boundingBox();
    assert.ok(narrowSlot.x+narrowSlot.width<=narrowAccount.x+1,'Scrollable market slot must not overlap account at narrow width');
    await page.setViewportSize({width:1440,height:900});
    assert.equal(await page.getByRole('checkbox',{name:/Representative continuous history/}).count(),0);
    const providerSwitch=page.getByRole('switch',{name:'Connect Fixture provider'});
    assert.equal(await providerSwitch.getAttribute('aria-checked'),'false');
    await providerSwitch.click();
    await page.waitForFunction(()=>document.querySelector('[role="switch"]').getAttribute('aria-checked')==='true');
    await providerSwitch.click();
    await page.waitForFunction(()=>document.querySelector('[role="switch"]').getAttribute('aria-checked')==='false');
    await page.waitForFunction(()=>!!window.releaseLiveArchive);
    await page.evaluate(()=>window.releaseLiveArchive());
    await liveStatus.getByRole('button',{name:/1 missing weekday labels/}).waitFor({timeout:10000});
    {const historyBox=await liveStatus.boundingBox(),sessionBox=await sessions.boundingBox();assert.ok(historyBox.x+historyBox.width<=sessionBox.x+1,'History warning stays before session countdowns');}
    await liveStatus.getByRole('button').focus();
    await liveStatus.getByRole('tooltip').filter({hasText:/Chart 1 · MGC 1d/}).waitFor();
    assert.equal(await page.getByText('Representative daily history',{exact:true}).count(),0);
    await page.waitForFunction(()=>[...document.querySelectorAll('[data-live-workspace] canvas')].some(canvas=>canvas.width>300&&canvas.height>100));
    await page.waitForFunction(()=>window.liveFixtureChart?.()?.chartCount>=81);
    assert.equal(await page.evaluate(()=>window.liveFixtureChart().chartData.at(-1).close),3810);
    const timeframeMenu=page.locator('[data-live-workspace] [data-role="timeframes"]');
    const selectTimeframe=async tf=>{
      await timeframeMenu.click();
      await page.locator(`[data-tf-pick="${tf}"]`).click();
    };
    await selectTimeframe('1h');
    await liveStatus.waitFor({state:'detached'});
    assert.equal(await page.getByText('Representative continuous history',{exact:true}).count(),0);
    await page.waitForFunction(()=>!window.liveFixtureChart?.());
    await selectTimeframe('1d');
    await page.waitForFunction(()=>window.liveFixtureChart?.()?.chartCount>=81);
    await liveStatus.getByRole('button',{name:/1 missing weekday labels/}).waitFor();
    await page.getByRole('button',{name:'Open Virtual daily fixture'}).click();
    const virtualStrip=page.locator('[data-replay-workspace] [data-rr-market-daily-strip]');
    await virtualStrip.getByRole('button',{name:'MGC +2.00%',exact:true}).waitFor();
    await page.getByRole('button',{name:'Next Virtual bar'}).click();
    await virtualStrip.getByRole('button',{name:'MGC -1.00%',exact:true}).waitFor();
    await page.getByRole('button',{name:'Previous Virtual bar'}).click();
    await virtualStrip.getByRole('button',{name:'MGC +2.00%',exact:true}).waitFor();
    await page.getByRole('button',{name:'Close Virtual daily fixture'}).click();
    // Exercise the real persistent V3 engine, not a fake counter. Visiting
    // Live/Dashboard must not destroy the chart or advance the paused clock.
    await page.getByRole('button',{name:'Open Virtual navigation fixture'}).click();
    const navigation=page.locator('[data-navigation-fixture]'),virtual= navigation.locator('[data-replay-workspace]'),navHost=navigation.locator('[data-virtual-host]');
    await virtual.getByRole('button',{name:'Play replay',exact:true}).waitFor();
    await page.waitForFunction(()=>{const b=document.querySelector('[data-navigation-fixture] [aria-label="Play replay"]');return b&&!b.disabled;});
    await virtual.getByRole('button',{name:'BUY 1 @ MARKET',exact:true}).click();
    await virtual.getByRole('button',{name:'Close MNQ position',exact:true}).waitFor();
    await virtual.getByLabel('Order type',{exact:true}).selectOption('limit');
    await virtual.getByLabel('Order price',{exact:true}).fill('19990');
    // Two Buy presses within half a second count as one, as in Live.
    await page.waitForTimeout(600);
    await virtual.getByRole('button',{name:/^BUY 1 @ LIMIT/}).click();
    const cancel=virtual.getByRole('button',{name:/^Cancel .*#/});
    await cancel.waitFor();
    const cancelLabel=await cancel.getAttribute('aria-label');
    // The chosen order type stays after an order, as in Live.
    const savedOrderType=await virtual.getByLabel('Order type',{exact:true}).inputValue();
    assert.equal(savedOrderType,'limit');
    await virtual.locator('.tcw-grid-cell').first().evaluate(el=>window.virtualNavigationCell=el);
    const indexReads=navIndexReads;
    const time=()=>virtual.locator('span[aria-live="off"]').first().textContent();
    const initial=await time();
    await virtual.getByRole('button',{name:'Play replay',exact:true}).click();
    await page.waitForFunction(before=>document.querySelector('[data-navigation-fixture] [data-replay-workspace] span[aria-live="off"]')?.textContent!==before,initial);
    await navigation.getByRole('button',{name:'Visit live',exact:true}).click();
    await navHost.waitFor({state:'hidden'});
    await navigation.getByText('Live page fixture',{exact:true}).waitFor();
    // Any execution frame already in flight may finish atomically.
    await page.waitForTimeout(250);
    const frozen=await time();
    await page.waitForTimeout(1500);
    assert.equal(await time(),frozen);
    await navigation.getByRole('button',{name:'Visit dashboard',exact:true}).click();
    await navigation.getByText('Dashboard page fixture',{exact:true}).waitFor();
    await navigation.getByRole('button',{name:'Visit virtual',exact:true}).click();
    await navHost.waitFor({state:'visible'});
    await virtual.getByRole('button',{name:'Play replay',exact:true}).waitFor();
    assert.equal(await time(),frozen);
    assert.equal(await virtual.locator('.tcw-grid-cell').first().evaluate(el=>el===window.virtualNavigationCell),true);
    assert.equal(navIndexReads,indexReads);
    await virtual.getByRole('button',{name:'Close MNQ position',exact:true}).waitFor();
    await virtual.getByRole('button',{name:cancelLabel,exact:true}).waitFor();
    assert.equal(await virtual.getByLabel('Order type',{exact:true}).inputValue(),savedOrderType);
    await virtual.getByRole('button',{name:'Play replay',exact:true}).click();
    await page.waitForFunction(before=>document.querySelector('[data-navigation-fixture] [data-replay-workspace] span[aria-live="off"]')?.textContent!==before,frozen);
    await virtual.getByRole('button',{name:/Save & exit/}).click();
    await navigation.getByText('Session exited',{exact:true}).waitFor();
    assert.ok(navCheckpoint?.books[0].position&&navCheckpoint.books[0].pendingOrders.length===1);
    await navigation.getByRole('button',{name:'Close navigation fixture'}).click();

    await page.getByRole('button',{name:'Open drawing fixture'}).click();
    await page.waitForFunction(()=>!!window.drawingFixture);
    // Real TradeCanvas widgets, actual render callback, no provider data.
    await page.evaluate(()=>window.drawingFixture.crosshairProbe());
    await page.evaluate(()=>window.crosshairProbe.move(.4));
    await page.waitForFunction(()=>window.crosshairProbe.calls().some(c=>Number.isFinite(c.price)));
    const initialCrosshair=await page.evaluate(()=>window.crosshairProbe.calls().at(-1));
    await page.evaluate(()=>window.crosshairProbe.move(.65));
    await page.waitForFunction(first=>{const last=window.crosshairProbe.calls().at(-1);return last?.time===first.time&&Number.isFinite(last.price)&&last.price!==first.price;},initialCrosshair);
    await page.evaluate(()=>window.crosshairProbe.different());
    await page.evaluate(()=>window.crosshairProbe.move(.25));
    await page.waitForFunction(()=>window.crosshairProbe.calls().some(c=>Number.isFinite(c.time)&&c.price===null));
    await page.evaluate(()=>{window.crosshairProbe.mode('off');window.crosshairProbe.move(.8);});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.deepEqual(await page.evaluate(()=>window.crosshairProbe.calls()),[]);
    await page.evaluate(()=>window.crosshairProbe.finish());
    await page.evaluate(()=>window.drawingFixture.pick('horizontalLine'));
    const draw=page.locator('[data-drawing-fixture]');
    const cells=draw.locator('.tcw-grid-cell');
    await page.waitForFunction(()=>window.drawingFixture.controls().every(c=>c.tool==='horizontalLine'));
    await cells.nth(1).dispatchEvent('pointerdown');
    assert.equal(await page.evaluate(()=>window.drawingFixture.active()),1);
    assert.ok(await page.evaluate(()=>window.drawingFixture.controls().every(c=>c.tool==='horizontalLine')));
    const magnet=draw.locator('.tcw-grid-shared-drawing-tools [data-role="magnet"]');
    // The strength submenu occupies the lower corner of the magnet button.
    await magnet.click({ position: { x: 5, y: 5 } });
    await page.waitForFunction(()=>window.drawingFixture.controls().every(c=>c.magnet==='weak'));
    await page.evaluate(()=>window.drawingFixture.pick(null));
    const openChartSettings = async () => {
      const pane = await cells.nth(1).boundingBox();
      assert.ok(pane);
      await page.mouse.click(pane.x + pane.width / 2, pane.y + pane.height / 2, { button: 'right' });
      await draw.getByRole('menuitem', { name: 'Settings…', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Chart Settings' });
      await dialog.getByRole('tab', { name: 'Scales' }).click();
      return dialog;
    };
    const original = await page.evaluate(()=>window.drawingFixture.renderedScales()[1]);
    let chartSettings = await openChartSettings();
    await chartSettings.getByLabel('No overlapping labels').click();
    await chartSettings.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.ok(await page.evaluate(expected=>window.drawingFixture.renderedScales().every(s=>s.align===expected.align),original));
    chartSettings = await openChartSettings();
    await chartSettings.getByLabel('No overlapping labels').click();
    await chartSettings.getByLabel('Bar countdown').click();
    await chartSettings.getByRole('button', { name: 'OK', exact: true }).click();
    await page.waitForFunction(expected=>window.drawingFixture.renderedScales().every(s=>s.align===!expected.align&&s.countdown===!expected.countdown),original);
    const legendToggle=cells.nth(0).locator('.tcw-ind-legend-toggle');
    await legendToggle.click();
    await page.waitForFunction(()=>JSON.stringify(window.drawingFixture.legend())===JSON.stringify([true,false]));
    await page.getByRole('button',{name:'Close drawing fixture'}).click();
    await page.getByRole('button',{name:'Open drawing fixture'}).click();
    await page.waitForFunction(()=>window.drawingFixture?.controls().every(c=>c.tool===null&&c.magnet==='weak'&&c.recentTools.includes('horizontalLine')));
    await page.waitForFunction(()=>JSON.stringify(window.drawingFixture?.legend())===JSON.stringify([true,false]));
    await page.waitForFunction(()=>document.querySelector('[data-drawing-fixture] .tcw-grid-cell .tcw-ind-legend-toggle')?.getAttribute('aria-expanded')==='false');
    await page.evaluate(()=>{window.drawingFixture.pick('horizontalLine');window.drawingFixture.grow();});
    await page.waitForFunction(()=>window.drawingFixture.controls().length===3&&window.drawingFixture.controls().every(c=>c.tool==='horizontalLine'&&c.magnet==='weak'));
    assert.ok(await page.evaluate(expected=>window.drawingFixture.renderedScales().every(s=>s.align===!expected.align&&s.countdown===!expected.countdown),original));
    await page.evaluate(()=>window.drawingFixture.pick(null));
    chartSettings = await openChartSettings();
    await chartSettings.getByRole('button', { name: 'Template', exact: true }).click();
    await chartSettings.getByRole('menuitem', { name: 'Reset to defaults', exact: true }).click();
    await chartSettings.getByRole('button', { name: 'OK', exact: true }).click();
    await page.waitForFunction(expected=>window.drawingFixture.renderedScales().every(s=>s.align===expected.align&&s.countdown===expected.countdown),original);
    await page.setViewportSize({width:1800,height:900});
    await page.evaluate(()=>window.drawingFixture.selectLines());
    const selectionToolbar=draw.locator('.tcw-sel-toolbar:not([hidden])');
    await selectionToolbar.waitFor();
    assert.equal(await selectionToolbar.count(),1);
    const grip=selectionToolbar.locator('.tcw-sel-grip');
    const gap=draw.locator('.tcw-grid-active-toolbar .tcw-toolbar-spacer');
    // Wait for the resize and selection-toolbar entrance animation to settle
    // before starting the real pointer gesture. Measure the exact spacer
    // parent used by TradeCanvas dockBox(), not another toolbar row.
    await grip.hover();
    await page.waitForFunction(()=>{
      const root=document.querySelector('[data-drawing-fixture]');
      const grip=root?.querySelector('.tcw-sel-toolbar:not([hidden]) .tcw-sel-grip');
      const spacer=root?.querySelector('.tcw-grid-active-toolbar .tcw-toolbar-spacer');
      const toolbar=grip?.parentElement;
      if(!grip||!spacer||!toolbar)return false;
      const g=grip.getBoundingClientRect(),r=spacer.parentElement.getBoundingClientRect();
      return document.elementFromPoint(g.x+g.width/2,g.y+g.height/2)===grip &&
        spacer.getBoundingClientRect().width>=toolbar.offsetWidth+16 &&
        r.height>=toolbar.offsetHeight &&
        toolbar.getAnimations().every(animation=>animation.playState!=='running');
    });
    const g=await grip.boundingBox();
    const space=await gap.boundingBox();
    const row=await gap.locator('..').boundingBox();
    const toolbar=await selectionToolbar.boundingBox();
    assert.ok(g&&space&&row&&toolbar&&space.width>toolbar.width,'fixture needs room to dock');
    await page.mouse.move(g.x+g.width/2,g.y+g.height/2);
    await page.mouse.down();
    await page.mouse.move(space.x+space.width/2,row.y+row.height/2,{steps:8});
    await page.mouse.up();
    await draw.locator('.tcw-sel-toolbar--docked:not([hidden])').waitFor().catch(async error=>{
      const state=await page.evaluate(()=>{
        const root=document.querySelector('[data-drawing-fixture]');
        const toolbar=root?.querySelector('.tcw-sel-toolbar:not([hidden])');
        const spacer=root?.querySelector('.tcw-grid-active-toolbar .tcw-toolbar-spacer');
        const bounds=el=>el?.getBoundingClientRect().toJSON();
        return {placement:localStorage.getItem('rr:shared-drawing-controls:v1:selection-toolbar'),toolbar:bounds(toolbar),spacer:bounds(spacer),row:bounds(spacer?.parentElement),className:toolbar?.className};
      });
      throw Error(error.message+'; dock geometry: '+JSON.stringify({before:{g,space,row,toolbar},after:state}));
    });
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('rr:shared-drawing-controls:v1:selection-toolbar')).mode),'dock');
    const slideTo=async x=>{
      const handle=await grip.boundingBox();
      assert.ok(handle);
      await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);
      await page.mouse.down();
      await page.mouse.move(x,row.y+row.height/2,{steps:6});
      await page.mouse.up();
      const position=await selectionToolbar.boundingBox();
      assert.ok(position&&position.x>=space.x&&position.x+position.width<=space.x+space.width+1,'docked toolbar stays inside gap');
      assert.equal(await draw.locator('.tcw-sel-toolbar--docked:not([hidden])').count(),1);
      return position.x;
    };
    const left=await slideTo(space.x-10);
    const right=await slideTo(space.x+space.width+10);
    assert.ok(right>left+1,'toolbar moves horizontally within gap');
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('rr:shared-drawing-controls:v1:selection-toolbar')).fraction),1);
    await cells.nth(1).dispatchEvent('pointerdown');
    assert.equal(await selectionToolbar.count(),1);
    await draw.locator('.tcw-sel-toolbar--docked:not([hidden])').waitFor();
    await selectionToolbar.locator('[data-action="lock"]').click();
    assert.deepEqual(await page.evaluate(()=>window.drawingFixture.locked()),[false,true,false]);
    await grip.dblclick();
    assert.equal(await draw.locator('.tcw-sel-toolbar--docked:not([hidden])').count(),0);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('rr:shared-drawing-controls:v1:selection-toolbar'))),null);
    await page.getByRole('button',{name:'Close drawing fixture'}).click();
    failAccessories=true;
    await page.setViewportSize({width:1280,height:900});
    await page.getByRole('button',{name:'Open scanner chart fixture'}).click();
    await page.locator('[data-scanner-ready="true"]').waitFor().catch(async e=>{throw Error(e.message+'; restore error: '+await page.evaluate(()=>window.scannerRestoreError)+'; page errors: '+errors.join('; '));});
    await page.waitForFunction(()=>window.scannerChart?.()?.getData().length>0);
    const drawingWarning=page.getByText(/Shared drawings unavailable/).first(),alertWarning=page.getByText(/Price alert status unavailable/).first();
    await Promise.all([drawingWarning.waitFor(),alertWarning.waitFor()]);
    const recoveredAt=Date.now();
    failAccessories=false;
    await Promise.all([drawingWarning.waitFor({state:'detached'}),alertWarning.waitFor({state:'detached'})]);
    console.log('RECOVERY_RESULT accessory warnings cleared ms',Date.now()-recoveredAt);
    assert.equal(await page.getByText('Load failed',{exact:true}).count(),0);
    await page.evaluate(()=>{
      const chart=window.scannerChart(),id=chart.addDrawing({type:'horizontalLine',anchors:[{time:chart.getData().at(-1).time,price:3820}]});
      if(!chart.selectDrawing(id))throw Error('Cannot select scanner fixture line');
    });
    const bell=page.getByRole('button',{name:'Set price alert on drawing'});
    await bell.waitFor();
    await page.waitForFunction(()=>{const b=document.querySelector('[aria-label="Set price alert on drawing"]');return b&&!b.disabled;});
    await bell.click();
    const createAlert=page.getByRole('dialog',{name:'Price alert from drawing'});
    await createAlert.getByLabel('Alert name').fill('Chart fixture');
    await createAlert.getByRole('button',{name:'Create alert',exact:true}).click();
    await createAlert.waitFor({state:'detached'});
    await page.waitForFunction(()=>window.scannerChart().getDrawings().some(d=>d.id.startsWith('rr-level-')));
    assert.equal(scanner.alerts.length,1);assert.equal(scanner.alerts[0].level,3820);
    const link=scanner.alerts[0].drawing_id;
    await page.evaluate(id=>{const chart=window.scannerChart(),d=chart.getDrawings().find(x=>x.id===id);chart.updateDrawing(id,{anchors:[{...d.anchors[0],price:3821}]});},link);
    await page.waitForFunction(()=>window.scannerChart().getDrawings().some(d=>d.anchors[0].price===3821));
    for(let i=0;i<100&&scanner.alerts[0].level!==3821;i++)await page.waitForTimeout(50);
    assert.equal(scanner.alerts[0].level,3821);
    await page.getByRole('button',{name:'Close scanner chart fixture'}).click();
    await page.evaluate(()=>{delete window.scannerChart;});
    // Production default: no selection panel, no chart resize when a line
    // is selected; existing linked alerts still synchronize.
    await page.setViewportSize({width:1290,height:900});
    // Known desktop favourites; the notification picker must not use the
    // separate mobile favourites or the full chart interval catalogue.
    await page.evaluate(()=>localStorage.setItem('tcw:tf-favorites',JSON.stringify(['1m','15m','1h'])));
    await page.getByRole('button',{name:'Open scanner chart fixture'}).click();
    await page.waitForFunction(id=>window.scannerChart?.()?.getDrawings().some(d=>d.id===id&&d.anchors[0].price===3821),link);
    assert.equal(await page.evaluate(()=>window.scannerChart().getFeatures().pinnedTooltip),true);
    const hiddenFixture=page.locator('[data-scanner-chart-fixture] .tcw-grid');
    const beforeSelection=await hiddenFixture.boundingBox();
    await page.evaluate(id=>window.scannerChart().selectDrawing(id),link);
    assert.equal(await page.getByRole('button',{name:'Manage drawing alert'}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Set price alert on drawing'}).count(),0);
    assert.deepEqual(await hiddenFixture.boundingBox(),beforeSelection);
    // A real mouse gesture, not updateDrawing(), reproduces the missing
    // library event. Drag an ordinary horizontal ray and let the shared
    // server read run again; the new coordinates must survive.
    await page.locator('[data-scanner-ready="true"]').waitFor();
    await page.evaluate(async()=>{await window.scannerWidget().setTimeframe('1m');});
    await page.waitForFunction(()=>window.scannerChart?.()?.getData().length>=25);
    await hiddenFixture.scrollIntoViewIfNeeded();
    const ordinaryRay=await page.evaluate(()=>{
      const chart=window.scannerChart(),bars=chart.getData(),bar=bars[Math.floor(bars.length/2)];
      // This test verifies persistence of a free drag, not magnet snapping.
      // Earlier drawing-control tests deliberately persist a magnet setting.
      chart.setDrawingMagnetMode('off');
      chart.setAutoScale(true);chart.setVisibleRange(bars[0].time,bars.at(-1).time);
      return chart.addDrawing({type:'horizontalRay',anchors:[{time:bar.time,price:bar.close}],style:{color:'#f3db3c'}});
    });
    for(let i=0;i<100&&!sharedDrawings.drawings.some(d=>d.id===ordinaryRay);i++)await page.waitForTimeout(50);
    const originalRay=sharedDrawings.drawings.find(d=>d.id===ordinaryRay);
    assert.ok(originalRay,'ordinary ray persisted before gesture');
    await page.waitForFunction(id=>{const r=window.scannerChart().getDrawingRect(id);return r&&r.width>40;},ordinaryRay).catch(async e=>{throw Error(e.message+'; ray viewport '+JSON.stringify(await page.evaluate(id=>{const c=window.scannerChart();return {drawing:c.getDrawings().find(d=>d.id===id),plot:c.getPlotRect(),rect:c.getDrawingRect(id),visible:c.viewport.getState().visibleRange,priceRange:c.viewport.getState().priceRange,first:c.getData()[0],last:c.getData().at(-1)};},ordinaryRay)));});
    // getDrawingRect includes price tags and handles, so its midpoint need
    // not actually hit the ray. Use the same anchor transform as the drawing
    // hit test, and prove the pointer hits the chart before moving it.
    const point=await page.evaluate(id=>{
      const chart=window.scannerChart(),drawing=chart.getDrawings().find(d=>d.id===id);
      const vs={...chart.viewport.getState(),data:chart.getDisplayData()},plot=vs.chartRect,host=chart.container.getBoundingClientRect();
      const anchor=chart.drawingManager.anchorPoint(drawing.type,drawing.anchors[0],vs);
      const x=(Math.max(plot.x,anchor.x)+plot.x+plot.width)/2,y=anchor.y;
      if(!Number.isFinite(x)||!Number.isFinite(y)||x<anchor.x+10||y<plot.y||y>plot.y+plot.height)throw Error('ray anchor outside usable plot');
      window.rayDragEvents=[];
      chart.on('drawingUpdate',event=>window.rayDragEvents.push(event.payload?.id));
      // Record native gesture state and any drawing replacement. Do not
      // dispatch synthetic events or change chart state during the gesture.
      window.rayDragState=()=>{
        const c=window.scannerChart(),m=c.drawingManager;
        return {dragging:m.isDragging(),selected:m.getSelectedDrawingIds(),tool:m.getActiveTool(),drawing:c.getDrawings().find(d=>d.id===id),events:[...window.rayDragEvents]};
      };
      // InteractionManager explicitly accepts the chart container itself
      // OR one of its canvases (the render layers may ignore pointer events).
      const hit=document.elementFromPoint(host.left+x,host.top+y);
      const surface=hit===chart.container||hit instanceof HTMLCanvasElement&&chart.container.contains(hit);
      return {x:host.left+x,y:host.top+y,dy:y<plot.y+plot.height/2?100:-100,anchor,plot,magnet:chart.getDrawingMagnetMode(),surface,hit:hit?.tagName,hitClass:hit?.className,containerClass:chart.container.className};
    },ordinaryRay);
    assert.ok(point.surface,'mouse must hit chart interaction surface: '+JSON.stringify(point));
    assert.equal(point.magnet,'off','free-drag fixture must not snap to OHLC');
    await page.mouse.move(point.x,point.y);
    const beforeDrag=await page.evaluate(()=>window.rayDragState());
    await page.mouse.down();
    const pressedDrag=await page.evaluate(()=>window.rayDragState());
    await page.mouse.move(point.x,point.y+point.dy,{steps:10});
    const duringDrag=await page.evaluate(()=>window.rayDragState());
    await page.mouse.up();
    const releasedDrag=await page.evaluate(()=>window.rayDragState());
    const gesture={point,beforeDrag,pressedDrag,duringDrag,releasedDrag};
    assert.ok(pressedDrag.dragging,'native mouse press must start drag: '+JSON.stringify(gesture));
    assert.notEqual(duringDrag.drawing?.anchors[0].price,originalRay.anchors[0].price,'native ray must move before release: '+JSON.stringify(gesture));
    for(let i=0;i<100&&sharedDrawings.drawings.find(d=>d.id===ordinaryRay)?.anchors[0].price===originalRay.anchors[0].price;i++)await page.waitForTimeout(50);
    const movedRay=sharedDrawings.drawings.find(d=>d.id===ordinaryRay);
    const dragEvidence=await page.evaluate(id=>({drawing:window.scannerChart().getDrawings().find(d=>d.id===id),events:window.rayDragEvents}),ordinaryRay);
    assert.ok(dragEvidence.events.includes(ordinaryRay),'native drag must emit drawingUpdate: '+JSON.stringify({gesture,dragEvidence,originalRay}));
    assert.ok(movedRay&&movedRay.anchors[0].price!==originalRay.anchors[0].price,'mouse drag must write the new ray price: '+JSON.stringify({gesture,dragEvidence,originalRay,movedRay}));
    await page.waitForTimeout(3400);
    assert.equal(await page.evaluate(id=>window.scannerChart().getDrawings().find(d=>d.id===id).anchors[0].price,ordinaryRay),movedRay.anchors[0].price,'a later shared refresh must not snap the ray back');
    {
      // Production desktop bell and independent drawing lifetime.
      const toolbarBell=hiddenFixture.locator('[data-role="alerts"]');
      const openNotifications=async()=>{
        if(await toolbarBell.isVisible())await toolbarBell.click();
        else{
          await hiddenFixture.locator('.tcw-grid-active-toolbar .tcw-toolbar-more').click();
          await page.getByRole('menuitemcheckbox',{name:'Price alerts',exact:true}).click();
        }
        await page.getByRole('dialog',{name:'Alerts',exact:true}).waitFor();
      };
      const notificationDialog=page.getByRole('dialog',{name:'Alerts',exact:true});
      const closeNotifications=()=>notificationDialog.getByRole('button',{name:'Close',exact:true}).click();
      const highlightedRow=()=>notificationDialog.locator('[data-highlighted="true"]');
      await page.evaluate(id=>window.scannerChart().selectDrawing(id),ordinaryRay);
      const beforeBell=await hiddenFixture.boundingBox();
      await openNotifications();
      await highlightedRow().waitFor();
      assert.equal(scanner.alerts.filter(a=>a.attached_drawing_id===ordinaryRay).length,1);
      assert.equal(scanner.alerts.find(a=>a.attached_drawing_id===ordinaryRay).timeframe,'1m');
      assert.equal(await highlightedRow().getByText('1m',{exact:true}).count(),1);
      assert.deepEqual(await hiddenFixture.boundingBox(),beforeBell);
      assert.deepEqual(sharedDrawings.drawings.find(d=>d.id===ordinaryRay),movedRay);
      await closeNotifications();
      await page.evaluate(id=>window.scannerChart().selectDrawing(id),ordinaryRay);
      await openNotifications();
      await highlightedRow().waitFor();
      assert.equal(scannerRequests.filter(r=>r.action==='create-touch').length,1);
      assert.equal(await highlightedRow().getByRole('button',{name:/^Edit price /}).count(),0);
      await highlightedRow().getByRole('button',{name:/^Disarm /}).click();
      await highlightedRow().getByText('Disarmed',{exact:true}).waitFor();
      const timeframePicker=page.getByRole('dialog',{name:'Timeframe',exact:true});
      await highlightedRow().getByRole('button',{name:/^Timeframe /}).click();
      await timeframePicker.waitFor();
      assert.deepEqual(await timeframePicker.locator('.rr-mobile-tf-grid button').allTextContents(),['1m','15m','1h']);
      assert.equal(await timeframePicker.getByRole('button',{name:'1m',exact:true}).getAttribute('aria-pressed'),'true');
      await timeframePicker.getByRole('button',{name:'15m',exact:true}).click();
      await timeframePicker.waitFor({state:'detached'});
      await highlightedRow().getByText('15m',{exact:true}).waitFor();
      assert.equal(scanner.alerts.find(a=>a.attached_drawing_id===ordinaryRay).status,'paused');
      assert.equal(await page.evaluate(()=>window.scannerWidget().getTimeframe()),'1m');
      // Times must use RR preferences rather than the browser locale or local
      // clock (the chosen instant crosses midnight).
      const previousDatePreferences=await page.evaluate(()=>{
        const keys=['rrmetrics_date_format','rrmetrics_time_format','rrmetrics_time_zone'];
        const previous=keys.map(key=>[key,localStorage.getItem(key)]);
        for(const [key,value] of keys.map((key,i)=>[key,['dmy-dot','24h','Europe/Oslo'][i]]))localStorage.setItem(key,value);
        return previous;
      });
      // Opening settings must preserve the list and selection.
      // when the alert last triggered is shown in the same way.
      scanner.alerts.find(a=>a.attached_drawing_id===ordinaryRay).lastTrigger={at:Date.UTC(2026,10,9,23,45),price:3800};
      await highlightedRow().getByText(/Last 10\.11\.2026 00:45/).waitFor();
      const settingsDialog=page.getByRole('dialog',{name:'Alert settings',exact:true});
      await notificationDialog.getByRole('button',{name:'Alert settings',exact:true}).click();
      await settingsDialog.locator('[data-alert-settings]').waitFor();
      await settingsDialog.getByRole('button',{name:'Back',exact:true}).click();
      await highlightedRow().getByText('15m',{exact:true}).waitFor();
      await page.evaluate(previous=>{for(const [key,value] of previous){if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value);}},previousDatePreferences);
      await highlightedRow().waitFor();
      assert.equal(scannerRequests.filter(r=>r.action==='create-touch').length,1);
      await highlightedRow().getByRole('button',{name:/^Arm /}).click();
      await highlightedRow().getByText('Armed',{exact:true}).waitFor();
      await highlightedRow().getByRole('button',{name:/^Delete /}).click();
      await highlightedRow().waitFor({state:'detached'});
      assert.equal(scanner.alerts.some(a=>a.attached_drawing_id===ordinaryRay),false);
      assert.deepEqual(sharedDrawings.drawings.find(d=>d.id===ordinaryRay),movedRay);
      assert.equal(await page.evaluate(id=>window.scannerChart().getDrawings().find(d=>d.id===id).anchors[0].price,ordinaryRay),movedRay.anchors[0].price);
      await notificationDialog.getByRole('button',{name:'+ Add alert',exact:true}).click();
      await notificationDialog.getByRole('button',{name:'Price',exact:true}).click();
      await notificationDialog.getByLabel('Price level',{exact:true}).fill('3700');
      await notificationDialog.getByRole('button',{name:'Add alert',exact:true}).click();
      const manualRow=notificationDialog.locator('[data-notification-id]').filter({hasText:/MGC @\s*3,?700\.0/});
      await manualRow.waitFor();
      assert.equal(scanner.alerts.find(a=>a.level===3700)?.condition,'touch');
      assert.equal(scanner.alerts.find(a=>a.level===3700)?.timeframe,'1m');
      const manualId=scanner.alerts.find(a=>a.level===3700).id;
      const manual=notificationDialog.locator('[data-notification-id="'+manualId+'"]');
      await manual.getByRole('button',{name:/^Disarm /}).click();
      await manual.getByText('Disarmed',{exact:true}).waitFor();
      await manual.getByRole('button',{name:/^Edit price /}).click();
      await manual.getByLabel('Price level',{exact:true}).fill('3701.2');
      await manual.getByRole('button',{name:'Save price',exact:true}).click();
      await manual.getByRole('button',{name:/^Edit price .*3,?701\.2/}).waitFor();
      assert.equal(scanner.alerts.find(a=>a.id===manualId).status,'paused');
      assert.equal(scanner.alerts.find(a=>a.id===manualId).contract_id,'CON.F.US.MGC.G27');
      await manual.getByRole('button',{name:/^Edit price /}).click();
      await manual.getByLabel('Price level',{exact:true}).fill('3702');
      await manual.getByRole('button',{name:/^Delete /}).click();
      await manual.waitFor({state:'detached'});
      assert.equal(await notificationDialog.getByLabel('Price level',{exact:true}).count(),0);
      await closeNotifications();
      const deletedLine=await page.evaluate(()=>{
        const c=window.scannerChart(),id=c.addDrawing({type:'horizontalLine',anchors:[{time:c.getData().at(-1).time,price:3799}]});
        c.selectDrawing(id);return id;
      });
      for(let i=0;i<100&&!sharedDrawings.drawings.some(d=>d.id===deletedLine);i++)await page.waitForTimeout(50);
      await page.evaluate(id=>window.scannerChart().selectDrawing(id),deletedLine);
      await openNotifications();
      await highlightedRow().waitFor();
      assert.ok(scanner.alerts.some(a=>a.attached_drawing_id===deletedLine));
      await closeNotifications();
      await page.evaluate(id=>window.scannerChart().removeDrawing(id),deletedLine);
      for(let i=0;i<100&&scanner.alerts.some(a=>a.attached_drawing_id===deletedLine);i++)await page.waitForTimeout(50);
      assert.equal(scanner.alerts.some(a=>a.attached_drawing_id===deletedLine),false);
      assert.equal(sharedDrawings.drawings.some(d=>d.id===deletedLine),false);
    }
    await page.getByRole('button',{name:'Close scanner chart fixture'}).click();
    await page.evaluate(()=>{delete window.scannerChart;});
    await page.setViewportSize({width:393,height:852});
    await page.getByRole('button',{name:'Open scanner chart fixture'}).click();
    await page.waitForFunction(id=>window.scannerChart?.()?.getDrawings().some(d=>d.id===id&&d.anchors[0].price===3821),link);
    await page.waitForFunction(({id,price})=>window.scannerChart().getDrawings().some(d=>d.id===id&&d.anchors[0].price===price),{id:ordinaryRay,price:movedRay.anchors[0].price});
    await page.evaluate(id=>window.scannerChart().selectDrawing(id),link);
    assert.equal(await page.getByRole('button',{name:'Manage drawing alert'}).count(),0);
    const symbol=page.locator('[data-scanner-chart-fixture] .rr-mobile-chart-symbol');
    await symbol.locator('[data-mobile-daily-change]').waitFor();
    const geometry=await symbol.evaluate(el=>{const n=el.querySelector('.rr-mobile-symbol-name'),p=el.querySelector('[data-mobile-daily-change]'),r=el.getBoundingClientRect();return {symbol:n.textContent,percent:p.textContent,fits:p.getBoundingClientRect().right<=r.right+1};});
    assert.equal(geometry.symbol,'MGC');assert.equal(geometry.fits,true);assert.ok(geometry.percent==='—'||geometry.percent==='+0.26%');
    await page.evaluate(id=>window.scannerChart().removeDrawing(id),link);
    for(let i=0;i<100&&scanner.alerts.some(a=>a.drawing_id===link);i++)await page.waitForTimeout(50);
    assert.equal(scanner.alerts.some(a=>a.drawing_id===link),false);
    assert.equal(scannerRequests.filter(r=>r.action==='create').length,1);
    await page.getByRole('button',{name:'Close scanner chart fixture'}).click();
    await page.evaluate(()=>{delete window.releaseLiveArchive;});
    await page.getByRole('button',{name:'Open Live fixture'}).click();
    await page.waitForFunction(()=>!!window.releaseLiveArchive);
    await page.evaluate(()=>window.releaseLiveArchive());
    const mobileNotice=page.locator('[data-live-workspace] [data-rr-history-status] button');
    await mobileNotice.waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelector('[data-rr-history-status] button')?.getAttribute('aria-label')?.includes('1 missing weekday labels'));
    assert.equal(await page.locator('[data-live-workspace] .rr-mobile-chart-status').count(),0);
    {const historyBox=await mobileNotice.boundingBox(),sessionBox=await sessions.boundingBox();assert.ok(historyBox.x+historyBox.width<=sessionBox.x+1,'Mobile history warning stays before countdowns');}
    await mobileNotice.click();
    const historyDialog=page.getByRole('dialog',{name:/^History (notice|loading|unavailable)$/});
    await historyDialog.getByText(/1 missing weekday labels/).waitFor();
    await historyDialog.getByRole('button',{name:'Close'}).click();
    assert.equal(await historyDialog.count(),0);
    await mobileNotice.waitFor({state:'visible'});
    // Opening the persistence fixture unmounts the Live fixture.
    await page.getByRole('button',{name:'Open mobile persistence fixture'}).click();
    const mobileWorkspace=page.locator('[data-mobile-persistence-fixture]');
    await mobileWorkspace.locator('[aria-busy="false"] [data-rr-compact-chart]').waitFor();
    await page.waitForFunction(()=>window.mobilePersistenceWidget?.()?.getChart().getData().length>20);
    {
      const mobileControls=mobileWorkspace.getByRole('toolbar',{name:'Mobile chart controls'});
      const bell=mobileControls.getByRole('button',{name:'Alerts'});
      await bell.waitFor({state:'visible'});
      assert.equal(await mobileControls.getByRole('button',{name:'Chart options'}).count(),0);
      const bellBox=await bell.boundingBox(),controlsBox=await mobileControls.boundingBox();
      assert.ok(bellBox.x+bellBox.width<=controlsBox.x+controlsBox.width+1,'Bell fits in the mobile toolbar');
      await bell.click();
      const mobileNotifications=page.getByRole('dialog',{name:'Alerts',exact:true});
      await mobileNotifications.waitFor({state:'visible'});
      await mobileNotifications.getByRole('button',{name:'Close',exact:true}).click();
      await mobileControls.getByRole('button',{name:'Select market'}).click();
      const marketPicker=page.locator('.tcw-ss[role="dialog"]');
      await marketPicker.waitFor({state:'visible'});
      await marketPicker.getByRole('button',{name:'Close',exact:true}).click();
      assert.equal(await mobileWorkspace.locator('[data-rr-compact-chart]').count(),1);
      await mobileWorkspace.getByRole('button',{name:'Chart options'}).click();
      const chartMenu=page.getByRole('dialog',{name:'Chart options',exact:true});
      await chartMenu.getByRole('button',{name:/^Chart type/}).waitFor();
      await chartMenu.getByRole('button',{name:'Report a problem',exact:true}).waitFor();
      assert.equal(await mobileWorkspace.locator('.tcw-grid-active-toolbar').isVisible(),false,'the menu never takes room from the chart');
      await chartMenu.getByRole('button',{name:'Close',exact:true}).click();
      assert.equal(await mobileWorkspace.locator('[data-rr-compact-chart]').count(),1);
    }
    {
      const legend=await page.evaluate(()=>{const l=window.mobilePersistenceWidget().getChart().chartLegend,c=l.getConfig();return {height:l.getHeight(),fontSize:c.fontSize,symbol:c.showSymbol,change:c.showChange,prices:c.showOHLC};});
      assert.deepEqual([legend.symbol,legend.change,legend.prices],[false,false,true]);
      assert.ok(legend.height<legend.fontSize*3,'Phone candle prices fit on one row: '+JSON.stringify(legend));
    }
    const chartHeight=await mobileWorkspace.locator('.rr-mobile-chart').evaluate(el=>el.getBoundingClientRect().height);
    assert.ok(Math.abs(chartHeight-852*.49)<3,`Portrait chart height: ${chartHeight}`);
    const atrId=await page.evaluate(()=>{
      const chart=window.mobilePersistenceWidget().getChart();
      if(chart.getFeatures().pinnedTooltip!==false)throw Error('Mobile candle pinning must be disabled');
      const id=chart.addIndicator('atr',{period:14});chart.setPaneCollapsed(id,true);chart.setCrosshairPosition(null);return id;
    });
    const atrValues=mobileWorkspace.locator(`[data-instance="${atrId}"] .tcw-ind-legend-values`);
    await atrValues.waitFor({state:'visible'});
    assert.equal(await mobileWorkspace.locator(`[data-instance="${atrId}"] .tcw-ind-legend-name`).textContent(),'ATR');
    await page.waitForFunction(id=>{const el=document.querySelector(`[data-instance="${id}"] .tcw-ind-legend-values`);return el&&el.textContent.trim()&&!el.classList.contains('tcw-ind-legend-values--no-room');},atrId);
    const beforeAtr=await atrValues.textContent();
    assert.equal(beforeAtr,await page.evaluate(id=>{const chart=window.mobilePersistenceWidget().getChart();return chart.formatPrice(chart.getIndicatorOutput(id,{drawn:true}).series.at(-1).value);},atrId));
    await page.evaluate(()=>{const chart=window.mobilePersistenceWidget().getChart(),bar=chart.getData().at(-1);chart.updateLastBar({...bar,high:bar.high+20});});
    await page.waitForFunction(({id,before})=>{const el=document.querySelector(`[data-instance="${id}"] .tcw-ind-legend-values`);return el?.textContent.trim()&&el.textContent!==before;},{id:atrId,before:beforeAtr});
    assert.equal(await atrValues.textContent(),await page.evaluate(id=>{const chart=window.mobilePersistenceWidget().getChart();return chart.formatPrice(chart.getIndicatorOutput(id,{drawn:true}).series.at(-1).value);},atrId));
    await page.evaluate(id=>window.mobilePersistenceWidget().getChart().removeIndicator(id),atrId);
    const autoScale=mobileWorkspace.locator('.tcw-auto-corner');
    await autoScale.waitFor({state:'visible'});
    assert.equal(await mobileWorkspace.locator('.tcw-statusbar button[data-scale="auto"]').isVisible(),false);
    {
      const corner=await autoScale.evaluate(el=>{const b=el.getBoundingClientRect(),c=el.parentElement.getBoundingClientRect();return {right:c.right-b.right,bottom:c.bottom-b.bottom,width:b.width,axis:window.mobilePersistenceWidget().getChart().viewport.getState().priceAxisWidth};});
      assert.deepEqual([Math.round(corner.right),Math.round(corner.bottom),Math.round(corner.width)],[0,0,corner.axis],'Auto fills the corner under the price column');
    }
    const beforeAuto=await page.evaluate(()=>window.mobilePersistenceWidget().getChart().isAutoScale());
    await autoScale.click();
    await page.waitForFunction(before=>window.mobilePersistenceWidget().getChart().isAutoScale()!==before,beforeAuto);
    await autoScale.click();
    await page.waitForFunction(before=>window.mobilePersistenceWidget().getChart().isAutoScale()===before,beforeAuto);
    await page.evaluate(async()=>{
      const widget=window.mobilePersistenceWidget(),chart=widget.getChart();
      await widget.setTimeframe('5m');
      chart.addIndicator('ema');
      widget.setIndicatorLegendCollapsed(true);
    });
    for(let i=0;i<160&&!((mobileLayout?.cells[0]?.timeframe==='5m')&&mobileLayout.cells[0].indicatorLegendCollapsed===true&&mobileLayout.cells[0].chart.indicators.some(d=>d.id==='ema'));i++)await page.waitForTimeout(50);
    assert.equal(mobileLayout?.cells[0]?.timeframe,'5m');
    assert.equal(mobileLayout.cells[0].indicatorLegendCollapsed,true);
    assert.ok(mobileLayout.cells[0].chart.indicators.some(d=>d.id==='ema'));
    // The pinned phone workspace covers this fixture-only button.
    await page.getByRole('button',{name:'Close mobile persistence fixture'}).dispatchEvent('click');
    await page.evaluate(()=>{delete window.mobilePersistenceWidget;});
    await page.getByRole('button',{name:'Open mobile persistence fixture'}).click();
    await mobileWorkspace.locator('[aria-busy="false"] [data-rr-compact-chart]').waitFor();
    await page.waitForFunction(()=>{const w=window.mobilePersistenceWidget?.();return w&&w.getTimeframe()==='5m'&&w.isIndicatorLegendCollapsed()&&w.getChart().getActiveIndicators().some(i=>i.id==='ema');});
    await page.getByRole('button',{name:'Close mobile persistence fixture'}).dispatchEvent('click');
    assert.deepEqual(errors, []);
    await page.setViewportSize({width:1440,height:900});
    let calendarCalls=0,finishArchiveImport=null,archiveRequests=0;
    const filters=require('../shared/economicCalendar').DEFAULT_FILTERS,calendarStatus={count:2,earliest:Date.now(),latest:Date.now(),lastSuccess:Date.now(),lastImport:null,nextAttempt:Date.now()+3600000,error:null,sources:[{source:'weekly',count:2,earliest:Date.now(),latest:Date.now()},{source:'archive',count:0,earliest:null,latest:null}]};
    // The calendar opens on this month and files news by New York date. In the
    // first hours of a month those differ, so the event waits for its first day.
    const today=new Date(),newsAt=Math.max(Date.now(),Date.UTC(today.getFullYear(),today.getMonth(),1,12));
    await page.route('**/api/economic-calendar/**',async route=>{
      if(route.request().url().includes('/settings'))return route.fulfill({json:{filters,feedEnabled:false,status:calendarStatus}});
      if(route.request().url().includes('/archive')){
        archiveRequests++;
        const result=await new Promise(resolve=>{finishArchiveImport=resolve;});
        if(!result)return route.fulfill({status:400,json:{error:'Fixture validation error'}});
        return route.fulfill({json:{imported:91947,status:{...calendarStatus,count:91943,lastImport:Date.now(),sources:[calendarStatus.sources[0],{source:'archive',count:91941,earliest:Date.UTC(2006,11,31),latest:Date.now()}]}}});
      }
      calendarCalls++;
      const url=new URL(route.request().url()),start=Number(url.searchParams.get('start')),end=Number(url.searchParams.get('end'));
      if(start<Date.UTC(2026,0,1))return route.fulfill({json:{events:[{id:'historic-news',scheduledMs:Date.UTC(2025,10,2)+60000,title:'Historic fixture CPI',currency:'USD',impact:'high',category:'Inflation',source:'archive'},{id:'upcoming-news',scheduledMs:Date.UTC(2025,10,2)+75*60000,title:'Upcoming fixture release',currency:'USD',impact:'medium',category:'Employment',source:'weekly'}].filter(e=>e.scheduledMs>=start&&e.scheduledMs<end),status:calendarStatus,feedEnabled:false}});
      return route.fulfill({json:{events:[{id:'a',scheduledMs:newsAt,title:'Fixture CPI',currency:'USD',impact:'high',category:'Inflation',actual:'1%',source:'archive'},{id:'b',scheduledMs:newsAt,title:'Fixture PMI',currency:'USD',impact:'medium',category:'Business Surveys',source:'weekly'}],status:calendarStatus,feedEnabled:false}});
    });
    await page.goto('http://preview.test/?calendar');
    await page.getByRole('heading',{name:'Economic Calendar',exact:true}).waitFor();
    await page.getByRole('group',{name:'Expected impact'}).getByLabel('High',{exact:true}).waitFor();
    const weeklyPanel=page.locator('[data-rr-calendar-source="weekly"]'),archivePanel=page.locator('[data-rr-calendar-source="archive"]'),combinedPanel=page.locator('[data-rr-calendar-source="combined"]');
    await weeklyPanel.getByText(/^2 stored events/).waitFor();await archivePanel.getByText('0 stored events',{exact:true}).waitFor();await archivePanel.getByText('Last successful import: Not yet imported',{exact:true}).waitFor();await combinedPanel.getByText(/^2 stored events/).waitFor();
    const importButton=page.getByRole('button',{name:'Import historical CSV',exact:true}),archiveInput=page.getByLabel('Historical UTC CSV');
    await archiveInput.setInputFiles({name:'news; NYC.csv',mimeType:'text/csv',buffer:Buffer.from('Date,Time')});assert.equal(await importButton.isDisabled(),true);
    await archiveInput.setInputFiles({name:'news; UTC.csv',mimeType:'text/csv',buffer:Buffer.from('Date,Time')});assert.equal(await importButton.isEnabled(),true);
    const pendingImport=page.getByRole('button',{name:'Importing historical CSV…',exact:true});
    const spinner=archivePanel.locator('[data-rr-import-spinner]');
    await importButton.click();
    await spinner.waitFor({state:'visible'});assert.equal(await pendingImport.isDisabled(),true);assert.equal(await pendingImport.getAttribute('aria-busy'),'true');assert.equal(await archiveInput.isDisabled(),true);
    await archivePanel.getByRole('status').filter({hasText:'Uploading, validating and saving events'}).waitFor();
    for(let i=0;i<100&&!finishArchiveImport;i++)await page.waitForTimeout(20);
    assert.ok(finishArchiveImport);finishArchiveImport(false);finishArchiveImport=null;
    await archivePanel.getByRole('alert').filter({hasText:'Fixture validation error'}).waitFor();
    await spinner.waitFor({state:'detached'});assert.equal(await importButton.isEnabled(),true);
    await importButton.click();await spinner.waitFor();
    for(let i=0;i<100&&!finishArchiveImport;i++)await page.waitForTimeout(20);
    assert.ok(finishArchiveImport);finishArchiveImport(true);finishArchiveImport=null;
    await archivePanel.getByRole('status').filter({hasText:'rows processed. Repeated events are merged.'}).waitFor();
    await spinner.waitFor({state:'detached'});assert.equal(await archiveInput.inputValue(),'');assert.equal(await archiveInput.isEnabled(),true);assert.equal(await importButton.isDisabled(),true);assert.equal(archiveRequests,2);
    const folder=page.locator('[data-rr-news-folder]');await folder.waitFor();
    const folderPosition=await folder.evaluate(el=>{const cell=el.closest('.group.relative'),r=el.getBoundingClientRect(),c=cell.getBoundingClientRect();return {right:c.right-r.right,bottom:c.bottom-r.bottom};});assert.ok(folderPosition.right>=0&&folderPosition.right<=10&&folderPosition.bottom>=0&&folderPosition.bottom<=10,'News folder belongs in bottom-right corner');
    await folder.click();const newsDialog=page.getByRole('dialog',{name:'Economic events'});
    await newsDialog.getByText('USD · Fixture CPI',{exact:true}).waitFor();
    await newsDialog.getByText('Actual: 1%',{exact:true}).waitFor();
    await newsDialog.getByRole('button',{name:'Close',exact:true}).click();
    const calls=calendarCalls;await page.getByRole('button',{name:'Toggle virtual calendar'}).click();
    await folder.waitFor({state:'detached'});assert.equal(calendarCalls,calls);
    assert.deepEqual(errors,[]);
    await page.goto('http://preview.test/');
    await page.getByRole('button',{name:'Open scanner chart fixture'}).click();
    await page.locator('[data-scanner-ready="true"]').waitFor();
    // Previous scenarios change the saved interval. The news fixture is
    // one hour of minute bars and needs the minute interval explicitly.
    await page.waitForFunction(()=>!!window.scannerWidget?.());
    console.log('News fixture initial interval',await page.evaluate(()=>window.scannerWidget().getTimeframe()));
    await page.evaluate(()=>window.scannerWidget().setTimeframe('1m'));
    await page.waitForFunction(()=>window.scannerChart?.()?.getData().length>1);
    const newsId=await page.evaluate(()=>{
      const chart=window.scannerChart(),bars=chart.getData();
      chart.setVisibleRange(bars[0].time,bars.at(-1).time);
      if(!chart.getAvailableIndicators().some(i=>i.id==='rr-economic-news'))throw Error('News not registered');
      return chart.addIndicator('rr-economic-news');
    });
    await page.waitForFunction(()=>window.scannerChart().getMarks().some(m=>m.id==='rr-news:historic-news'));
    assert.equal(await page.evaluate(()=>window.scannerChart().getMarks().find(m=>m.id==='rr-news:historic-news').color),'#e8505b');
    assert.equal(await page.evaluate(()=>window.scannerChart().getMarks().find(m=>m.id==='rr-news:historic-news').shape),'folder');
    const futureTime=Date.UTC(2025,10,2)+75*60000;
    await page.evaluate(time=>{const c=window.scannerChart(),bars=c.getData();c.setVisibleRange(bars[0].time,time+5*60000);},futureTime);
    await page.waitForFunction(()=>window.scannerChart().getMarks().some(m=>m.id==='rr-news:upcoming-news'));
    const futureEvidence=await page.evaluate(time=>{const c=window.scannerChart(),vs=c.viewport.getState(),badge=c.chartMarkManager.badges(vs).find(b=>b.marks.some(m=>m.id==='rr-news:upcoming-news'));const last=c.getData().at(-1);return {last:last.time,visible:c.getVisibleTimeRange(true),future:badge?.marks.find(m=>m.id==='rr-news:upcoming-news')?.time,x:badge?.x,lastX:(c.getData().length-1)*(vs.barWidth+vs.barSpacing)-vs.offset+vs.chartRect.x+vs.barWidth/2};},futureTime);
    assert.ok(futureEvidence.last<futureTime&&futureEvidence.future===futureTime&&futureEvidence.x>futureEvidence.lastX,JSON.stringify(futureEvidence));
    await page.evaluate(id=>window.scannerChart().setIndicatorVisible(id,false),newsId);
    await page.waitForFunction(()=>!window.scannerChart().getMarks().some(m=>m.id.startsWith('rr-news:')));
    await page.evaluate(id=>{const c=window.scannerChart();c.setIndicatorVisible(id,true);c.setIndicatorIntervals(id,{minutes:false});},newsId);
    await page.waitForFunction(id=>window.scannerChart().getActiveIndicators().find(i=>i.instanceId===id)?.shown===false,newsId);
    assert.equal(await page.evaluate(()=>window.scannerChart().getMarks().filter(m=>m.id.startsWith('rr-news:')).length),0);
    await page.evaluate(id=>window.scannerChart().setIndicatorIntervals(id,null),newsId);
    await page.waitForFunction(()=>window.scannerChart().getMarks().some(m=>m.id==='rr-news:historic-news'));
    await page.evaluate(id=>window.scannerChart().removeIndicator(id),newsId);
    await page.waitForFunction(()=>!window.scannerChart().getMarks().some(m=>m.id.startsWith('rr-news:')));
    await page.getByRole('button',{name:'Close scanner chart fixture'}).click();
    assert.deepEqual(errors,[]);
    await page.close();
    await require('./atr-legend-preview.cjs')(browser, output);
    await require('./full-screen-preview.cjs')(browser, output);
    await require('./chart-settings-preview.cjs')(browser, output);
  } finally {
    await browser?.close();
    await rm(output, { recursive: true, force: true });
  }
}

verifyPreview().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
