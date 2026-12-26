const {normalizeExecutionHistory}=require('./replayExecutionHistory');
const {normalizeConfirmations}=require('./practiceConfirmationPreferences');
const LABEL_UNITS = [
  { id: 'currency', label: 'Currency ($)' },
  { id: 'points', label: 'Points' },
  { id: 'ticks', label: 'Ticks' },
  { id: 'percent', label: 'Percentage' },
];
const DEFAULT_UNITS = ['currency'];

function normalizeTradingDisplay(value) {
  const chosen = LABEL_UNITS.map(unit => unit.id).filter(id => Array.isArray(value) && value.includes(id));
  return chosen.length ? chosen : DEFAULT_UNITS.slice();
}
const SETTINGS_URL = '/api/backtesting/chart-settings';
const RAW_CACHE_CHOICES=[1,3,6,12];
const RETAINED_RESOLUTIONS=['auto','10s','30s','1m','5m','15m','1h'];
const defaultMemory=()=>({rawPages:3,retainedResolution:'auto'});
function normalizeReplayMemory(value){
  return {rawPages:RAW_CACHE_CHOICES.includes(value?.rawPages)?value.rawPages:3,
    retainedResolution:RETAINED_RESOLUTIONS.includes(value?.retainedResolution)?value.retainedResolution:'auto'};
}
const normalizeCrosshairSync=value=>value==='off'||value==='both'?value:'time';
const normalizeTagSide=value=>value==='left'?'left':'right';
async function loadReplayChartPreferences(request){
  const response=await request(SETTINGS_URL);
  if(!response.ok)throw Error('Could not load trading settings.');
  const data=await response.json();
  return {units:normalizeTradingDisplay(data.settings?.labelUnits),memory:normalizeReplayMemory(data.settings?.memory),tagSide:normalizeTagSide(data.settings?.tagSide),showNavigation:data.settings?.showNavigation!==false,executionHistory:normalizeExecutionHistory(data.settings?.executionHistory),practiceConfirmations:normalizeConfirmations(data.settings?.practiceConfirmations),crosshairSync:normalizeCrosshairSync(data.settings?.crosshairSync),phoneCandleChange:data.settings?.phoneCandleChange===true};
}
async function saveReplayChartPreferences(units,memory,request,tagSide='right',showNavigation=true,executionHistory,practiceConfirmations,crosshairSync,phoneCandleChange){
  const response=await request(SETTINGS_URL,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:1,labelUnits:normalizeTradingDisplay(units),memory:normalizeReplayMemory(memory),tagSide:normalizeTagSide(tagSide),showNavigation:showNavigation!==false,...(executionHistory!==undefined?{executionHistory:normalizeExecutionHistory(executionHistory)}:{}),...(practiceConfirmations!==undefined?{practiceConfirmations:normalizeConfirmations(practiceConfirmations)}:{}),...(crosshairSync!==undefined?{crosshairSync:normalizeCrosshairSync(crosshairSync)}:{}),...(phoneCandleChange!==undefined?{phoneCandleChange:phoneCandleChange===true}:{})})});
  if(!response.ok)throw Error('Could not save trading settings.');
  const {settings}=await response.json();
  return {units:normalizeTradingDisplay(settings.labelUnits),memory:normalizeReplayMemory(settings.memory),tagSide:normalizeTagSide(settings.tagSide),showNavigation:settings.showNavigation!==false,executionHistory:normalizeExecutionHistory(settings.executionHistory),practiceConfirmations:normalizeConfirmations(settings.practiceConfirmations),crosshairSync:normalizeCrosshairSync(settings.crosshairSync),phoneCandleChange:settings.phoneCandleChange===true};
}
async function loadTradingDisplay(request) {
  const response = await request(SETTINGS_URL);
  if (!response.ok) throw new Error('Could not load trading settings.');
  const data = await response.json();
  return normalizeTradingDisplay(data.settings?.labelUnits);
}
async function saveTradingDisplay(units, request) {
  const response = await request(SETTINGS_URL, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: 1, labelUnits: normalizeTradingDisplay(units) }),
  });
  if (!response.ok) throw new Error('Could not save trading settings.');
  const data = await response.json();
  return normalizeTradingDisplay(data.settings.labelUnits);
}
function signed(value, digits, suffix = '', prefix = '', unsigned = false) {
  const absolute = Math.abs(value);
  const number = absolute.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const sign = unsigned || Number(number.replaceAll(',', '')) === 0 ? '' : value < 0 ? '-' : '+';
  return sign + prefix + number + suffix;
}
function formatTradingAmounts(ctx, spec, units, unsigned = false) {
  if (!Number.isFinite(ctx.entryPrice) || !Number.isFinite(ctx.currentPrice) || ctx.entryPrice <= 0 || ctx.currentPrice <= 0) return '';
  const points = (ctx.currentPrice - ctx.entryPrice) * (ctx.side === 'sell' ? -1 : 1);
  const values = {
    currency: signed(points * ctx.openQuantity * spec.pointValue, 2, '', '$', unsigned),
    points: signed(points, spec.decimals, ' pts', '', unsigned),
    ticks: signed(points / spec.tickSize, 0, ' ticks', '', unsigned),
    percent: signed(points / ctx.entryPrice * 100, 3, '%', '', unsigned),
  };
  return normalizeTradingDisplay(units).map(id => values[id]).join(' · ');
}
function formatPendingDistance(order, price, market, spec, units) {
  const label = formatTradingAmounts({ side: 'buy', entryPrice: market, currentPrice: price, openQuantity: order.quantity }, spec, units, true);
  return label ? label + ' away' : '';
}
module.exports = { normalizeTagSide, LABEL_UNITS, normalizeTradingDisplay, loadTradingDisplay, saveTradingDisplay, formatTradingAmounts, formatPendingDistance, RAW_CACHE_CHOICES, RETAINED_RESOLUTIONS, defaultMemory, normalizeReplayMemory, loadReplayChartPreferences, saveReplayChartPreferences };
