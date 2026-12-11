const {NO_ACCOUNTS,getTradeAccountKey}=require('./accountIdentity');
const replayKey=id=>'replay::'+id;
const emptyReplay=()=>({accounts:[],trades:[],practicePeriods:[]});
function filterAccountDomain(trades,mode,selected,accountBrokers={}){
  const domain=(trades||[]).filter(t=>mode==='backtesting'?t.domain==='backtesting':t.domain!=='backtesting');
  if(selected.includes(NO_ACCOUNTS))return [];
  return selected.length?domain.filter(t=>selected.includes(getTradeAccountKey(t,accountBrokers))):domain.filter(t=>t.tradovateSource!=='csv-test');
}
function filterReplayAccounts(accounts,selected){
  return (accounts||[]).filter(a=>!selected.includes(NO_ACCOUNTS)&&(!selected.length||selected.includes(a.key)));
}
// Keep independent practice histories and historical-date backtests separate.
function splitReplayAccounts(accounts){
  const practice=[],backtests=[];
  for(const account of accounts||[])(account.mode==='practice'?practice:backtests).push(account);
  return {practice,backtests};
}
function analyticsPage(page){return page==='dashboard'||page==='analytics';}
function tradingPage(page){return ['trades','premarket','syncer','tradezella'].includes(page);}
module.exports={splitReplayAccounts,replayKey,emptyReplay,filterAccountDomain,filterReplayAccounts,analyticsPage,tradingPage};
