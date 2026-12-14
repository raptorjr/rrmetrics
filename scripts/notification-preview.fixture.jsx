// Test-only host for the actual notification list. No provider or server.
const React=require('react');
const {createRoot}=require('react-dom/client');
const ChartNotificationList=require('../client/components/shared/ChartNotificationList');
require('../client/styles/globals.css');
const contract='CON.F.US.MGC.Z6';
const initial=[
 {id:'manual',source_id:'fixture',contract_id:contract,level:4000,status:'armed',condition:'touch',timeframe:'1m'},
 {id:'linked',source_id:'fixture',contract_id:contract,level:4001,status:'armed',condition:'touch',timeframe:'5m',attached_drawing_id:'fixture-line'},
];
const sources=[{id:'fixture',enabled:true,monitoringEnabled:true,monitorState:'listening',subscribedContracts:[contract],contracts:[{contract_id:contract,name:'Synthetic MGC',tick_size:0.1}]}];
window.fixtureCalls=[];
function Fixture(){
 const [alerts,setAlerts]=React.useState(initial),[open,setOpen]=React.useState(true);
 const update=(id,patch)=>setAlerts(rows=>rows.map(a=>a.id===id?{...a,...patch}:a));
 const record=(action,id,patch)=>window.fixtureCalls.push({action,id,...(patch?{patch}:{})});
 return <><button onClick={()=>setOpen(true)}>Open notifications</button>{open&&<ChartNotificationList
  context={{sourceId:'fixture',contractId:contract,timeframe:'1m',favorites:['1m','5m','15m']}}
  data={{sources,alerts,liveEnabled:true,schedulerStarted:true,devices:1}}
  onClose={()=>setOpen(false)}
  onEdit={(id,patch,done)=>{record('edit',id,patch);update(id,patch);done?.();}}
  onRemove={a=>{record('remove',a.id);setAlerts(rows=>rows.filter(x=>x.id!==a.id));}}
  onArm={id=>{record('arm',id);update(id,{status:'armed'});}}
  onPause={id=>{record('disarm',id);update(id,{status:'paused'});}}
 />}</>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
