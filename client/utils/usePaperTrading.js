const React=require('react');
const {useState,useRef,useEffect}=React;
const {useConfirm}=require('../components/shared/AppModal');
const {MARKET_DRAFT,afterTicketSubmission}=require('./orderTicketDraft');
const {seedReplayOrderPrice,replayBreakevenPrice,canMoveToBreakeven,replayOrderMenu,snapReplayPrice,calculateTradePnl,calculateTradeStats}=require('./backtestingReplay');
const {FRESH_MS,validSpec,freshTrade,checkPaperStream,createPaperSession,pausePaper,resumePaper,submitPaperOrder,cancelPaperOrder,modifyPaperOrder,modifyPaperLevels,advancePaperTrade}=require('./paperExecution');
const formatPrice=(value,decimals)=>Number(value).toLocaleString(undefined,{minimumFractionDigits:decimals,maximumFractionDigits:decimals});
function usePaperTrading(leaveGuard){
 const askConfirm=useConfirm(),stateRef=useRef(null),tickRef=useRef(null),connectedRef=useRef(false);
 const [state,setState]=useState(null),[error,setError]=useState('');
 const timingRef=useRef({fresh:0,ahead:0,late:0,invalid:0,outOfOrder:0,lastOffsetMs:null,minOffsetMs:null,maxOffsetMs:null});
 const [quantity,setQuantity]=useState(1),[quantityPresets,setQuantityPresets]=useState([1,2,3,5,10]),[editingPresets,setEditingPresets]=useState(false),[presetDraft,setPresetDraft]=useState(['1','2','3','5','10']),[orderType,setOrderType]=useState('market'),[orderPrice,setOrderPrice]=useState('');
 const previousTicket=useRef(MARKET_DRAFT);
 const commit=next=>{if(next!==stateRef.current){stateRef.current=next;setState(next);}};
 const pause=reason=>commit(pausePaper(stateRef.current,reason));
 const disconnect=()=>{connectedRef.current=false;tickRef.current=null;timingRef.current={fresh:0,ahead:0,late:0,invalid:0,outOfOrder:0,lastOffsetMs:null,minOffsetMs:null,maxOffsetMs:null};pause('Market connection interrupted.');};
 const onStatus=status=>{connectedRef.current=status==='Connected';if(!connectedRef.current)pause('Market data unavailable: '+status);};
 const onTrade=t=>{
  const now=Date.now(),previous=tickRef.current;
  if(document.visibilityState!=='visible'){pause('Browser was hidden.');return;}
  const result=checkPaperStream(stateRef.current,previous,t,now);
  const timing=timingRef.current;timing[result.reason]++;
  if(Number.isFinite(t.ms)&&Number.isFinite(t.receivedAt)){
   const offset=t.receivedAt-t.ms;
   timing.lastOffsetMs=offset;timing.minOffsetMs=Math.min(timing.minOffsetMs??offset,offset);timing.maxOffsetMs=Math.max(timing.maxOffsetMs??offset,offset);
  }
  commit(result.state);
  if(!result.accepted)return;
  tickRef.current=t;
  if(connectedRef.current)commit(advancePaperTrade(stateRef.current,t,now));
 };
 useEffect(()=>{
  const hide=()=>{if(document.visibilityState!=='visible'){tickRef.current=null;pause('Browser was hidden.');}};
  document.addEventListener('visibilitychange',hide);
  const timer=setInterval(()=>{
   if(!stateRef.current||!connectedRef.current)return;
   const last=tickRef.current,now=Date.now();
   if(!last||now-last.receivedAt>=FRESH_MS||now<last.receivedAt)pause('No eligible market trades for 15 seconds or device clock changed.');
  },500);
  const warn=e=>{if(stateRef.current){e.preventDefault();e.returnValue='';}};
  window.addEventListener('beforeunload',warn);
  const guard=async()=>!stateRef.current||await askConfirm({title:'Leave temporary Paper Trading?',message:'Leaving Live discards this temporary paper session, including simulated orders, positions and trade results. Export the session first if you want to keep a copy.',confirmLabel:'Discard and leave'});
  if(leaveGuard)leaveGuard.current=guard;
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',hide);window.removeEventListener('beforeunload',warn);if(leaveGuard?.current===guard)leaveGuard.current=null;};
 },[leaveGuard,askConfirm]);
 const start=(contractId,spec)=>{
  if(stateRef.current)return;
  if(!validSpec(spec)||!connectedRef.current||!freshTrade(tickRef.current,Date.now())||tickRef.current.contractId!==contractId){setError('Wait for a fresh trade and valid contract specification.');return;}
  setError('');previousTicket.current=MARKET_DRAFT;setOrderType('market');setOrderPrice('');commit(createPaperSession(contractId,spec));
 };
 const reset=async()=>{
  const existing=stateRef.current;if(!existing)return;
  if(await askConfirm({title:'End temporary paper session?',message:'All simulated orders, positions and results will be discarded. No broker orders exist.',confirmLabel:'Discard session'})){if(stateRef.current===existing||stateRef.current?.contractId===existing.contractId){commit(null);setError('');}}
 };
 const available=()=>connectedRef.current&&document.visibilityState==='visible'&&freshTrade(tickRef.current,Date.now())&&(!stateRef.current||tickRef.current.contractId===stateRef.current.contractId);
 const apply=result=>{if(result.error){setError(result.error);return false;}setError('');commit(result.state);return true;};
 const resume=()=>{if(!available()){setError('Wait for fresh trades on the original contract.');return;}apply(resumePaper(stateRef.current,tickRef.current,Date.now()));};
 const ready=!!state&&!state.pausedReason&&available();
 const currentPrice=tickRef.current?.contractId===state?.contractId?tickRef.current?.price??0:0;
 const spec=state?.spec;
 const openPosition=(direction,options={})=>{
  if(!available()){setError('Fresh uninterrupted trades required.');return;}
  const draft={direction,type:options.type??orderType,quantity:Number(options.quantity??quantity),price:options.price??orderPrice};
  if(apply(submitPaperOrder(stateRef.current,draft,tickRef.current,Date.now()))){
   const restore=afterTicketSubmission({options,type:draft.type,previous:previousTicket.current});
   if(restore){setOrderType(restore.type);setOrderPrice(restore.price);previousTicket.current=MARKET_DRAFT;}
  }
 };
 const cancelPendingOrder=id=>{commit(cancelPaperOrder(stateRef.current,id));setError('');};
 const applyPositionLevels=(id,changes)=>{if(!available())return setError('Fresh uninterrupted trades required.');apply(modifyPaperLevels(stateRef.current,id,changes,tickRef.current,Date.now()));};
 const closeFromChart=id=>{const p=stateRef.current?.position;if(p?.id===id)openPosition(p.direction==='long'?'short':'long',{type:'market',quantity:p.quantity});};
 const moveToBreakeven=()=>{const p=stateRef.current?.position,t=tickRef.current;if(p&&canMoveToBreakeven(p,t?.price,stateRef.current.spec))applyPositionLevels(p.id,{stopPrice:replayBreakevenPrice(p,stateRef.current.spec)});};
 const modifyPendingOrder=({orderId,newPrice})=>{if(!available())return setError('Fresh uninterrupted trades required.');apply(modifyPaperOrder(stateRef.current,orderId,newPrice,tickRef.current,Date.now()));};
 const chartMenuItems=context=>{
  const s=stateRef.current,t=tickRef.current;if(!s||s.pausedReason||!available()||context.price==null)return [];
  const price=snapReplayPrice(context.price,s.spec);if(!Number.isFinite(price)||price<=0)return [];
  const p=s.position,pending=s.pendingOrder,items=[];
  if(p){
   if(price!==t.price){const stop=p.direction==='long'?price<t.price:price>t.price,field=stop?'stopPrice':'targetPrice';items.push({label:(p[field]==null?'Set ':'Move ')+(stop?'Stop loss':'Take profit')+' @ '+formatPrice(price,s.spec.decimals),onSelect:()=>applyPositionLevels(p.id,{[field]:price})});}
   if(canMoveToBreakeven(p,t.price,s.spec))items.push({label:'Move stop to BE',onSelect:moveToBreakeven});
   if(!pending)items.push({label:'Close position at market',onSelect:()=>closeFromChart(p.id)});
  }
  if(pending)items.push({label:'Cancel pending order',onSelect:()=>cancelPendingOrder(pending.id)});
  // An open position does not prevent valid scale-in/out orders.
  // Never show new orders while another is working, and reject a menu
  // selection if its session/order state changed since the menu opened.
  if(!pending)items.push(...replayOrderMenu(price,t.price,quantityPresets,quantity,v=>formatPrice(v,s.spec.decimals),order=>{
   if(stateRef.current===s)openPosition(order.direction,order);
   else setError('Trading state changed. Reopen the chart menu.');
  },{spec:s.spec,position:p}));
  return items;
 };
 const savePresets=()=>{const values=presetDraft.map(Number);if(values.some(v=>!Number.isInteger(v)||v<1||v>100)){setError('Each preset must be a whole number from 1 to 100.');return;}setQuantityPresets(values);setQuantity(values[0]);setEditingPresets(false);setError('');};
 const exportSession=()=>{
  const s=stateRef.current;if(!s)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,mode:s.contractId.startsWith('RR-DEMO:')?'offline-demo-paper':'temporary-paper',...s},null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download=s.contractId.startsWith('RR-DEMO:')?'rr-demo-paper-session.json':'rr-paper-session.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 const stats=calculateTradeStats(state?.trades||[]),position=state?.position||null,pendingOrder=state?.pendingOrder||null;
 const unrealizedPnl=position&&currentPrice>0?calculateTradePnl(position,currentPrice,spec.pointValue):0,realizedOpenPnl=position?.realizedPnl??0;
 return {state,ready,available,error,timingReport:()=>({...timingRef.current,lastEligibleAgeMs:tickRef.current?Date.now()-tickRef.current.receivedAt:null}),start,reset,resume,exportSession,disconnect,onStatus,onTrade,onIntegrityIssue:()=>pause('Rejected market trade message; execution suspended.'),chartMenuItems,modifyPendingOrder,cancelPendingOrder,applyPositionLevels,closeFromChart,stats,realized:stats.netPnl+realizedOpenPnl,unrealizedPnl,currentPrice,
  ticket:{stableMarketPending:true,orderType,orderPrice,spec,pendingOrder,position,quantity,quantityPresets,editingPresets,presetDraft,currentPrice,historicalLoading:!ready,unrealizedPnl,realizedOpenPnl,error:error||state?.executionError,message:state?.message,changeOrderType:type=>{if(type===orderType)return;previousTicket.current={type:orderType,price:orderPrice};setOrderType(type);setOrderPrice(seedReplayOrderPrice(type,tickRef.current?.price,spec));setError('');},setOrderPrice,setError,resetOrderPrice:()=>setOrderPrice(seedReplayOrderPrice(orderType,tickRef.current?.price,spec)),adjustQuantity:delta=>setQuantity(v=>Math.max(1,Math.min(100,v+delta))),setQuantity,setPresetDraft,setEditingPresets,savePresets,openPosition,cancelPendingOrder,closeFromChart,moveToBreakeven,blocked:()=>!ready,closeDisabled:!ready||!!pendingOrder}
 };
}
module.exports=usePaperTrading;
