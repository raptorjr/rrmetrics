// Phone full screen: the chart alone fills the workspace while the ticket stays
// mounted but hidden. These helpers decide what must still be said on the chart.

// An order whose result is not certain, or a position that may be unprotected.
// These stay until dismissed or resolved; ordinary refusals fade by themselves.
const UNCERTAIN=/unresolved|unverified|not verified|not confirmed|nothing confirmed|unavailable|remains open|do not repeat|check [^.]*topstepx|check (?:the )?(?:actual |remaining |current )*(?:position|protection|orders)/i;
function uncertainOrderMessage(text){return UNCERTAIN.test(String(text??''));}

// One message at a time, the most serious first.
function hiddenTicketMessage({blocked=false,busy=false,settling=false,settlingSlow=false,owned=false,otherMarket=false,error='',result='',closeAll=null,otherDevice=false,trailWarning=''}={}){
 // The lock is also held briefly while an ordinary order is being sent.
 if(blocked&&!settling&&!busy){
  const lock=owned?'New orders are locked until the last one is verified.':otherMarket?'New orders are locked. An earlier order may be unresolved, possibly in another market or account. The ticket has the details.':'New orders are locked by an unresolved order.';
  return {text:[error||result,lock].filter(Boolean).join(' '),sticky:true};
 }
 if(settling&&settlingSlow)return {text:'Waiting for the provider. Do not repeat the action.',sticky:true};
 if(error)return {text:error,sticky:uncertainOrderMessage(error)};
 if(closeAll&&closeAll.status!=='flat'&&closeAll.message)return {text:closeAll.message,sticky:true};
 if(trailWarning)return {text:trailWarning,sticky:true};
 if(otherDevice)return {text:'Another device has an active or unresolved order. New orders wait until it is finished.',sticky:true};
 return null;
}

// Short account text for the free space left of the market status.
function chartStatusInfo({available=true,paused=false,locked=false,position=null,orderCount=0,elsewhere=0}={}){
 if(!available)return {label:'Account outdated',tone:'warning'};
 const other=elsewhere>0?' +'+elsewhere:'';
 const suffix=locked?'Order locked':paused?'Paused':'';
 const tone=suffix?'warning':null;
 if(position){
  const pnl=Number.isFinite(position.unrealizedPnl)?position.unrealizedPnl:null;
  return {label:(position.direction==='long'?'Long ':'Short ')+position.quantity+other,pnl,suffix,tone};
 }
 const label=orderCount>0?orderCount+(orderCount===1?' order':' orders'):elsewhere>0?elsewhere+(elsewhere===1?' other position':' other positions'):'Flat';
 return {label:orderCount>0?label+other:label,suffix,tone};
}
module.exports={uncertainOrderMessage,hiddenTicketMessage,chartStatusInfo};
