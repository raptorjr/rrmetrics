const React=require('react');
const {useState,useRef,useEffect}=React;
const {restoreCsvFolder,rememberCsvFolder}=require('../../utils/csvFolderPermission');
const {createBrowserCsvScan}=require('../../utils/topstepBrowserFolderScan');

// Mounted with the app, independent of selected account, settings popup or
// current page. Each explicitly chosen read-only handle is device-local;
// account methods and short-lived exclusive browser leases are server-scoped.
function useTopstepBrowserImport(availability,journal,onImported,provider='topstep'){
 const profile=availability?.profile,enabled=availability?.enabled===true;
 const [view,setView]=useState({profile:null,watches:[],loading:true,error:'',local:{}});
 const state=useRef({profile:null,watches:[],handles:new Map(),scans:new Map(),local:{},revision:0});
 const gate=useRef({profile,enabled});gate.current={profile,enabled};
 const owner=useRef(null),running=useRef(false),kick=useRef(()=>{}),alive=useRef(true),mutating=useRef(false);
 const importCallback=useRef(onImported);importCallback.current=onImported;
 const current=(p=profile)=>alive.current&&gate.current.enabled&&gate.current.profile===p&&state.current.profile===p;
 const publish=(extra={})=>{
  if(!alive.current)return;
  const s=state.current;setView({profile:s.profile,watches:s.watches,local:{...s.local},loading:false,error:'',...extra});
 };
 const adopt=data=>{
  const s=state.current;
  if(data?.profile!==s.profile||!Array.isArray(data.watches))throw Error('CSV import settings changed. Reload and retry.');
  s.watches=data.watches;publish();
 };
 const local=(account,patch)=>{
  const s=state.current;
  const next={...s.local[account],...patch};
  if(next.name===s.local[account]?.name&&next.error===s.local[account]?.error)return;
  s.local={...s.local,[account]:next};publish();
 };
 const ensureHandle=async(account,p)=>{
  const s=state.current;
  if(!s.handles.has(account)){
   const handle=await restoreCsvFolder(p,account,provider).catch(()=>null);
   if(!current(p)||s!==state.current)return null;
   if(!s.handles.has(account))s.handles.set(account,handle??null);
  }
  const h=s.handles.get(account);
  if(h)local(account,{name:h.name});
  return h;
 };
 const duplicate=async(handle,account,p)=>{
  if(typeof handle.isSameEntry!=='function')return false;
  for(const watch of state.current.watches){
   if(watch.account===account||watch.mode!=='browser')continue;
   const other=await ensureHandle(watch.account,p);
   if(other&&await handle.isSameEntry(other))return true;
  }
  return false;
 };
 useEffect(()=>{
  alive.current=true;
  if(state.current.profile!==profile){
   state.current={profile,watches:[],handles:new Map(),scans:new Map(),local:{},revision:0};
   setView({profile,watches:[],loading:!!profile,error:'',local:{}});
  }
  if(!profile||!enabled)return;
  if(!owner.current){
   // Reloading the same tab should renew its own lease immediately. A closed
   // tab has at most a short lease grace before another browser can take over.
   let remembered=null;try{remembered=sessionStorage.getItem('rr-'+provider+'-browser-owner');}catch{}
   owner.current=/^[0-9a-f]{32}$/.test(remembered??'')?remembered:Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
   try{sessionStorage.setItem('rr-'+provider+'-browser-owner',owner.current);}catch{}
  }
  let disposed=false;
  const tick=async()=>{
   if(disposed||!current(profile)||running.current||mutating.current)return;
   running.current=true;
   const s=state.current,revision=s.revision;
   const valid=()=>!disposed&&current(profile)&&s===state.current&&s.revision===revision&&!mutating.current;
   try{
    const data=await journal('/folders');
    if(!valid())return;
    adopt(data);
    for(const watch of s.watches){
     if(!valid())break;
     const account=watch.account;
     if(watch.mode!=='browser'){s.scans.delete(account);continue;}
     try{
      const handle=await ensureHandle(account,profile);
      if(!valid()||!handle)continue;
      if(handle.queryPermission&&await handle.queryPermission({mode:'read'})!=='granted'){
       local(account,{error:'Folder access is no longer granted. Choose the folder again.'});continue;
      }
      if(await duplicate(handle,account,profile)){
       local(account,{error:provider==='generic'?'Choose a different folder for this account. Each automatic import requires its own dedicated folder.':'Choose a different folder for this account. Trades exports do not identify their account.'});continue;
      }
      if(!valid())break;
      const body={profile,sourceAccount:account,browserOwner:owner.current};
      const check=await journal('/folders/browser-check',body);
      if(!valid())break;
      if(!check.allowed){
       if(watch.enabled)continue; // Another tab may hold the lease; try again after expiry.
       const started=await journal('/folders/browser-start',body);
       if(!valid())break;
       adopt(started);
      }
      const scan=s.scans.get(account)??createBrowserCsvScan(provider);s.scans.set(account,scan);
      const warning=await scan.scan(handle,valid,async files=>{
       if(!valid())throw Error('Browser import paused.');
       const result=await journal('/folders/browser-ingest',{...body,files});
       if(result?.profile!==profile||result.account!==account||typeof result.imported!=='boolean')throw Error('Could not verify the CSV import.');
       if(current(profile)&&result.imported)importCallback.current();
       if(valid())adopt(result);
      });
      if(valid())local(account,{error:warning});
     }catch(e){if(valid())local(account,{error:e.message||'Could not read this folder. RR will retry.'});}
    }
   }catch(e){if(valid())publish({error:e.message||'Could not load CSV import settings.'});}
   finally{running.current=false;}
  };
  kick.current=tick;void tick();
  const timer=setInterval(tick,5000),focus=()=>{if(document.visibilityState==='visible')void tick();};
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);
  return()=>{disposed=true;state.current.revision++;state.current.scans.clear();clearInterval(timer);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);};
 },[profile,enabled]);
 useEffect(()=>()=>{alive.current=false;},[]);
 const setMode=async(account,mode)=>{
  if(!current()||mutating.current)return false;
  mutating.current=true;state.current.revision++;
  try{
   const data=await journal('/folders/mode',{profile,sourceAccount:account,mode});
   if(!current())return false;
   state.current.scans.delete(account);local(account,{error:''});adopt(data);return true;
  }finally{mutating.current=false;void kick.current();}
 };
 const choose=async account=>{
  if(!current()||mutating.current)return;
  if(typeof window.showDirectoryPicker!=='function'){local(account,{error:'This browser does not support folder selection. Select or drop CSV files on the account tile.'});return;}
  mutating.current=true;state.current.revision++;
  const s=state.current;
  try{
   const handle=await window.showDirectoryPicker({mode:'read',id:provider==='generic'?'rr-generic-csv':'rr-csv-sandbox'});
   if(!current()||s!==state.current||!s.watches.some(w=>w.account===account&&w.mode==='browser'))return;
   if(await duplicate(handle,account,profile)){local(account,{error:provider==='generic'?'Choose a different folder for this account. Each automatic import requires its own dedicated folder.':'Choose a different folder for this account. Trades exports do not identify their account.'});return;}
   s.handles.set(account,handle);s.scans.delete(account);local(account,{name:handle.name,error:''});
   try{await rememberCsvFolder(handle,profile,account,provider);}
   catch{if(current())local(account,{error:'The folder could not be remembered. Choose it again after reopening RR.'});}
  }catch(e){if(e.name!=='AbortError'&&current())local(account,{error:'Folder access was not granted. Choose another folder, or select or drop CSV files on the account tile.'});}
  finally{mutating.current=false;void kick.current();}
 };
 return {...view,adopt,setMode,choose,refresh:()=>void kick.current()};
}
module.exports=useTopstepBrowserImport;
