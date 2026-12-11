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
    await page.addInitScript(files => {
      window.showDirectoryPicker = async options => {
        if (options.mode !== 'read') throw Error('Unexpected folder permission mode');
        return {
          name: 'Synthetic CSV folder',
          async queryPermission() { return 'granted'; },
          async *entries() {
            for (const [name, contents] of Object.entries(files)) {
              yield [name, {
                kind: 'file',
                async getFile() {
                  return new File([contents], name, {type: 'text/csv', lastModified: 1});
                },
              }];
            }
          },
        };
      };
    }, {'orders.csv': orders(opening, partial, closing), 'trades.csv': trades});
    const origin = 'http://localhost:41735';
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
        if (pathname === '/api/csv-test/accounts' && route.request().method() === 'GET') {
          return route.fulfill({json: {accounts: []}});
        }
      }
      errors.push('Unexpected network request: ' + pathname);
      return route.abort();
    });
    await page.goto(origin);
    await page.getByRole('button', {name: 'Which Topstep CSV export should I use?'}).click();
    await page.getByRole('note').getByText(/Use Trades for completed positions and reported costs/).waitFor();
    await page.getByRole('button', {name: 'Open CSV test import'}).click();
    await page.getByRole('button', {name: 'Choose import folder'}).click();
    await page.getByText('Synthetic CSV folder · Read only').waitFor();
    const alerts = page.getByRole('alert');
    await alerts.getByText(/Choose the Trades account above/).waitFor();
    const mapping = page.getByRole('combobox', {name: 'Trades export account'});
    await mapping.selectOption('known:' + account);
    await alerts.getByText(/Choose the Trades account above/).waitFor({state: 'hidden'});
    await page.getByText(/5 source records · 0 journal-ready positions/).waitFor();
    assert.equal(await mapping.isEnabled(), false);
    await alerts.getByText(/Choose whether reported fees include commissions/).waitFor();
    const diagnostics = page.locator('details').filter({has: page.locator('summary', {hasText: 'Execution diagnostics'})});
    assert.equal(await diagnostics.getAttribute('open'), null);

    await page.getByText(/Trading cost settings · action needed/, {selector: 'summary'}).click();
    await page.getByRole('combobox', {name: 'Trades fee interpretation'}).selectOption('separate');
    assert.equal(await page.getByRole('spinbutton', {name: /Fees \/ side/}).inputValue(), '0.5');
    assert.equal(await page.getByRole('spinbutton', {name: /Commission \/ side/}).inputValue(), '0.25');
    await page.getByText('5 source records · 1 journal-ready positions · Net P/L $115.50').waitFor();

    const manual = page.locator('input[type=file]');
    const upload = (name, content) => manual.setInputFiles({name, mimeType: 'text/csv', buffer: Buffer.from(content)});
    await upload('disjoint.csv', orders(
      order('short', 30, 'Ask', 'Opening', 210, 1),
      order('cover', 40, 'Bid', 'Closing', 208, 1)
    ));
    await page.getByText('7 source records · 2 journal-ready positions · Net P/L $134.00').waitFor();
    await page.getByText(/1 with reported costs · 1 with estimated costs/).waitFor();
    await upload('invalid.csv', orders(order('bad', 50, 'Bid', 'Opening', 201, 0)));
    await alerts.getByText(/invalid.csv: Row 2: Invalid quantity.*select the corrected file/).waitFor();
    assert.equal(await alerts.count(), 1);
    assert.equal(await diagnostics.getAttribute('open'), null);
    await page.getByText('7 source records · 2 journal-ready positions · Net P/L $134.00').waitFor();
    await page.getByRole('button', {name: 'Clear test preview'}).click();
    await upload('manual-trades.csv', trades);
    await alerts.getByText(/manual-trades.csv: .*Choose the Trades account above/).waitFor();
    await upload('still-invalid.csv', orders(order('bad', 50, 'Bid', 'Opening', 201, 0)));
    await alerts.getByText(/still-invalid.csv: Row 2: Invalid quantity/).waitFor();
    await mapping.selectOption('manual');
    await page.getByRole('textbox', {name: 'Account name'}).fill(account);
    await page.getByRole('button', {name: 'Use account'}).click();
    await alerts.getByText(/manual-trades.csv: .*Choose the Trades account above/).waitFor({state: 'hidden'});
    await page.getByText(/2 source records · 0 journal-ready positions/).waitFor();
    assert.equal(await mapping.isEnabled(), false);
    assert.equal(await alerts.getByText(/still-invalid.csv: Row 2: Invalid quantity/).count(), 1);
    assert.equal(await diagnostics.getAttribute('open'), null);
    assert.deepEqual(errors, []);
  } finally {
    try { await browser?.close(); }
    finally { await rm(output, {recursive: true, force: true}); }
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
