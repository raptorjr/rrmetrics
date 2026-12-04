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
