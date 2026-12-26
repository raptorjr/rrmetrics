const React=require('react');
const {useState,useEffect,useRef}=React;
const {authFetch}=require('../../helper');
const request=async(action,body={})=>{
 const r=await authFetch('/api/position-monitor/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Position messages are unavailable.');return data;
};
// The position messages and account amounts saved on the server, while shown.
function usePositionMonitor(){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),busyRef=useRef(false),mounted=useRef(true);
 const load=()=>{const started=busyRef.current;return request('status').then(d=>{if(mounted.current&&!started&&!busyRef.current){setData(d);setError('');}}).catch(e=>{if(mounted.current&&!busyRef.current)setError(e.message);});};
 useEffect(()=>{
  mounted.current=true;void load();
  const timer=setInterval(()=>{if(document.visibilityState==='visible')void load();},5000);
  return()=>{mounted.current=false;clearInterval(timer);};
 },[]);
 const save=async(s,change)=>{
  if(busyRef.current)return false;busyRef.current=true;setBusy(true);setError('');
  try{const next=await request('save',{sourceId:s.id,accounts:s.accounts,options:s.options,levels:s.levels,...change});if(mounted.current)setData(next);return true;}
  catch(e){if(mounted.current)setError(e.message);return false;}
  finally{busyRef.current=false;if(mounted.current)setBusy(false);}
 };
 return {data,error,busy,save,reload:load};
}
module.exports=usePositionMonitor;
