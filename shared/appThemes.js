// Shared, serializable application theme contract. Only validated hex colors
// reach CSS variables. Built-ins are immutable; custom themes contain a full palette.
const FIELDS=[
 ['bgPage','Background','bg-page'],['bgSurface','Panels','bg-surface'],['bgInput','Inputs','bg-input'],['border','Borders','border'],
 ['textPrimary','Primary text','text-primary'],['textSecondary','Secondary text','text-secondary'],['textTertiary','Subtle text','text-tertiary'],['textMuted','Muted text','text-muted'],
 ['accent','Primary accent','accent'],['accentSecondary','Secondary accent','accent-secondary'],['positive','Profit / positive','positive'],['negative','Loss / negative','negative'],['info','Information','info'],['warning','Warning','warning']
];
// RR Classic values from the upstream :root and [data-theme="light"] stylesheet.
const classic={bgPage:'#050505',bgSurface:'#111111',bgInput:'#1a1a1a',border:'#1a1a1a',textPrimary:'#ffffff',textSecondary:'#999999',textTertiary:'#6e6e6e',textMuted:'#404040',accent:'#bfff00',accentSecondary:'#3b82f6',positive:'#10b981',negative:'#ef4444',info:'#3b82f6',warning:'#f59e0b'};
const light={bgPage:'#f5f5f5',bgSurface:'#ffffff',bgInput:'#f0f0f0',border:'#e0e0e0',textPrimary:'#1a1a1a',textSecondary:'#666666',textTertiary:'#999999',textMuted:'#cccccc',accent:'#10b981',accentSecondary:'#3b82f6',positive:'#10b981',negative:'#ef4444',info:'#3b82f6',warning:'#f59e0b'};
const semantics={dark:{positive:'#65b88a',negative:'#e57373',warning:'#d4a853'},light:{positive:'#247a4c',negative:'#c03939',warning:'#946b19'}};
function palette(mode,values){
 const [bgPage,bgSurface,bgInput,border,accent,accentSecondary,textPrimary,textSecondary,textMuted]=values.map(v=>'#'+v.toLowerCase());
 return {bgPage,bgSurface,bgInput,border,accent,accentSecondary,textPrimary,textSecondary,textTertiary:textMuted,textMuted,info:accent,...semantics[mode]};
}
const PRESETS=[
 {id:'rr-classic',name:'RR Classic',palettes:{dark:classic,light}},
 {id:'nordic-slate',name:'Nordic Slate',palettes:{
  dark:palette('dark',['111820','1C2732','263440','354653','79B9AD','C9A66B','DCE5ED','98A9B7','6C8191']),
  light:palette('light',['EDF2F5','FFFFFF','E2E9EE','CBD6DE','39796E','94713D','243540','536976','72838F'])}},
 {id:'graphite',name:'Graphite Copper',palettes:{
  dark:palette('dark',['17191C','24272B','2D3035','3B3F45','C68B59','8C949E','E5E5E5','A1A5AB','777C83']),
  light:palette('light',['F0F0EE','FFFFFF','E6E6E3','D1D1CC','92592F','656D76','25272A','595E64','777C83'])}},
 {id:'midnight',name:'Midnight Blue',palettes:{
  dark:palette('dark',['0B1220','151F32','1D2A40','2C3C55','6495ED','A5B4D4','E2E8F0','94A3B8','64748B']),
  light:palette('light',['EDF2FA','FFFFFF','E1E9F5','C9D5E6','315FAD','647CA8','1A2940','506580','708099'])}},
 // TradeRaptor brand preview (owner trial 2026-12-25): the same neutrals with a
 // teal or an amber brand colour, compared in real use. Amber moves warnings to
 // a coral red so they stay distinct from the brand colour.
 {id:'traderaptor-teal',name:'TradeRaptor Teal',palettes:{
  dark:palette('dark',['0E1116','161B23','1D2430','2A323E','2DD4BF','E0A955','E7EAF0','B4BCC8','7A8494']),
  light:palette('light',['F2F5F7','FFFFFF','E8EDF1','D3DBE2','0F766E','9A6A1F','16202A','4A5868','6E7B8A'])}},
 {id:'traderaptor-amber',name:'TradeRaptor Amber',palettes:{
  dark:{...palette('dark',['0E1116','161B23','1D2430','2A323E','F5A524','5EC4B6','E7EAF0','B4BCC8','7A8494']),warning:'#f0855f'},
  light:{...palette('light',['F2F5F7','FFFFFF','E8EDF1','D3DBE2','B45309','0F766E','16202A','4A5868','6E7B8A']),warning:'#b6431f'}}}
];
function validHex(value){return typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value);}
function normalizeColors(value){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const colors={};for(const [key] of FIELDS){if(!validHex(value[key]))return null;colors[key]=value[key].toLowerCase();}return colors;
}
function selectedTheme(settings){return [...PRESETS,...(settings?.customThemes||[])].find(p=>p.id===settings?.activeId)||PRESETS[0];}
function resolveTheme(theme,mode){return {...theme,mode,colors:theme.palettes[mode]};}
function activeTheme(settings){return resolveTheme(selectedTheme(settings),settings?.mode==='light'?'light':'dark');}
function validateAppearance(value){
 if(!value||value.version!==2||!['dark','light'].includes(value.mode)||typeof value.activeId!=='string'||!Array.isArray(value.customThemes)||value.customThemes.length>40)return null;
 const ids=new Set(PRESETS.map(p=>p.id)),customThemes=[];
 for(const item of value.customThemes){
  if(!item||typeof item.id!=='string'||!/^custom:[a-z0-9-]{1,80}$/.test(item.id)||ids.has(item.id)||typeof item.name!=='string'||!item.name.trim()||item.name.trim().length>80)return null;
  const dark=normalizeColors(item.palettes?.dark),light=normalizeColors(item.palettes?.light);
  if(!dark||!light)return null;
  ids.add(item.id);customThemes.push({id:item.id,name:item.name.trim(),palettes:{dark,light}});
 }
 if(!ids.has(value.activeId))return null;
 return {version:2,activeId:value.activeId,mode:value.mode,customThemes};
}
// Upgrade v1 without altering any saved custom colors. The unedited opposite
// mode starts with a matching approved preset (Classic for unknown palettes).
function migrateAppearance(value){
 if(value?.version!==1)return validateAppearance(value);
 if(typeof value.activeId!=='string'||!Array.isArray(value.customThemes)||value.customThemes.length>40)return null;
 const mode=value.activeId==='rr-light'||value.activeId==='daylight'?'light':'dark';
 const alias={'rr-light':'rr-classic',daylight:'nordic-slate',ember:'graphite'};
 const customThemes=[];
 for(const item of value.customThemes){
  if(!item||!['dark','light'].includes(item.mode)||!item.colors)return null;
  const colors=normalizeColors({...item.colors,accentSecondary:item.colors.accentSecondary??item.colors.info});
  if(!colors)return null;
  customThemes.push({id:item.id,name:item.name,palettes:{...PRESETS[0].palettes,[item.mode]:colors}});
 }
 const current=value.customThemes.find(t=>t.id===value.activeId);
 return validateAppearance({version:2,activeId:alias[value.activeId]||value.activeId,mode:current?.mode||mode,customThemes});
}
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const hex=channels=>'#'+channels.map(n=>Math.max(0,Math.min(255,Math.round(n))).toString(16).padStart(2,'0')).join('');
const blend=(a,b,t)=>hex(rgb(a).map((n,i)=>n*t+rgb(b)[i]*(1-t)));
function luminance(color){return rgb(color).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);}
function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
function accentText(color){return contrast(color,'#000000')>=contrast(color,'#ffffff')?'#000000':'#ffffff';}
function legacyAppearance(mode,overrides={}){
 const base=resolveTheme(PRESETS[0],mode==='light'?'light':'dark');
 const colors={...base.colors},c=overrides||{};
 if(validHex(c.accent))colors.accent=c.accent.toLowerCase();
 if(mode==='custom'){
  for(const key of ['bgPage','bgSurface','textPrimary','positive','negative'])if(validHex(c[key]))colors[key]=c[key].toLowerCase();
  if(validHex(c.bgSurface)){colors.bgInput=hex(rgb(c.bgSurface).map(x=>x+15));colors.border=hex(rgb(c.bgSurface).map(x=>x+20));}
  if(validHex(c.textPrimary)){colors.textSecondary=blend(colors.textPrimary,colors.bgPage,.6);colors.textTertiary=blend(colors.textPrimary,colors.bgPage,.43);colors.textMuted=blend(colors.textPrimary,colors.bgPage,.25);}
 }
 if(FIELDS.every(([key])=>colors[key]===base.colors[key]))return {version:2,activeId:base.id,mode:base.mode,customThemes:[]};
 return {version:2,activeId:'custom:previous',mode:base.mode,customThemes:[{id:'custom:previous',name:'My previous theme',palettes:{...PRESETS[0].palettes,[base.mode]:colors}}]};
}
let appliedTheme=null;
function getAppliedTheme(){return appliedTheme||resolveTheme(PRESETS[0],'dark');}
function applyTheme(root,theme){
 appliedTheme=theme;
 const {colors,mode}=theme;
 root.setAttribute('data-theme',mode);
 root.setAttribute('data-appearance',theme.id);
 // Both palettes remain available to charts with an independent mode override.
 for(const mode of ['dark','light']){
  const colors=theme.palettes[mode];
  for(const [key,,variable] of FIELDS)root.style.setProperty('--rr-'+mode+'-'+variable,rgb(colors[key]).join(' '));
  root.style.setProperty('--rr-'+mode+'-accent-text',rgb(accentText(colors.accent)).join(' '));
 }
 for(const [key,,variable] of FIELDS)root.style.setProperty('--'+variable,rgb(colors[key]).join(' '));
 root.style.setProperty('--accent-text',rgb(accentText(colors.accent)).join(' '));
 const legacy=theme.id==='rr-classic'?(mode==='dark'?['#0a0a0a','#333333','#555555']:['#E8E8E8','#C0C0C0','#A0A0A0']):[colors.bgPage,colors.border,colors.textTertiary];
 ['--scrollbar-track','--scrollbar-thumb','--scrollbar-thumb-hover'].forEach((key,i)=>root.style.setProperty(key,legacy[i]));
 root.setAttribute('data-appearance-colors',JSON.stringify(theme.palettes));
}
function contrastWarnings(colors){
 const pairs=[['Primary text on panels',colors.textPrimary,colors.bgSurface],['Primary text on background',colors.textPrimary,colors.bgPage],['Secondary text on panels',colors.textSecondary,colors.bgSurface],['Profit on panels',colors.positive,colors.bgSurface],['Loss on panels',colors.negative,colors.bgSurface],['Accent on panels',colors.accent,colors.bgSurface]];
 return pairs.filter(([,a,b])=>contrast(a,b)<4.5).map(([label])=>label);
}
module.exports={FIELDS,PRESETS,validHex,validateAppearance,migrateAppearance,selectedTheme,resolveTheme,activeTheme,legacyAppearance,applyTheme,getAppliedTheme,accentText,contrast,contrastWarnings};
