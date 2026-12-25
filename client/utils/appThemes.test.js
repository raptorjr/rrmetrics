const {test}=require('node:test');
const assert=require('node:assert/strict');
const {FIELDS,PRESETS,validateAppearance,migrateAppearance,activeTheme,resolveTheme,legacyAppearance,applyTheme,accentText,contrast,contrastWarnings}=require('../../shared/appThemes');
const settings=(activeId='rr-classic',mode='dark',customThemes=[])=>({version:2,activeId,mode,customThemes});
test('approved theme palettes retain supplied colors and original RR values',()=>{
 const keys=['bgPage','bgSurface','bgInput','border','accent','accentSecondary','textPrimary','textSecondary','textMuted'];
 const expected={
  'nordic-slate':{dark:'111820 1C2732 263440 354653 79B9AD C9A66B DCE5ED 98A9B7 6C8191',light:'EDF2F5 FFFFFF E2E9EE CBD6DE 39796E 94713D 243540 536976 72838F'},
  graphite:{dark:'17191C 24272B 2D3035 3B3F45 C68B59 8C949E E5E5E5 A1A5AB 777C83',light:'F0F0EE FFFFFF E6E6E3 D1D1CC 92592F 656D76 25272A 595E64 777C83'},
  midnight:{dark:'0B1220 151F32 1D2A40 2C3C55 6495ED A5B4D4 E2E8F0 94A3B8 64748B',light:'EDF2FA FFFFFF E1E9F5 C9D5E6 315FAD 647CA8 1A2940 506580 708099'}
 };
 assert.equal(PRESETS.length,6);assert.equal(PRESETS[0].name,'RR Classic');
 assert.equal(PRESETS[0].palettes.dark.accent,'#bfff00');assert.equal(PRESETS[0].palettes.dark.bgPage,'#050505');
 assert.equal(PRESETS[0].palettes.light.accent,'#10b981');assert.equal(PRESETS[0].palettes.light.bgPage,'#f5f5f5');
 for(const preset of PRESETS)for(const mode of ['dark','light']){
  const colors=preset.palettes[mode];
  assert.equal(Object.keys(colors).length,FIELDS.length);
  assert.deepEqual(activeTheme(validateAppearance(settings(preset.id,mode))),resolveTheme(preset,mode));
  assert.ok(contrast(colors.accent,accentText(colors.accent))>=4.5);
  if(expected[preset.id]){
   assert.deepEqual(keys.map(k=>colors[k]),expected[preset.id][mode].split(' ').map(v=>'#'+v.toLowerCase()));
   assert.deepEqual([colors.positive,colors.negative,colors.warning],mode==='dark'?['#65b88a','#e57373','#d4a853']:['#247a4c','#c03939','#946b19']);
  }
 }
});
test('legacy colors migrate without overwriting original theme or losing custom values',()=>{
 assert.equal(legacyAppearance('dark').activeId,'rr-classic');
 assert.equal(legacyAppearance('light').activeId,'rr-classic');
 assert.equal(legacyAppearance('light').mode,'light');
 const legacy=legacyAppearance('custom',{accent:'#123ABC',bgPage:'#102030',bgSurface:'#202030',textPrimary:'#ededed',positive:'#556677'});
 const theme=activeTheme(legacy);
 assert.equal(theme.colors.accent,'#123abc');assert.equal(theme.colors.bgPage,'#102030');assert.equal(theme.colors.bgInput,'#2f2f3f');
 assert.equal(theme.colors.positive,'#556677');assert.deepEqual(theme.palettes.light,PRESETS[0].palettes.light);
 assert.equal(legacyAppearance('light',{accent:'#123abc'}).mode,'light');
 assert.deepEqual(validateAppearance(legacy),legacy);
});
test('v1 custom themes retain their original mode and all colors while gaining an opposite palette',()=>{
 const colors={...PRESETS[0].palettes.light,accent:'#123abc'};delete colors.accentSecondary;
 const old={version:1,activeId:'custom:mine',customThemes:[{id:'custom:mine',name:'Mine',mode:'light',colors}]};
 const migrated=migrateAppearance(old);
 assert.equal(migrated.mode,'light');assert.equal(migrated.activeId,'custom:mine');
 assert.deepEqual(migrated.customThemes[0].palettes.light,{...colors,accentSecondary:colors.info});
 assert.deepEqual(migrated.customThemes[0].palettes.dark,PRESETS[0].palettes.dark);
 assert.deepEqual(migrateAppearance({version:1,activeId:'rr-light',customThemes:[]}),settings('rr-classic','light'));
 assert.deepEqual(migrateAppearance({version:1,activeId:'daylight',customThemes:[]}),settings('nordic-slate','light'));
 assert.deepEqual(migrateAppearance(migrated),migrated);
});
test('validation rejects unknown active ids, duplicate ids, incomplete and unsafe palettes',()=>{
 const custom={...PRESETS[0],id:'custom:mine',name:'Mine'};
 const valid=settings(custom.id,'dark',[custom]);
 assert.deepEqual(validateAppearance(valid),valid);
 for(const invalid of [{...valid,activeId:'missing'},{...valid,mode:'other'},{...valid,customThemes:[custom,custom]},{...valid,customThemes:[{...custom,id:'rr-classic'}]},{...valid,customThemes:[{...custom,palettes:{dark:custom.palettes.dark}}]},{...valid,customThemes:[{...custom,palettes:{...custom.palettes,dark:{...custom.palettes.dark,accent:'url(evil)'}}}]}])assert.equal(validateAppearance(invalid),null);
});
test('mode changes preserve theme identity and replace all CSS variables',()=>{
 const attributes={},variables={};const root={setAttribute:(k,v)=>attributes[k]=v,style:{setProperty:(k,v)=>variables[k]=v}};
 applyTheme(root,activeTheme(settings('graphite','dark')));
 assert.equal(attributes['data-theme'],'dark');assert.equal(variables['--accent'],'198 139 89');
 applyTheme(root,activeTheme(settings('graphite','light')));
 assert.equal(attributes['data-theme'],'light');assert.equal(attributes['data-appearance'],'graphite');assert.equal(variables['--accent'],'146 89 47');
 assert.equal(variables['--rr-dark-accent'],'198 139 89');assert.equal(variables['--rr-light-accent'],'146 89 47');
 applyTheme(root,activeTheme(settings()));
 assert.equal(variables['--accent'],'191 255 0');assert.equal(variables['--bg-page'],'5 5 5');assert.equal(variables['--scrollbar-track'],'#0a0a0a');
 assert.ok(contrastWarnings({...PRESETS[0].palettes.dark,textPrimary:PRESETS[0].palettes.dark.bgSurface}).length);
});
test('TradeRaptor preview themes share neutrals, keep P/L semantics and keep warnings apart from the brand colour',()=>{
 const teal=PRESETS.find(p=>p.id==='traderaptor-teal'),amber=PRESETS.find(p=>p.id==='traderaptor-amber');
 assert.ok(teal&&amber);
 for(const mode of ['dark','light']){
  const t=teal.palettes[mode],a=amber.palettes[mode];
  for(const key of ['bgPage','bgSurface','bgInput','border','textPrimary','textSecondary','textMuted','positive','negative'])assert.equal(t[key],a[key]);
  assert.deepEqual([t.positive,t.negative],mode==='dark'?['#65b88a','#e57373']:['#247a4c','#c03939']);
  assert.notEqual(t.accent,a.accent);
  assert.notEqual(a.warning,t.warning);
  for(const colors of [t,a]){
   assert.equal(Object.keys(colors).length,FIELDS.length);
   assert.deepEqual(contrastWarnings(colors),[]);
   assert.ok(contrast(colors.accent,accentText(colors.accent))>=4.5);
  }
 }
 assert.equal(teal.palettes.dark.accent,'#2dd4bf');assert.equal(amber.palettes.dark.accent,'#f5a524');
 assert.equal(amber.palettes.dark.warning,'#f0855f');assert.equal(amber.palettes.light.warning,'#b6431f');
});
