const React=require('react');
const {useState,useEffect,useRef}=React;
const {authFetch}=require('../helper');
const {boundedRead,retryDelay,waitForRetry}=require('./recovery');
const {DEFAULT_DISPLAY,readLegacyDisplay,mirrorDisplay,validateDisplayPreferences,validDisplayField}=require('../../shared/displayPreferences');
const {setActiveDisplayPreferences}=require('./dateUtils');
const {setDeveloperTools}=require('./developerTools');
const {setStreamVerifiedSince}=require('./streamAuthority');
const URL='/api/preferences/display';
const readLocal=()=>{try{return readLegacyDisplay(localStorage);}catch{return null;}};
const initial=()=>readLocal()||{...DEFAULT_DISPLAY};
async function request(options){
 const res=await authFetch(URL+(options?.initialize?'?initialize=1':''),{...options,cache:'no-store'});
 if(!res.ok)throw Object.assign(Error('Could not access display preferences (HTTP '+res.status+').'),{status:res.status});
 const data=await res.json();
 if(data.settings===null)return null;
 const value=validateDisplayPreferences(data.settings);
 if(!value)throw Error('Invalid display preferences received.');
 return value;
}
function useDisplayPreferences(){
 const [settings,setSettings]=useState(initial),[loading,setLoading]=useState(true),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 const saving=useRef(false),mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const apply=(value,persisted)=>{
  setActiveDisplayPreferences(value);setDeveloperTools(value?.developerTools===true);setStreamVerifiedSince(value?.streamVerifiedSince??null);
  if(persisted){try{mirrorDisplay(value,localStorage);}catch{}}
  setSettings(value);
 };
 useEffect(()=>{
  const controller=new AbortController();
  let alive=true;setLoading(true);setReady(false);setError('');
  (async()=>{
   let value,failures=0;
   while(alive){
    try{
     value=await boundedRead('preferences',controller.signal,8000,signal=>request({signal}));
     break;
    }catch(e){
     const delay=retryDelay(failures++,e);
     if(!alive||delay===null)throw e;
     setActiveDisplayPreferences(initial());setLoading(false);
     setError('Shared display preferences unavailable. Using local values while reconnecting.');
     await waitForRetry(controller.signal,delay,e);
    }
   }
   if(!alive)return;
   if(value===null){
    const legacy=readLocal();
    if(legacy)value=await request({initialize:true,method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(legacy)});
   }
   if(!alive)return;
   apply(value||{...DEFAULT_DISPLAY},!!value);setReady(true);setError('');
  })().catch(()=>{if(alive){setError('Could not load shared display preferences. Using local values until you retry.');setActiveDisplayPreferences(initial());}})
  .finally(()=>{if(alive)setLoading(false);});
  return()=>{alive=false;controller.abort();};
 },[revision]);
 const save=async(key,value)=>{
  if(!ready||saving.current||!validDisplayField(key,value))return false;
  saving.current=true;setBusy(true);setError('');
  try{
   const next=await request({method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,value})});
   if(!next)throw Error('Missing preferences');
   if(mounted.current)apply(next,true);
   return true;
  }catch{if(mounted.current)setError('Could not save display preferences. Previous saved values are unchanged.');return false;}
  finally{saving.current=false;if(mounted.current)setBusy(false);}
 };
 return {settings,ready,loading,busy,error,save,retry:()=>{if(!saving.current)setRevision(v=>v+1);}};
}
module.exports=useDisplayPreferences;
