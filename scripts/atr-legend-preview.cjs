// Exercise the real Live workspace with the preview bundle and a memory-only profile.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');

module.exports = async function checkAtr(browser, output) {
  for (const phone of [false, true]) {
    const mode = phone ? 'phone' : 'desktop';
    const page = await browser.newPage({
      viewport: phone ? { width: 393, height: 852 } : { width: 1440, height: 900 },
      hasTouch: phone, isMobile: phone,
    });
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.addInitScript(() => { if (!crypto.randomUUID) crypto.randomUUID = () => '12345678-1234-4234-9234-123456789abc'; });
    let layout;
    const drawingBooks=new Map();
    await page.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== 'http://preview.test') return route.abort();
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html',
        body: '<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script src="/previewBundle.js"></script>' });
      if (['/preview.css', '/previewBundle.js'].includes(url.pathname)) return route.fulfill({path:path.join(output,url.pathname.slice(1))});
      if (url.pathname === '/api/backtesting/live-layout/' + (phone ? 'provider-mobile' : 'provider')) {
        if (req.method() === 'PUT') layout = req.postDataJSON();
        return route.fulfill({json:{layout:layout ?? null}});
      }
      if (url.pathname.includes('/live-drawings/')) {
        const body=req.postDataJSON();
        const key=JSON.stringify([body.sourceId,body.contractId]);
        let book=drawingBooks.get(key)??{revision:0,drawings:[]};
        if(url.pathname.endsWith('/write')){
          if(body.revision!==book.revision)return route.fulfill({status:409,json:{...book,error:'Conflict'}});
          book={revision:book.revision+1,drawings:body.drawings};
          drawingBooks.set(key,book);
        }
        return route.fulfill({json:book});
      }
      if (url.pathname.includes('/level-alerts/')) return route.fulfill({json:{alerts:[],sources:[]}});
      return route.fulfill({json:{}});
    });
    const ready = () => page.waitForFunction(() => window.mobilePersistenceWidget?.()?.getChart().getData().length > 20);
    const row = page.locator('.tcw-ind-legend-row--pane').filter({hasText:'ATR'}).first();
    const values = row.locator('.tcw-ind-legend-values');
    const dir = process.env.RR_ATR_SCREENSHOTS || output;
    await fs.mkdir(dir, {recursive:true});
    const capture = async (name, expected) => {
      await page.waitForFunction(text => {
        const el = [...document.querySelectorAll('.tcw-ind-legend-row--pane')].find(r => r.querySelector('.tcw-ind-legend-name')?.textContent === 'ATR');
        return el?.querySelector('.tcw-ind-legend-values')?.textContent === text;
      }, expected);
      const label = await row.locator('.tcw-ind-legend-name').boundingBox();
      const pathName = path.join(dir, mode + '-' + name + '.png');
      await page.screenshot({path:pathName,clip:{x:label.x-2,y:label.y-3,width:150,height:24}});
      assert.ok(await values.isVisible(), mode + ' ' + name + ' hidden');
      // Compare actual pixels against the same layout with only the numbers transparent.
      const clip = await values.boundingBox();
      const image = await page.screenshot({clip});
      await values.evaluate(el => { el.style.opacity = '0'; });
      const blank = await page.screenshot({clip});
      await values.evaluate(el => { el.style.removeProperty('opacity'); });
      assert.ok(!image.equals(blank), mode + ' ' + name + ' not painted');
      console.log('ATR', mode, name, expected);
    };
    try {
      await page.goto('http://preview.test/?atr=' + mode);
      await ready();
      await page.evaluate(() => {
        const w = window.mobilePersistenceWidget(), chart = w.getChart();
        const id = chart.addIndicator('atr', {period:14});
        chart.setPaneCollapsed(id,true);
        w.setIndicatorLegendCollapsed(true);
      });
      await capture('initial','2.1');
      for (let i=0; i<120 && !layout?.cells[0].chart.indicators.some(i=>i.id==='atr'); i++) await page.waitForTimeout(75);
      assert.ok(layout?.cells[0].chart.indicators.some(i=>i.id==='atr'), mode + ' layout save');
      await page.reload();
      await ready();
      await capture('restored','2.1');
      assert.ok(await page.evaluate(() => {
        const c = window.mobilePersistenceWidget().getChart();
        return c.isPaneCollapsed(c.getActiveIndicators().find(i=>i.id==='atr').instanceId);
      }));
      const cdp = await page.context().newCDPSession(page);
      for (const state of ['collapsed','expanded']) {
        if (state === 'expanded') await page.evaluate(() => {
          const c = window.mobilePersistenceWidget().getChart();
          c.setPaneCollapsed(c.getActiveIndicators().find(i=>i.id==='atr').instanceId,false);
        });
        const latest = await page.evaluate(() => {
          const c = window.mobilePersistenceWidget().getChart(), b = c.getData().at(-1);
          c.updateLastBar({...b,high:b.high+14});
          return c.formatPrice(c.getIndicatorOutput(c.getActiveIndicators().find(i=>i.id==='atr').instanceId).series.at(-1).value);
        });
        assert.equal(latest, state === 'collapsed' ? '3.1' : '4.1');
        await capture(state + '-tick',latest);
        const b = await page.locator('.tcw-chart-container').first().boundingBox();
        const x = Math.round(b.x + b.width * .55), y = Math.round(b.y + b.height * .33);
        if (phone) await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        else await page.mouse.move(x,y);
        await capture(state + '-history',latest + '(2.1)');
        if (phone) await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        else await page.mouse.move(1,1);
        await capture(state + '-released',latest);
      }
      await page.evaluate(() => window.mobilePersistenceWidget().setTimeframe('5m'));
      await page.waitForFunction(() => window.mobilePersistenceWidget().getTimeframe()==='5m');
      await capture('5m','2.1');
      // Use the actual custom Sessions canvas render and real indicator toggle,
      // not a calculated position in isolation. Fixed one-day fixture data.
      await page.evaluate(() => {
        const w=window.mobilePersistenceWidget(), c=w.getChart();
        const start=Date.UTC(2026,0,5,9);
        const bars=Array.from({length:48},(_,i)=>({time:start+i*300000,open:3800,high:3802,low:3799,close:3801,volume:10}));
        c.setData(bars);c.setVisibleRange(bars[0].time,bars.at(-1).time);
        const original=CanvasRenderingContext2D.prototype.fillText;
        window.rrSessionDraws=[];
        CanvasRenderingContext2D.prototype.fillText=function(text,x,y,...args){
          if(text==='S-test') {
            window.rrSessionDraws.push({x,y});
            if(window.rrSessionDraws.length>100)window.rrSessionDraws.shift();
          }
          return original.call(this,text,x,y,...args);
        };
        c.addIndicator('rr-sessions',{asiaEnabled:false,londonEnabled:false,newYorkEnabled:false,custom1Enabled:true,custom1Name:'S-test',custom1Start:'00:00',custom1End:'24:00',weekdaysOnly:false});
        c.addIndicator('ema',{period:14});
        w.setIndicatorLegendCollapsed(false);
      });
      const toggle=page.locator('.tcw-ind-legend-toggle').first();
      await toggle.waitFor({state:'visible'});
      const sessionPosition=async folded=>{
        const sample=await page.waitForFunction(({folded,phone})=>{
          const c=window.mobilePersistenceWidget().getChart(),stack=document.querySelector('.tcw-ind-legend');
          if(!stack||stack.classList.contains('tcw-ind-legend--collapsed')!==folded)return false;
          const plot=c.getPlotRect(),bottom=c.getLegendBottom(),draw=window.rrSessionDraws.at(-1);
          if(!draw||!stack.offsetHeight)return false;
          const right=stack.offsetLeft+stack.offsetWidth;
          if(folded&&phone&&draw.x<=right+25)return false;
          const expected=bottom+6+((folded&&phone)?0:1+stack.offsetHeight);
          if(Math.abs(draw.y-expected)>2)return false;
          return {x:draw.x,y:draw.y,expected,plotWidth:plot.width,stackHeight:stack.offsetHeight};
        },{folded,phone});
        const result=await sample.jsonValue();
        await page.screenshot({path:path.join(dir,mode+'-sessions-'+(folded?'folded':'expanded')+'.png')});
        console.log('Sessions',mode,folded?'folded':'expanded',result);
        return result;
      };
      const expanded=await sessionPosition(false);
      await page.evaluate(()=>{window.rrSessionDraws.length=0;});
      if(phone) await toggle.tap(); else await toggle.click();
      const folded=await sessionPosition(true);
      assert.ok(folded.y<expanded.y,mode+' folding moves the session label up');
      await page.evaluate(()=>{window.rrSessionDraws.length=0;});
      if(phone) await toggle.tap(); else await toggle.click();
      await sessionPosition(false);
      assert.equal(await page.evaluate(()=>window.mobilePersistenceWidget().getChart().getFeatures().touchDrawingHold),phone);
      if(phone){
        // Native browser touch events over a real drawing, not simulated
        // manager calls. Keep the line away from overlay headers and axes.
        const point=await page.evaluate(()=>{
          const w=window.mobilePersistenceWidget(),c=w.getChart();
          w.setIndicatorLegendCollapsed(true);
          c.setDrawingMagnetMode('off');
          const bars=c.getData(),bar=bars[Math.floor(bars.length/3)];
          const id=c.addDrawing({type:'horizontalLine',anchors:[{time:bar.time,price:3800.5}]});
          const vp={...c.viewport.getState(),data:c.getDisplayData()},plot=vp.chartRect;
          const p=c.drawingManager.anchorPoint('horizontalLine',c.getDrawings().find(d=>d.id===id).anchors[0],vp);
          const host=c.container.getBoundingClientRect(),x=plot.x+plot.width*.55,y=p.y;
          const hit=document.elementFromPoint(host.left+x,host.top+y);
          window.rrHoldState=()=>({anchors:c.getDrawings().find(d=>d.id===id)?.anchors,dragging:c.drawingManager.isDragging(),offset:c.viewport.getState().offset});
          window.rrHoldEvents=[];c.on('drawingUpdate',e=>window.rrHoldEvents.push(e.payload?.id));
          return {id,x:host.left+x,y:host.top+y,dy:y<plot.y+plot.height/2?40:-40,surface:hit===c.container||hit instanceof HTMLCanvasElement&&c.container.contains(hit)};
        });
        assert.ok(point.surface,'touch must reach the drawing surface: '+JSON.stringify(point));
        // Wait for the fixture's authoritative shared drawing write before testing.
        for(let i=0;i<100&&![...drawingBooks.values()].some(b=>b.drawings.some(d=>d.id===point.id));i++)await page.waitForTimeout(50);
        assert.ok([...drawingBooks.values()].some(b=>b.drawings.some(d=>d.id===point.id)),'drawing persisted before gesture');
        const original=await page.evaluate(()=>window.rrHoldState());
        assert.ok(original.anchors?.length,'drawing still present before swipe');
        const send=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
        await send('touchStart',point.x,point.y);
        assert.equal(await page.evaluate(()=>window.rrHoldState().dragging),false);
        await send('touchMove',point.x+45,point.y);
        await send('touchEnd');
        const swiped=await page.evaluate(()=>window.rrHoldState());
        assert.deepEqual(swiped.anchors,original.anchors,'quick swipe must not move drawing');
        assert.notEqual(swiped.offset,original.offset,'quick swipe must pan chart');
        assert.deepEqual(await page.evaluate(()=>window.rrHoldEvents),[]);
        // The horizontal line is still under the same screen y; a new hold
        // stops pan momentum and explicitly arms it.
        await send('touchStart',point.x,point.y);
        await page.waitForFunction(()=>window.rrHoldState().dragging);
        await send('touchMove',point.x,point.y+point.dy);
        await send('touchEnd');
        const moved=await page.evaluate(()=>window.rrHoldState());
        assert.notDeepEqual(moved.anchors,original.anchors,'held drag must move drawing');
        assert.equal(moved.dragging,false);
        assert.ok(await page.evaluate(id=>window.rrHoldEvents.includes(id),point.id),'held drag must commit drawing update');
        for(let i=0;i<100&&![...drawingBooks.values()].some(b=>b.drawings.some(d=>d.id===point.id&&d.anchors[0].price===moved.anchors[0].price));i++)await page.waitForTimeout(50);
        assert.ok([...drawingBooks.values()].some(b=>b.drawings.some(d=>d.id===point.id&&d.anchors[0].price===moved.anchors[0].price)),'held drag persisted to shared drawing book');
        await page.screenshot({path:path.join(dir,'phone-drawing-hold.png')});
        console.log('Touch drawing hold: quick swipe pans, held drag commits');
      }
      assert.deepEqual(errors,[]);
    } catch (error) {
      console.error(mode, errors, await row.textContent({timeout:1000}).catch(()=>null));
      await page.screenshot({path:path.join(dir,mode+'-failure.png')});
      throw error;
    } finally { await page.close(); }
  }
};
