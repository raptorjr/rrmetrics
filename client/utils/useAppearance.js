const React=require('react');
const {useState,useEffect,useLayoutEffect,useRef,useMemo}=React;
const {authFetch}=require('../helper');
const {validateAppearance,migrateAppearance,legacyAppearance,activeTheme,applyTheme}=require('../../shared/appThemes');
const URL='/api/preferences/appearance',KEY='rr:appearance:v1';
function initial(){
 try{return migrateAppearance(JSON.parse(localStorage.getItem(KEY)))||legacyAppearance(localStorage.getItem('theme'),JSON.parse(localStorage.getItem('customColors')));}
 catch{return legacyAppearance('dark');}
}
async function request(options){
 const response=await authFetch(URL,options),data=await response.json();
 if(!response.ok)throw Error(data.error||'Theme request failed.');
 const settings=migrateAppearance(data.settings);
 if(!settings)throw Error('Invalid theme settings received.');
 return settings;
}
function useAppearance(){
 const [settings,setSettings]=useState(initial),[preview,setPreview]=useState(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[reload,setReload]=useState(0);
 const saving=useRef(false);
 const theme=useMemo(()=>preview||activeTheme(settings),[preview,settings]);
 useLayoutEffect(()=>applyTheme(document.documentElement,theme),[theme]);
 // The start screen has these before the app and the server answer.
 useEffect(()=>{if(preview)return;try{localStorage.setItem('rr:startup-colors',JSON.stringify({page:theme.colors.bgPage,text:theme.colors.textPrimary,accent:theme.colors.accent}));}catch{}},[theme,preview]);
 useEffect(()=>{
  let alive=true;setReady(false);setError('');
  request().then(value=>{if(alive){setSettings(value);setReady(true);try{localStorage.setItem(KEY,JSON.stringify(value));}catch{}}})
   .catch(err=>{if(alive)setError(err.message);});
  return()=>{alive=false;};
 },[reload]);
 const save=async value=>{
  if(!ready||saving.current)return false;
  const valid=validateAppearance(value);if(!valid){setError('Invalid theme collection.');return false;}
  saving.current=true;setBusy(true);setError('');
  try{
   const next=await request({method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(valid)});
   setSettings(next);setPreview(null);
   try{localStorage.setItem(KEY,JSON.stringify(next));}catch{}
   return true;
  }catch(err){setError(err.message);return false;}
  finally{saving.current=false;setBusy(false);}
 };
 return {settings,theme,preview,setPreview,ready,busy,error,save,retry:()=>setReload(n=>n+1)};
}
module.exports=useAppearance;
