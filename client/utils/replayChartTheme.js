const KEY='rr:replay-chart-theme';
function normalizeChartTheme(value){return value==='light'||value==='dark'?value:'app';}
function resolveChartTheme(value,appTheme){const mode=normalizeChartTheme(value);return mode==='app'?(appTheme==='light'?'light':'dark'):mode;}
function readChartTheme(storage){try{return normalizeChartTheme((storage||localStorage).getItem(KEY));}catch{return 'app';}}
function saveChartTheme(value,storage){try{const s=storage||localStorage,mode=normalizeChartTheme(value);if(mode==='app')s.removeItem(KEY);else s.setItem(KEY,mode);}catch{}}
// Use the library's full Theme object API, not user style overrides.
function chartPalette(theme,mode){
 const c=theme.palettes[mode];
 return {name:mode,background:c.bgSurface,text:c.textPrimary,textSecondary:c.textSecondary,grid:c.border,crosshair:c.textTertiary,candleUp:c.positive,candleDown:c.negative,candleUpWick:c.positive,candleDownWick:c.negative,lineColor:c.accent,areaTopColor:c.accent+'24',areaBottomColor:c.accent+'00',volumeUp:c.positive+'38',volumeDown:c.negative+'38',axisLine:c.border,axisLabel:c.textSecondary,axisLabelBackground:c.bgInput,font:{family:"'Segoe UI', Roboto, Arial, sans-serif",sizeSmall:11,sizeMedium:13,sizeLarge:15}};
}
// TradeCanvas infers its chrome's mode from the actual chart background.
function chartPaletteMode(theme){const c=theme.background;return [1,3,5].reduce((n,i)=>n+parseInt(c.slice(i,i+2),16),0)<384?'dark':'light';}
// Mirror the trading grid's browser-local per-theme confirmed appearance.
// Only apply the user style layer, never the saved layout, trading settings,
// alerts or historical bars. TradeCanvas validates style keys and values.
function readSharedChartLook(mode,storage){
 try{
  const raw=JSON.parse((storage||localStorage).getItem('rr:shared-chart-settings:v1:look:'+mode)||'null');
  return raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};
 }catch{return {};}
}
function applyReviewChartTheme(widget,appTheme,appMode,storage){
 const mode=resolveChartTheme(readChartTheme(storage),appMode);
 widget.setTheme(chartPalette(appTheme,mode));
 // Replace rather than merge: changing mode must not carry the other mode's
 // user colors over, even though the widget intentionally keeps look keys.
 widget.getChart().setOverrides(readSharedChartLook(mode,storage),{layer:'user'});
}
module.exports={chartPalette,chartPaletteMode,normalizeChartTheme,resolveChartTheme,readChartTheme,saveChartTheme,readSharedChartLook,applyReviewChartTheme};
