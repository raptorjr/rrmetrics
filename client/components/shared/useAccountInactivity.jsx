const React=require('react');
const {useState,useEffect,useRef}=React;
const {authFetch}=require('../../helper');
// Inactivity alerts saved on the server, while Alerts is open.
function useAccountInactivity(){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),busyRef=useRef(false),mounted=useRef(true);
 const load=async()=>{
  try{const r=await authFetch('/api/account-inactivity'),v=await r.json();if(!r.ok)throw Error(v.error||'Inactivity alerts are unavailable.');if(mounted.current&&!busyRef.current){setData(v.accounts);setError('');}}
  catch(e){if(mounted.current&&!busyRef.current)setError(e.message);}
 };
 useEffect(()=>{
  mounted.current=true;void load();
  const timer=setInterval(()=>{if(document.visibilityState==='visible')void load();},60000);
  return()=>{mounted.current=false;clearInterval(timer);};
 },[]);
 const save=async change=>{
  if(busyRef.current)return false;busyRef.current=true;setBusy(true);setError('');
  try{
   const r=await authFetch('/api/account-inactivity',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(change)}),v=await r.json();
   if(!r.ok)throw Error(v.error||'Could not save the inactivity alert.');
   if(mounted.current)setData(v.accounts);return true;
  }catch(e){if(mounted.current)setError(e.message);return false;}
  finally{busyRef.current=false;if(mounted.current)setBusy(false);}
 };
 return {data,error,busy,save};
}
module.exports=useAccountInactivity;
