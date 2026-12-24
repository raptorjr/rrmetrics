const React=require('react');
// Browser full screen for a whole desktop trading workspace, never one chart.
function useWorkspaceFullscreen(ref,visible){
 const [active,setActive]=React.useState(false);
 React.useEffect(()=>{
  const update=()=>setActive(!!ref.current&&document.fullscreenElement===ref.current);
  document.addEventListener('fullscreenchange',update);
  return()=>document.removeEventListener('fullscreenchange',update);
 },[ref]);
 React.useEffect(()=>{if(!visible&&ref.current&&document.fullscreenElement===ref.current)void document.exitFullscreen().catch(()=>{});},[visible,ref]);
 const toggle=()=>{
  const request=document.fullscreenElement===ref.current?document.exitFullscreen():ref.current?.requestFullscreen();
  void request?.catch(()=>{});
 };
 return {available:typeof document!=='undefined'&&document.fullscreenEnabled===true,active,toggle};
}
module.exports=useWorkspaceFullscreen;
