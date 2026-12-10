const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readChartTheme,saveChartTheme,resolveChartTheme}=require('./replayChartTheme');
test('chart theme follows the application unless explicitly overridden',()=>{
 const values=new Map();
 const storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
 assert.equal(readChartTheme(storage),'app');
 assert.equal(resolveChartTheme('app','light'),'light');
 assert.equal(resolveChartTheme('app','custom'),'dark');
 saveChartTheme('dark',storage);
 assert.equal(readChartTheme(storage),'dark');
 assert.equal(resolveChartTheme(readChartTheme(storage),'light'),'dark');
 saveChartTheme('light',storage);
 assert.equal(resolveChartTheme(readChartTheme(storage),'dark'),'light');
 saveChartTheme('app',storage);
 assert.equal(readChartTheme(storage),'app');
 assert.equal(resolveChartTheme(readChartTheme(storage),'light'),'light');
 assert.equal(readChartTheme({getItem:()=>{throw Error('blocked');}}),'app');
});

test('TradeCanvas receives complete palette-specific themes in either mode',()=>{
 const {chartPalette,chartPaletteMode}=require('./replayChartTheme');
 const {PRESETS}=require('../../shared/appThemes');
 for(const theme of PRESETS)for(const mode of ['dark','light']){
  const c=theme.palettes[mode],chart=chartPalette(theme,mode);
  assert.equal(chartPaletteMode(chart),mode);
  assert.equal(chart.background,c.bgSurface);assert.equal(chart.text,c.textPrimary);
  assert.equal(chart.grid,c.border);assert.equal(chart.candleUp,c.positive);assert.equal(chart.candleDown,c.negative);
  assert.notEqual(chart.candleUp,chart.candleDown);assert.equal(chart.lineColor,c.accent);
  assert.equal(chart.axisLabelBackground,c.bgInput);assert.equal(chart.name,mode);
 }
});

test('market sync uses a persistent theme-aware highlight rather than a hover-only style',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const source=fs.readFileSync(path.join(__dirname,'../components/pages/ReplayTradeCanvasGrid.jsx'),'utf8');
 for(const pseudo of ['',':hover']){
  const selector=':is([data-replay-workspace], [data-live-workspace]) .tcw-toolbar [data-role="symbolSync"][aria-pressed="true"]'+pseudo+' {';
  const start=source.indexOf(selector);
  assert.ok(start>=0);
  const rule=source.slice(start,source.indexOf('}',start)+1);
  assert.ok(rule.includes('background: var(--tcw-accent-fill)'));
  assert.ok(rule.includes('color: var(--tcw-accent-ink)'));
 }
});

test('Live and Virtual share the same chart chrome palettes',()=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../styles/globals.css'),'utf8');
 for(const mode of ['dark','light']){
  const start=source.indexOf(':is([data-replay-workspace], [data-live-workspace], [data-review-workspace]) .tcw-root[data-tcw-theme="'+mode+'"] {');
  assert.ok(start>=0);
  const rule=source.slice(start,source.indexOf('}',start)+1);
  assert.ok(rule.includes('--tcw-accent: rgb(var(--rr-'+mode+'-accent))'));
  assert.ok(rule.includes('--tcw-bg: rgb(var(--rr-'+mode+'-bg-surface))'));
 }
});

test('review uses the trading grid confirmed look for each mode, without carrying the other mode overrides',()=>{
 const {applyReviewChartTheme,readSharedChartLook}=require('./replayChartTheme');
 const {PRESETS}=require('../../shared/appThemes');
 const data=new Map([['rr:shared-chart-settings:v1:look:dark',JSON.stringify({'series.candlestick.upColor':'#123456'})],['rr:shared-chart-settings:v1:look:light',JSON.stringify({'series.candlestick.upColor':'#654321'})]]);
 const storage={getItem:k=>data.get(k)},calls=[],widget={setTheme:t=>calls.push(t.background),getChart:()=>({setOverrides:(look,options)=>calls.push({look,options})})};
 applyReviewChartTheme(widget,PRESETS[1],'dark',storage);applyReviewChartTheme(widget,PRESETS[1],'light',storage);
 assert.deepEqual(calls,[PRESETS[1].palettes.dark.bgSurface,{look:{'series.candlestick.upColor':'#123456'},options:{layer:'user'}},PRESETS[1].palettes.light.bgSurface,{look:{'series.candlestick.upColor':'#654321'},options:{layer:'user'}}]);
 data.set('rr:shared-chart-settings:v1:look:dark','not json');assert.deepEqual(readSharedChartLook('dark',storage),{});
});
