// Full screen in the real Live workspace: chart only on a phone, the whole
// workspace on desktop. Synthetic account; every request is intercepted.
const assert = require('node:assert/strict');
const path = require('node:path');

module.exports = async function checkFullScreen(browser, output) {
  for (const phone of [true, false]) {
    const page = await browser.newPage({
      viewport: phone ? { width: 393, height: 852 } : { width: 1440, height: 900 }, hasTouch: phone, isMobile: phone,
    });
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => { if (!crypto.randomUUID) crypto.randomUUID = () => '12345678-1234-4234-9234-123456789abc'; });
    await page.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== 'https://preview.test') return route.abort();
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html',
        body: '<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script src="/previewBundle.js"></script>' });
      if (['/preview.css', '/previewBundle.js'].includes(url.pathname)) return route.fulfill({ path: path.join(output, url.pathname.slice(1)) });
      if (url.pathname.includes('/live-layout/')) return route.fulfill({ json: { layout: null } });
      if (url.pathname.includes('/live-drawings/')) return route.fulfill({ json: { revision: 0, drawings: [] } });
      if (url.pathname.includes('/level-alerts/')) return route.fulfill({ json: { alerts: [], sources: [] } });
      return route.fulfill({ json: {} });
    });
    const shot = async name => { if (process.env.RR_FULL_SCREEN_SHOTS) await page.screenshot({ path: path.join(process.env.RR_FULL_SCREEN_SHOTS, 'live-' + name + '.png') }); };
    try {
      await page.goto('https://preview.test/?full=' + (phone ? 'phone' : 'desktop'));
      await page.waitForFunction(() => window.mobilePersistenceWidget?.()?.getChart().getData().length > 20);
      const root = page.locator('[data-live-workspace]');
      await root.getByRole('button', { name: 'Close all', exact: true }).waitFor();
      const priceColumn = () => page.evaluate(() => { const c = window.mobilePersistenceWidget().getChart(); return Math.round(c.priceAxisWidth ?? 0); });
      const column = await priceColumn();
      console.log('Price column', phone ? 'phone' : 'desktop', column);
      if (phone) assert.ok(column >= 48 && column < 70, 'phone price column ' + column);
      else assert.ok(column >= 70, 'desktop price column ' + column);
      if (!phone) {
        assert.equal(await root.locator('[data-rr-chart-full-toggle]').count(), 0);
        assert.equal(await root.locator('.tcw-toolbar [data-role="fullscreen"]:visible').count(), 0, 'single-cell full screen must be gone');
        await root.getByRole('button', { name: 'Fullscreen', exact: true }).click();
        await page.waitForFunction(() => document.fullscreenElement?.matches('[data-live-workspace]'));
        const exit = root.getByRole('button', { name: 'Exit fullscreen', exact: true });
        await exit.waitFor();
        assert.equal(await root.getByRole('button', { name: 'Close all', exact: true }).isVisible(), true);
        // Dialogs must open inside the full screen layer, not behind it.
        await root.getByRole('button', { name: 'Live settings', exact: true }).click();
        assert.equal(await page.locator('dialog[open]').evaluate(d => document.fullscreenElement.contains(d)), true);
        await page.locator('dialog[open]').getByRole('button', { name: 'Close', exact: true }).click();
        await shot('desktop');
        await exit.click();
        await page.waitForFunction(() => !document.fullscreenElement);
        assert.deepEqual(errors, []);
        continue;
      }
      // A page taller than the screen, as on an iPhone, must not slide the
      // workspace, in the normal view or in full screen.
      await page.addStyleTag({ content: '#root{min-height:calc(100vh + 59px)}' });
      const checkPinned = async selector => {
        for (const [width, height] of [[393, 852], [852, 393], [393, 852]]) {
          await page.setViewportSize({ width, height });
          await page.evaluate(() => window.scrollTo(0, 59));
          await page.waitForTimeout(200);
          const pinned = await page.evaluate(s => {
            const r = document.querySelector(s).getBoundingClientRect();
            return { pageHeight: document.documentElement.scrollHeight, top: r.top, bottom: r.bottom, lock: getComputedStyle(document.documentElement).overflowY };
          }, selector);
          assert.ok(pinned.pageHeight > height, 'the test page must be able to slide');
          assert.ok(Math.abs(pinned.top) <= 1 && Math.abs(pinned.bottom - height) <= 1 && pinned.lock === 'hidden', JSON.stringify({ selector, width, height, ...pinned }));
        }
      };
      await checkPinned('[data-live-workspace]');
      await shot('normal');
      // Each timeframe comes back as it was left: zoom, and the latest bar's
      // distance from the right edge or the moment in the past.
      const view = () => page.evaluate(() => {
        const w = window.mobilePersistenceWidget(), c = w.getChart(), v = c.viewport.getState(), d = c.getData();
        const u = v.barWidth + v.barSpacing, p = (v.offset + v.chartRect.width / 2) / u, i = Math.max(0, Math.min(d.length - 2, Math.floor(p)));
        const lastX = (d.length - 1) * u + v.barWidth / 2 - v.offset;
        return { timeframe: w.getTimeframe(), unit: u, gap: v.chartRect.width - lastX, centre: d[i].time + (p - i) * (d[i + 1].time - d[i].time) };
      });
      const scroll = bars => page.evaluate(n => { const c = window.mobilePersistenceWidget().getChart(), v = c.viewport.getState(); c.viewport.scrollBy(n * (v.barWidth + v.barSpacing)); c.updateViewportAndRender(); }, bars);
      const switchTo = async timeframe => {
        await page.evaluate(tf => window.mobilePersistenceWidget().setTimeframe(tf), timeframe);
        await page.waitForFunction(tf => { const w = window.mobilePersistenceWidget(); return w.getTimeframe() === tf && w.getChart().getData().length > 20; }, timeframe);
        await page.waitForTimeout(600);
      };
      await page.evaluate(() => window.mobilePersistenceWidget().getChart().scrollToEnd());
      await scroll(-8);
      const minute = await view();
      assert.ok(minute.gap > 0 && minute.gap < 300, 'the 1m latest bar is on screen: ' + minute.gap);
      await switchTo('5m');
      assert.ok(Math.abs((await view()).gap - minute.gap) < 2, 'the 5m chart, not shown before, opens like the 1m one');
      await page.evaluate(() => { const c = window.mobilePersistenceWidget().getChart(); c.zoomIn(); c.zoomIn(); });
      await scroll(-120);
      const five = await view();
      assert.ok(five.gap < 0, 'the 5m latest bar is off screen');
      await switchTo('1m');
      const minuteBack = await view();
      assert.ok(Math.abs(minuteBack.unit - minute.unit) < 0.01, 'the 1m chart keeps its own zoom');
      assert.ok(Math.abs(minuteBack.gap - minute.gap) < 2, 'the 1m latest bar is back where it was: ' + minuteBack.gap + ' vs ' + minute.gap);
      await switchTo('5m');
      const fiveBack = await view();
      assert.ok(Math.abs(fiveBack.unit - five.unit) < 0.01, 'the 5m chart keeps its own zoom');
      assert.ok(Math.abs(fiveBack.centre - five.centre) < 5 * 60000, 'the 5m chart is back at its own moment');
      // A price range of the user's on 5m comes back on 5m only.
      const priceRange = () => page.evaluate(() => { const c = window.mobilePersistenceWidget().getChart(), r = c.viewport.getState().priceRange; return { auto: c.isAutoScale(), min: r.min, max: r.max }; });
      await page.evaluate(() => { const c = window.mobilePersistenceWidget().getChart(), r = c.viewport.getState().priceRange; c.priceFit.hold(); c.viewport.setPriceRange(r.min - 5, r.max + 5); c.updateViewportAndRender(); });
      const fivePrice = await priceRange();
      await switchTo('1m');
      assert.equal((await priceRange()).auto, true, 'the 1m price scale is still fitted');
      await switchTo('5m');
      const fivePriceBack = await priceRange();
      assert.ok(!fivePriceBack.auto && Math.abs(fivePriceBack.min - fivePrice.min) < 1e-6 && Math.abs(fivePriceBack.max - fivePrice.max) < 1e-6, 'the 5m price range comes back');
      await switchTo('1m');
      console.log('Timeframe views kept on the phone chart');
      await page.evaluate(() => { window.mobilePersistenceWidget().getChart().rrFullProbe = true; });
      await root.getByRole('button', { name: 'Full screen chart', exact: true }).click();
      const exit = root.getByRole('button', { name: 'Exit full screen chart', exact: true });
      await exit.waitFor();
      const info = root.locator('[data-rr-chart-info]');
      await info.waitFor();
      assert.doesNotMatch(await info.innerText(), /Order locked/);
      assert.match(await info.innerText(), /Long 2/);
      // The ticket carries every chart gesture: hidden, but still mounted.
      const closeAll = root.locator('.rr-mobile-ticket button', { hasText: 'Close all' });
      assert.equal(await closeAll.count(), 1);
      assert.equal(await closeAll.isVisible(), false);
      for (const [width, height] of [[393, 852], [320, 568], [852, 393]]) {
        await page.setViewportSize({ width, height });
        await page.waitForFunction(() => Math.abs(document.querySelector('.rr-mobile-chart').getBoundingClientRect().width - innerWidth) <= 1);
        const shape = await page.evaluate(() => {
          const box = s => document.querySelector(s)?.getBoundingClientRect();
          const chart = box('.rr-mobile-chart'), left = box('[data-rr-chart-info]'), right = box('[data-rr-session-indicators]') ?? box('.tcw-status-right'), toggle = box('[data-rr-chart-full-toggle]');
          return { chart: chart.height, bottom: chart.bottom, left: left.right, leftWidth: left.width, right: right.left, rightEnd: right.right, toggle: toggle.right, page: document.documentElement.scrollWidth };
        });
        const detail = JSON.stringify({ width, height, ...shape });
        assert.ok(shape.chart >= height * .95 && shape.bottom <= height + 1, detail);
        assert.ok(shape.leftWidth > 20 && shape.left <= shape.right + 1 && shape.rightEnd <= width + 1, 'status bar overlap ' + detail);
        assert.ok(shape.toggle <= width + 1 && shape.page <= width, detail);
        await shot(width + 'x' + height);
      }
      await page.setViewportSize({ width: 393, height: 852 });
      await checkPinned('.rr-mobile-chart');
      // A page left shifted by a rotation comes home, so taps land where the
      // buttons are drawn and full screen can be left.
      await page.setViewportSize({ width: 852, height: 393 });
      await page.waitForTimeout(1800);
      await page.evaluate(() => window.scrollTo(0, 59));
      assert.equal(await page.evaluate(() => scrollY), 59);
      await page.setViewportSize({ width: 393, height: 852 });
      await page.waitForFunction(() => scrollY === 0 && document.body.getBoundingClientRect().top === 0);
      // A genuine unresolved-order marker, as another tab would leave it.
      await page.evaluate(() => {
        localStorage.setItem('rr:practice-unresolved:v1', 'fixture');
        window.dispatchEvent(new StorageEvent('storage', { key: 'rr:practice-unresolved:v1' }));
      });
      const notice = root.locator('[data-rr-chart-notice="sticky"]').filter({ hasText: 'New orders are locked' });
      await notice.waitFor();
      assert.match(await notice.innerText(), /New orders are locked/);
      await shot('order-locked');
      await page.waitForTimeout(9500);
      assert.equal(await notice.isVisible(), true, 'an uncertain order must not fade');
      await notice.getByRole('button', { name: 'Dismiss', exact: true }).click();
      await notice.waitFor({ state: 'detached' });
      assert.match(await info.innerText(), /Order locked/);
      await exit.click();
      await closeAll.waitFor({ state: 'visible' });
      assert.equal(await info.count(), 0);
      await checkPinned('[data-live-workspace]');
      assert.ok(await page.evaluate(() => { const s = document.querySelector('.rr-mobile-scroll'); s.scrollTop = 40; return s.scrollTop > 0; }), 'the ticket must scroll again');
      assert.equal(await page.evaluate(() => window.mobilePersistenceWidget().getChart().rrFullProbe), true, 'chart must not remount');
      assert.deepEqual(errors, []);
    } catch (error) {
      await shot('failure').catch(() => {});
      throw error;
    } finally { await page.close(); }
  }
  console.log('Full screen verified: phone chart and desktop workspace');
};
