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
