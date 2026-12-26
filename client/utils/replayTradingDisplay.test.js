const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getInstrumentSpec } = require('./backtestingReplay');
const { normalizeTradingDisplay, loadTradingDisplay, saveTradingDisplay, formatTradingAmounts, formatPendingDistance } = require('./replayTradingDisplay');
test('trading display loads and saves through the authoritative server, never silently on failure', async () => {
  let stored = null;
  const request = async (url, options) => {
    assert.equal(url, '/api/backtesting/chart-settings');
    if (options?.method === 'PUT') stored = JSON.parse(options.body);
    return { ok: true, json: async () => ({ settings: stored }) };
  };
  assert.deepEqual(await loadTradingDisplay(request), ['currency']);
  assert.deepEqual(await saveTradingDisplay(['ticks', 'invalid', 'points', 'ticks'], request), ['points', 'ticks']);
  assert.deepEqual(await loadTradingDisplay(request), ['points', 'ticks']);
  assert.deepEqual(normalizeTradingDisplay([]), ['currency']);
  await assert.rejects(loadTradingDisplay(async () => ({ ok: false })));
  await assert.rejects(saveTradingDisplay(['points'], async () => ({ ok: false })));
});
test('all units use correct direction, quantity and instrument tick size', () => {
  const spec = getInstrumentSpec('NQ'), units = ['currency', 'points', 'ticks', 'percent'];
  const ctx = { side: 'buy', entryPrice: 25000, currentPrice: 25024, openQuantity: 2 };
  assert.equal(formatTradingAmounts(ctx, spec, units), '+$960.00 · +24.00 pts · +96 ticks · +0.096%');
  assert.equal(formatTradingAmounts({ ...ctx, side: 'sell' }, spec, units), '-$960.00 · -24.00 pts · -96 ticks · -0.096%');
  assert.equal(formatTradingAmounts({ ...ctx, currentPrice: 25000 }, spec, units), '$0.00 · 0.00 pts · 0 ticks · 0.000%');
  assert.equal(formatTradingAmounts(ctx, getInstrumentSpec('MNQ'), ['currency']), '+$96.00');
  assert.equal(formatPendingDistance({ quantity: 2 }, 24980, 25000, spec, ['currency', 'ticks']), '$800.00 · 80 ticks away');
  assert.equal(formatPendingDistance({ quantity: 2 }, 24980, 0, spec, ['currency']), '');
});

test('advanced replay memory preferences round trip without affecting execution or label units',async()=>{
 const {loadReplayChartPreferences,saveReplayChartPreferences,normalizeReplayMemory}=require('./replayTradingDisplay');
 let stored=null;const request=async(url,options)=>{if(options?.method==='PUT')stored=JSON.parse(options.body);return {ok:true,json:async()=>({settings:stored})};};
 assert.deepEqual(await loadReplayChartPreferences(request),{units:['currency'],memory:{rawPages:3,retainedResolution:'auto'},tagSide:'right',showNavigation:true,executionHistory:{enabled:true,mode:'custom',count:5,connect:true,quantities:true},practiceConfirmations:require('./practiceConfirmationPreferences').defaultConfirmations(),crosshairSync:'time',phoneCandleChange:false});
 assert.deepEqual(await saveReplayChartPreferences(['points'],{rawPages:1,retainedResolution:'1m'},request,'left',false),{units:['points'],memory:{rawPages:1,retainedResolution:'1m'},tagSide:'left',showNavigation:false,executionHistory:{enabled:true,mode:'custom',count:5,connect:true,quantities:true},practiceConfirmations:require('./practiceConfirmationPreferences').defaultConfirmations(),crosshairSync:'time',phoneCandleChange:false});
 assert.deepEqual(await loadReplayChartPreferences(request),{units:['points'],memory:{rawPages:1,retainedResolution:'1m'},tagSide:'left',showNavigation:false,executionHistory:{enabled:true,mode:'custom',count:5,connect:true,quantities:true},practiceConfirmations:require('./practiceConfirmationPreferences').defaultConfirmations(),crosshairSync:'time',phoneCandleChange:false});
 assert.deepEqual(normalizeReplayMemory({rawPages:500,retainedResolution:'bad'}),{rawPages:3,retainedResolution:'auto'});
});

