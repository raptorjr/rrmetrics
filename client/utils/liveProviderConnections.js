// Provider-qualified identities: account numbers can collide across connections.
const accountKey=(connectionId,accountId)=>JSON.stringify([connectionId,String(accountId)]);
function accountGroups(connections,states){
 return (connections??[]).flatMap(connection=>{
  const snapshot=states[connection.id]?.snapshot;
  const accounts=(snapshot?.accounts??[]).filter(a=>a.monitored!==false).map(a=>({...a,connectionId:connection.id,selectionKey:accountKey(connection.id,a.id)}));
  return accounts.length?[{id:connection.id,label:connection.label,accounts}]:[];
 });
}
function resolveLiveSelection(groups,remembered){
 const accounts=groups.flatMap(g=>g.accounts);
 const preferred=remembered?accountKey(remembered.connectionId,remembered.accountId):null;
 return accounts.find(a=>a.selectionKey===preferred)??accounts[0]??null;
}
module.exports={accountKey,accountGroups,resolveLiveSelection};

function isStreamingMode(mode){return mode==='websocket'||mode==='websocket-market';}
function providerStatus(state,selected){
 if(!state)return 'Disconnected';
 if(state.stale||!state.snapshot)return state.stale?'Degraded':state.status;
 if(state.mode==='rest')return state.status==='Some accounts unavailable'?'Degraded':'Connected';
 const market=selected?state.marketStream:null;
 const user=state.mode==='websocket'?state.userStream:null;
 if([market,user].some(s=>s&&/disconnected|unavailable|revoked|rate limit|failed|market data replaced|connection limit|retrying|reconnect manually|waiting for retry/i.test(s)))return 'Degraded';
 if(state.status==='Some accounts unavailable')return 'Degraded';
 if(selected&&market?.startsWith('Market closed'))return 'Market closed';
 if((selected&&!market?.startsWith('WebSocket market stream'))||(state.mode==='websocket'&&user!=='User WebSocket connected'))return 'Connecting streams';
 return 'Connected';
}
module.exports={accountKey,accountGroups,resolveLiveSelection,isStreamingMode,providerStatus};
