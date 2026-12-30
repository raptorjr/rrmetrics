const {useState,useEffect}=require('react');
// True once a condition has held without a break for ms. For texts about
// routine work: they appear only when it takes so long that something may be
// wrong (owner, 2026-12-30). Never use it to decide whether trading is allowed.
function useLasting(active,ms){
 const [lasting,setLasting]=useState(false);
 useEffect(()=>{
  if(!active){setLasting(false);return;}
  const timer=setTimeout(()=>setLasting(true),ms);
  return()=>clearTimeout(timer);
 },[active,ms]);
 return active&&lasting;
}
module.exports=useLasting;
