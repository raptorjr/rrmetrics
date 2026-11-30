const React=require('react');
const {useEffect,useState}=React;
const {AppModal,useConfirm}=require('../shared/AppModal');
const InfoTooltip=require('../shared/InfoTooltip');
const {PRESETS,FIELDS,selectedTheme,resolveTheme,accentText,contrastWarnings}=require('../../../shared/appThemes');
const button='rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary hover:border-accent disabled:opacity-40';
const primary='rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-text disabled:opacity-40';
function Swatch({theme}){
 const c=theme.colors;
 return <div aria-hidden="true" className="flex items-center gap-1 rounded-md p-1.5" style={{background:c.bgPage,color:c.textPrimary,border:'1px solid '+c.border}}>
  <span className="h-6 w-6 rounded" style={{background:c.bgSurface,border:'1px solid '+c.border}}/>
  <span className="rounded px-2 py-1 text-[10px] font-semibold" style={{background:c.accent,color:accentText(c.accent)}}>Aa</span>
  <span className="ml-auto text-xs font-medium" style={{color:c.positive}}>+</span><span className="text-xs font-medium" style={{color:c.negative}}>−</span>
 </div>;
}
function ThemeSettings({appearance}){
 const {settings,ready,busy,error,save,setPreview,retry}=appearance;
 const [draft,setDraft]=useState(null),[editing,setEditing]=useState(false);
 const confirmThemeDeletion=useConfirm();
 const current=selectedTheme(settings);
 const [editMode,setEditMode]=useState(settings.mode);
 const colors=draft?.palettes[editMode];
 useEffect(()=>()=>setPreview(null),[setPreview]);
 const changeDraft=(next,mode=editMode)=>{setDraft(next);setPreview(resolveTheme(next,mode));};
 const close=()=>{if(busy)return;setDraft(null);setPreview(null);};
 const open=(theme,edit=false)=>{
  if(!edit&&settings.customThemes.length>=40)return;
  setEditing(edit);setEditMode(settings.mode);
  changeDraft({...theme,id:edit?theme.id:'custom:'+Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join(''),name:edit?theme.name:(theme.name.slice(0,75)+' copy'),palettes:{dark:{...theme.palettes.dark},light:{...theme.palettes.light}}},settings.mode);
 };
 const commit=async()=>{
  if(!draft||!draft.name.trim())return;
  const item={...draft,name:draft.name.trim()};
  const next=editing?settings.customThemes.map(t=>t.id===item.id?item:t):[...settings.customThemes,item];
  if(await save({...settings,activeId:item.id,customThemes:next})){setDraft(null);setPreview(null);}
 };
 const remove=async theme=>{
  if(!theme.id.startsWith('custom:')||!settings.customThemes.some(t=>t.id===theme.id))return;
  if(!await confirmThemeDeletion({title:'Delete theme?',message:'Delete “'+theme.name+'”? Other themes and trading data are unaffected.',confirmLabel:'Delete',danger:true}))return;
  await save({...settings,activeId:settings.activeId===theme.id?'rr-classic':settings.activeId,customThemes:settings.customThemes.filter(t=>t.id!==theme.id)});
 };
 const select=theme=>{if(ready&&!busy&&settings.activeId!==theme.id)void save({...settings,activeId:theme.id});};
 const tile=theme=><div key={theme.id} className={'rounded-lg border p-2 space-y-2 '+(settings.activeId===theme.id?'border-accent':'border-border')}>
   <button type="button" aria-pressed={settings.activeId===theme.id} disabled={!ready||busy} onClick={()=>select(theme)} className="w-full text-left space-y-2 disabled:opacity-50">
     <Swatch theme={resolveTheme(theme,settings.mode)}/><div className="flex items-center justify-between gap-1"><span className="text-sm font-medium break-words">{theme.name}</span>{settings.activeId===theme.id&&<span className="text-xs text-accent">Active</span>}</div>
   </button>
   <div className="flex items-center flex-wrap gap-2">
    {theme.id.startsWith('custom:')&&<button type="button" disabled={!ready||busy} onClick={()=>open(theme,true)} className="text-xs text-accent disabled:opacity-40">Edit</button>}
    <button type="button" disabled={!ready||busy||settings.customThemes.length>=40} onClick={()=>open(theme)} className="text-xs text-text-secondary hover:text-text-primary disabled:opacity-40">Duplicate</button>
    {theme.id.startsWith('custom:')&&<button type="button" disabled={!ready||busy} onClick={()=>remove(theme)} className="ml-auto text-xs text-negative hover:underline disabled:opacity-40">Delete</button>}
   </div>
 </div>;
 return <div className="space-y-4">
  <div className="flex items-center justify-between gap-3"><div className="flex items-center gap-2"><h3 className="font-semibold text-text-primary">Appearance</h3><InfoTooltip text="Choose a built-in theme or duplicate one to create your own. The active theme and your saved themes follow your profile across devices. Changes in the editor preview immediately, but are only saved when you choose Save theme."/></div>
    <button className={primary} type="button" disabled={!ready||busy||settings.customThemes.length>=40} onClick={()=>open(current)}>+ Create theme</button>
  </div>
  <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">Appearance mode</span><div role="group" aria-label="Appearance mode" className="flex gap-1 rounded-lg bg-bg-input p-1">{['light','dark'].map(mode=><button key={mode} type="button" disabled={!ready||busy} aria-pressed={settings.mode===mode} onClick={()=>void save({...settings,mode})} className={'rounded-md px-4 py-2 text-sm '+(settings.mode===mode?'bg-accent text-accent-text':'text-text-secondary')}>{mode==='dark'?'Dark':'Light'}</button>)}</div></div>
  {!ready&&!error&&<p role="status" className="text-xs text-text-secondary">Loading themes…</p>}
  {busy&&!draft&&<p role="status" className="text-xs text-text-secondary">Saving theme…</p>}
  {error&&!draft&&<p role="alert" className="text-xs text-negative">{error} {!ready&&<button type="button" className="underline" onClick={retry}>Retry</button>}</p>}
  <div><h4 className="text-xs font-medium text-text-secondary mb-2">Built-in themes</h4><div className="grid gap-2 grid-cols-2 lg:grid-cols-3">{PRESETS.map(tile)}</div></div>
  {settings.customThemes.length>0&&<div><h4 className="text-xs font-medium text-text-secondary mb-2">My themes</h4><div className="grid gap-2 grid-cols-2 lg:grid-cols-3">{settings.customThemes.map(tile)}</div></div>}
  {draft&&<AppModal title={editing?'Edit theme':'Create theme'} wide busy={busy} onCancel={close}>
   <div className="space-y-4">
    <label className="block text-sm">Theme name<input maxLength={80} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} className="mt-1 w-full rounded-lg border border-border bg-bg-input px-3 py-2" disabled={busy}/></label>
    <div><div className="flex items-center gap-2 mb-1"><span className="text-sm">Edit palette</span><InfoTooltip text="Each theme has independent light and dark colors. Choose the palette to edit and preview. Saving retains both palettes and your selected appearance mode."/></div><div role="group" aria-label="Edit palette" className="flex gap-1 rounded-lg bg-bg-input p-1">{['dark','light'].map(mode=><button type="button" key={mode} disabled={busy} aria-pressed={editMode===mode} onClick={()=>{setEditMode(mode);changeDraft(draft,mode);}} className={'flex-1 rounded-md py-2 text-sm '+(editMode===mode?'bg-accent text-accent-text':'text-text-secondary')}>{mode==='dark'?'Dark':'Light'}</button>)}</div></div>
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{FIELDS.map(([key,label])=><label key={key} className="flex items-center gap-2 min-w-0"><input type="color" disabled={busy} value={colors[key]} onChange={e=>changeDraft({...draft,palettes:{...draft.palettes,[editMode]:{...colors,[key]:e.target.value}}})} className="h-9 w-9 shrink-0 rounded border border-border bg-transparent p-0.5 cursor-pointer"/><span className="min-w-0"><span className="block text-xs">{label}</span><span className="block text-[10px] text-text-secondary tabular-nums">{colors[key]}</span></span></label>)}</div>
    <Swatch theme={resolveTheme(draft,editMode)}/>
    {contrastWarnings(colors).length>0&&<p className="text-xs text-warning" role="status">Low contrast (below 4.5:1): {contrastWarnings(colors).join(', ')}.</p>}
    {error&&<p role="alert" className="text-xs text-negative">{error}</p>}
    <div className="flex justify-end gap-2"><button type="button" disabled={busy} className={button} onClick={close}>Cancel</button><button type="button" disabled={busy||!draft.name.trim()} className={primary} onClick={commit}>{busy?'Saving…':'Save theme'}</button></div>
   </div>
  </AppModal>}
 </div>;
}
module.exports=ThemeSettings;
