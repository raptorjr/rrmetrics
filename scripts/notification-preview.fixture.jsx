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
const sources=[{id:'fixture',enabled:true,monitoringEnabled:true,monitorState:'listening',subscribedContracts:[contract],contracts:[{contract_id:contract,name:'MGCZ6',tick_size:0.1},{contract_id:'CON.F.US.MNQ.H27',name:'MNQH27',tick_size:0.25},{contract_id:'CON.F.US.ZZ.H27',name:'Provider instrument',tick_size:1}]}];
window.fixtureCalls=[];
function Fixture(){
 const [alerts,setAlerts]=React.useState(initial),[open,setOpen]=React.useState(true),[mode,setMode]=React.useState(null),[loaded,setLoaded]=React.useState(true);
 window.showFixture=value=>{setMode(value);setLoaded(false);setOpen(true);};
 window.loadFixture=()=>setLoaded(true);
 // The highlight case keeps two rows, so the first one is not the answer.
 const shown=!mode?alerts:mode==='highlight'?initial:[];
 const account=mode?{busy:false,error:'',data:loaded?{sources:[{id:'fixture',available:[{id:1,name:'Practice'}],values:[],accounts:null,levels:mode==='account'?[{accountId:1,kind:'day-loss',amount:-1800}]:[]}]}:null}:null;
 // A kind change is stored as the server stores it.
 const fields=p=>!p.kind?p:p.kind==='touch'?{condition:'touch',on_close:0,direction:'above'}:{condition:'cross',on_close:1,direction:p.kind==='close-below'?'below':'above'};
 const update=(id,patch)=>setAlerts(rows=>rows.map(a=>a.id===id?{...a,...fields(patch)}:a));
 const record=(action,id,patch)=>window.fixtureCalls.push({action,id,...(patch?{patch}:{})});
 return <><button onClick={()=>setOpen(true)}>Open notifications</button>{open&&<ChartNotificationList
  context={{sourceId:'fixture',contractId:contract,timeframe:'1m',favorites:['30s','1m','5m','15m']}}
  data={mode==='highlight'&&!loaded?null:{sources,alerts:shown,liveEnabled:true,schedulerStarted:true,devices:1}} account={account} highlight={mode==='highlight'?'linked':undefined}
  onClose={()=>setOpen(false)}
  onCreate={(body,done)=>{window.fixtureCalls.push({action:'create',body});done?.();}}
  onEdit={(id,patch,done)=>{record('edit',id,patch);update(id,patch);done?.();}}
  onRemove={a=>{record('remove',a.id);setAlerts(rows=>rows.filter(x=>x.id!==a.id));}}
  onArm={id=>{record('arm',id);update(id,{status:'armed'});}}
  onPause={id=>{record('disarm',id);update(id,{status:'paused'});}}
 />}</>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