test('execution history settings round-trip without affecting label units',async()=>{
 const {loadReplayChartPreferences,saveReplayChartPreferences}=require('./replayTradingDisplay');
 let stored=null;const request=async(url,options)=>{if(options?.method==='PUT')stored=JSON.parse(options.body);return {ok:true,json:async()=>({settings:stored})};};
 const history={enabled:true,mode:'custom',count:17,connect:false,quantities:true};
 assert.deepEqual((await saveReplayChartPreferences(['ticks'],{rawPages:3,retainedResolution:'auto'},request,'right',true,history)).executionHistory,history);
 assert.deepEqual((await loadReplayChartPreferences(request)).executionHistory,history);
});


test('saved confirmation preferences round trip; old or malformed records default to review',async()=>{
 const {loadReplayChartPreferences,saveReplayChartPreferences}=require('./replayTradingDisplay');
 const {defaultConfirmations,skipPracticeConfirmation}=require('./practiceConfirmationPreferences');
 let stored=null;const request=async(url,options)=>{if(options?.method==='PUT')stored=JSON.parse(options.body);return {ok:true,json:async()=>({settings:stored})};};
 const preferences={...defaultConfirmations(),market:false,cancel:false,scale:false};
 assert.deepEqual((await saveReplayChartPreferences(['currency'],{},request,'right',true,undefined,preferences)).practiceConfirmations,preferences);
 const loaded=(await loadReplayChartPreferences(request)).practiceConfirmations;
 assert.equal(skipPracticeConfirmation({kind:'place',type:'market'},loaded,false),true);
 assert.equal(skipPracticeConfirmation({kind:'place',type:'limit'},loaded,false),false);
 assert.equal(skipPracticeConfirmation({kind:'place',type:'market',positionId:5},loaded,false),true);
 assert.equal(skipPracticeConfirmation({kind:'protectedReduce'},loaded,false),true);
 assert.equal(skipPracticeConfirmation({kind:'cancel'},loaded,true),false);
 assert.equal(skipPracticeConfirmation({kind:'place',type:'market',brackets:{}},loaded,false),false);
 for(const bad of [null,{market:false},{...preferences,pending:'false'}])assert.equal(skipPracticeConfirmation({kind:'place',type:'market'},bad,false),false);
 assert.equal(skipPracticeConfirmation({kind:'place',type:'market'},loaded,undefined),false);
});


test('crosshair synchronization defaults to time, saves all three modes and ignores malformed values',async()=>{
 const {loadReplayChartPreferences,saveReplayChartPreferences}=require('./replayTradingDisplay');
 let saved={};const request=async(_url,options)=>{if(options?.method==='PUT')saved=JSON.parse(options.body);return {ok:true,json:async()=>({settings:saved})};};
 assert.equal((await loadReplayChartPreferences(request)).crosshairSync,'time');
 for(const mode of ['both','off','time']){assert.equal((await saveReplayChartPreferences(['currency'],{},request,'right',true,undefined,undefined,mode)).crosshairSync,mode);assert.equal((await loadReplayChartPreferences(request)).crosshairSync,mode);}
 saved.crosshairSync='invalid';assert.equal((await loadReplayChartPreferences(request)).crosshairSync,'time');
});

test('candle change on the phone is off until chosen, and a desktop save leaves it out',async()=>{
 const {loadReplayChartPreferences,saveReplayChartPreferences}=require('./replayTradingDisplay');
 let sent=null,stored=null;const request=async(url,options)=>{if(options?.method==='PUT'){sent=JSON.parse(options.body);stored={...stored,...sent};}return {ok:true,json:async()=>({settings:stored})};};
 assert.equal((await loadReplayChartPreferences(request)).phoneCandleChange,false);
 const save=value=>saveReplayChartPreferences(['currency'],undefined,request,'right',true,undefined,undefined,undefined,value);
 assert.equal((await save(true)).phoneCandleChange,true);
 assert.equal((await save(undefined)).phoneCandleChange,true);assert.equal('phoneCandleChange' in sent,false);
 assert.equal((await save(false)).phoneCandleChange,false);
});
