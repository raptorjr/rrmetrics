const {test}=require('node:test');
const assert=require('node:assert/strict');
const {FIELDS,PRESETS,validateAppearance,activeTheme,legacyAppearance,applyTheme,accentText,contrast,contrastWarnings}=require('../../shared/appThemes');
test('built-in themes retain RR classic colors and all palette roles',()=>{
 assert.equal(PRESETS[0].name,'RR Classic');
 assert.equal(PRESETS[0].colors.accent,'#bfff00');
 assert.equal(PRESETS[0].colors.bgPage,'#050505');
 for(const preset of PRESETS){
  assert.equal(Object.keys(preset.colors).length,FIELDS.length);
  assert.deepEqual(activeTheme(validateAppearance({version:1,activeId:preset.id,customThemes:[]})),preset);
  assert.ok(contrast(preset.colors.accent,accentText(preset.colors.accent))>=4.5);
 }
 for(const preset of PRESETS.filter(p=>!['rr-classic','rr-light'].includes(p.id)))assert.deepEqual(contrastWarnings(preset.colors),[],preset.id);
});
test('legacy colors migrate without overwriting original theme or losing custom values',()=>{
 assert.equal(legacyAppearance('dark').activeId,'rr-classic');
 assert.equal(legacyAppearance('light').activeId,'rr-light');
 const legacy=legacyAppearance('custom',{accent:'#123ABC',bgPage:'#102030',bgSurface:'#202030',textPrimary:'#ededed',positive:'#556677'});
 const theme=activeTheme(legacy);
 assert.equal(theme.colors.accent,'#123abc');
 assert.equal(theme.colors.bgPage,'#102030');
 assert.equal(theme.colors.bgSurface,'#202030');
 assert.equal(theme.colors.bgInput,'#2f2f3f');
 assert.equal(theme.colors.positive,'#556677');
 assert.equal(legacyAppearance('light',{accent:'#123abc'}).customThemes[0].mode,'light');
 assert.deepEqual(validateAppearance(legacy),legacy);
});
test('validation rejects unknown active ids, duplicate ids, incomplete and unsafe palettes',()=>{
 const custom={...PRESETS[0],id:'custom:mine',name:'Mine',colors:{...PRESETS[0].colors}};
 const settings={version:1,activeId:custom.id,customThemes:[custom]};
 assert.deepEqual(validateAppearance(settings),settings);
 for(const invalid of [{...settings,activeId:'missing'},{...settings,customThemes:[custom,custom]},{...settings,customThemes:[{...custom,id:'rr-classic'}]},{...settings,customThemes:[{...custom,mode:'other'}]},{...settings,customThemes:[{...custom,colors:{accent:'#ffffff'}}]},{...settings,customThemes:[{...custom,colors:{...custom.colors,accent:'url(evil)'}}]}])assert.equal(validateAppearance(invalid),null);
});
test('theme changes replace all color variables and preserve light/dark compatibility',()=>{
 const attributes={},variables={};const root={setAttribute:(k,v)=>attributes[k]=v,style:{setProperty:(k,v)=>variables[k]=v}};
 applyTheme(root,PRESETS[1]);
 assert.equal(attributes['data-theme'],'dark');assert.equal(variables['--accent'],'112 169 255');
 applyTheme(root,PRESETS[4]);
 assert.equal(attributes['data-theme'],'light');assert.equal(attributes['data-appearance'],'daylight');assert.equal(variables['--accent'],'36 93 168');
 applyTheme(root,PRESETS[0]);
 assert.equal(variables['--accent'],'191 255 0');assert.equal(variables['--bg-page'],'5 5 5');assert.equal(variables['--scrollbar-track'],'#0a0a0a');
 assert.ok(contrastWarnings({...PRESETS[0].colors,textPrimary:PRESETS[0].colors.bgSurface}).length);
});
