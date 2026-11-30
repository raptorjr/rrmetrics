// Shared, serializable application theme contract. Only validated hex colors
// reach CSS variables. Built-ins are immutable; custom themes contain a full palette.
const FIELDS=[
 ['bgPage','Background','bg-page'],['bgSurface','Panels','bg-surface'],['bgInput','Inputs','bg-input'],['border','Borders','border'],
 ['textPrimary','Primary text','text-primary'],['textSecondary','Secondary text','text-secondary'],['textTertiary','Subtle text','text-tertiary'],['textMuted','Muted text','text-muted'],
 ['accent','Accent','accent'],['positive','Profit / positive','positive'],['negative','Loss / negative','negative'],['info','Information','info'],['warning','Warning','warning']
];
const classic={bgPage:'#050505',bgSurface:'#111111',bgInput:'#1a1a1a',border:'#1a1a1a',textPrimary:'#ffffff',textSecondary:'#999999',textTertiary:'#6e6e6e',textMuted:'#404040',accent:'#bfff00',positive:'#10b981',negative:'#ef4444',info:'#3b82f6',warning:'#f59e0b'};
const light={bgPage:'#f5f5f5',bgSurface:'#ffffff',bgInput:'#f0f0f0',border:'#e0e0e0',textPrimary:'#1a1a1a',textSecondary:'#666666',textTertiary:'#999999',textMuted:'#cccccc',accent:'#10b981',positive:'#10b981',negative:'#ef4444',info:'#3b82f6',warning:'#f59e0b'};
const PRESETS=[
 {id:'rr-classic',name:'RR Classic',mode:'dark',colors:classic},
 {id:'midnight',name:'Midnight Blue',mode:'dark',colors:{bgPage:'#0b111c',bgSurface:'#141e2e',bgInput:'#1c2a3d',border:'#304158',textPrimary:'#e9eff8',textSecondary:'#b2c2d7',textTertiary:'#90a3be',textMuted:'#72849d',accent:'#70a9ff',positive:'#46d6a4',negative:'#ff818c',info:'#80b9ff',warning:'#f5c46b'}},
 {id:'graphite',name:'Graphite',mode:'dark',colors:{bgPage:'#111418',bgSurface:'#1b2026',bgInput:'#252c34',border:'#3b4652',textPrimary:'#edf1f5',textSecondary:'#bdc7d1',textTertiary:'#a1aebc',textMuted:'#82909e',accent:'#b2a1ff',positive:'#50d5a5',negative:'#ff8290',info:'#82b9ff',warning:'#f5c46b'}},
 {id:'ember',name:'Ember',mode:'dark',colors:{bgPage:'#17130f',bgSurface:'#241e18',bgInput:'#302820',border:'#493b30',textPrimary:'#f6eee5',textSecondary:'#d1c1b2',textTertiary:'#b5a290',textMuted:'#9a8572',accent:'#e9ae69',positive:'#72d4ae',negative:'#ff8b89',info:'#8cb9ed',warning:'#f7c96d'}},
 {id:'daylight',name:'Daylight',mode:'light',colors:{bgPage:'#f1f4f7',bgSurface:'#ffffff',bgInput:'#e8edf2',border:'#cdd7e0',textPrimary:'#172432',textSecondary:'#45576a',textTertiary:'#586b7e',textMuted:'#66788b',accent:'#245da8',positive:'#08764f',negative:'#bd3044',info:'#245da8',warning:'#925300'}},
 {id:'rr-light',name:'RR Light',mode:'light',colors:light}
];
function validHex(value){return typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value);}
function normalizeColors(value){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const colors={};for(const [key] of FIELDS){if(!validHex(value[key]))return null;colors[key]=value[key].toLowerCase();}return colors;
}
function validateAppearance(value){
 if(!value||value.version!==1||typeof value.activeId!=='string'||!Array.isArray(value.customThemes)||value.customThemes.length>40)return null;
 const ids=new Set(PRESETS.map(p=>p.id)),customThemes=[];
 for(const item of value.customThemes){
  if(!item||typeof item.id!=='string'||!/^custom:[a-z0-9-]{1,80}$/.test(item.id)||ids.has(item.id)||typeof item.name!=='string'||!item.name.trim()||item.name.trim().length>80||!['dark','light'].includes(item.mode))return null;
  const colors=normalizeColors(item.colors);if(!colors)return null;
  ids.add(item.id);customThemes.push({id:item.id,name:item.name.trim(),mode:item.mode,colors});
 }
 if(!ids.has(value.activeId))return null;
 return {version:1,activeId:value.activeId,customThemes};
}
function activeTheme(settings){return [...PRESETS,...(settings?.customThemes||[])].find(p=>p.id===settings?.activeId)||PRESETS[0];}
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const hex=channels=>'#'+channels.map(n=>Math.max(0,Math.min(255,Math.round(n))).toString(16).padStart(2,'0')).join('');
const blend=(a,b,t)=>hex(rgb(a).map((n,i)=>n*t+rgb(b)[i]*(1-t)));
function luminance(color){return rgb(color).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);}
function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
function accentText(color){return contrast(color,'#000000')>=contrast(color,'#ffffff')?'#000000':'#ffffff';}
function legacyAppearance(mode,overrides={}){
 const base=mode==='light'?PRESETS.find(p=>p.id==='rr-light'):PRESETS[0];
 const colors={...base.colors},c=overrides||{};
 if(validHex(c.accent))colors.accent=c.accent.toLowerCase();
 if(mode==='custom'){
  for(const key of ['bgPage','bgSurface','textPrimary','positive','negative'])if(validHex(c[key]))colors[key]=c[key].toLowerCase();
  if(validHex(c.bgSurface)){colors.bgInput=hex(rgb(c.bgSurface).map(x=>x+15));colors.border=hex(rgb(c.bgSurface).map(x=>x+20));}
  if(validHex(c.textPrimary)){colors.textSecondary=blend(colors.textPrimary,colors.bgPage,.6);colors.textTertiary=blend(colors.textPrimary,colors.bgPage,.43);colors.textMuted=blend(colors.textPrimary,colors.bgPage,.25);}
 }
 if(FIELDS.every(([key])=>colors[key]===base.colors[key]))return {version:1,activeId:base.id,customThemes:[]};
 return {version:1,activeId:'custom:previous',customThemes:[{id:'custom:previous',name:'My previous theme',mode:base.mode,colors}]};
}
function applyTheme(root,theme){
 const {colors,mode}=theme;
 root.setAttribute('data-theme',mode);
 root.setAttribute('data-appearance',theme.id);
 for(const [key,,variable] of FIELDS)root.style.setProperty('--'+variable,rgb(colors[key]).join(' '));
 root.style.setProperty('--accent-text',rgb(accentText(colors.accent)).join(' '));
 const legacy=theme.id==='rr-classic'?['#0a0a0a','#333333','#555555']:theme.id==='rr-light'?['#E8E8E8','#C0C0C0','#A0A0A0']:[colors.bgPage,colors.border,colors.textTertiary];
 ['--scrollbar-track','--scrollbar-thumb','--scrollbar-thumb-hover'].forEach((key,i)=>root.style.setProperty(key,legacy[i]));
}
function contrastWarnings(colors){
 const pairs=[['Primary text on panels',colors.textPrimary,colors.bgSurface],['Primary text on background',colors.textPrimary,colors.bgPage],['Secondary text on panels',colors.textSecondary,colors.bgSurface],['Profit on panels',colors.positive,colors.bgSurface],['Loss on panels',colors.negative,colors.bgSurface],['Accent on panels',colors.accent,colors.bgSurface]];
 return pairs.filter(([,a,b])=>contrast(a,b)<4.5).map(([label])=>label);
}
module.exports={FIELDS,PRESETS,validHex,validateAppearance,activeTheme,legacyAppearance,applyTheme,accentText,contrast,contrastWarnings};
