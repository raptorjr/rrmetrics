// Providers with their own CSV import. Several can share one report format, but
// each is an independent provider to the user: own setting, row, icon and accounts.
const {TRADOVATE_HEADERS,TRADOVATE_MAPPING}=require('./tradovateCsvAdapter');
const REPORTS={
 tradovate:{name:'Tradovate',file:'Performance or Position History report',currency:'USD',headers:TRADOVATE_HEADERS,mapping:TRADOVATE_MAPPING},
};
const provider=(key,label,image,report='tradovate')=>({key,label,icon:'/assets/img/'+image,report});
// Alpha Futures left Tradovate in July 2026 and NinjaTrader has its own export.
const CSV_PROVIDERS=[
 provider('apex_trader_funding','Apex Trader Funding','apex.png'),
 provider('blue_guardian','Blue Guardian Futures','blueguardian.png'),
 provider('fundednext_futures','FundedNext Futures','fundednext.png'),
 provider('lucid_trading','Lucid Trading','lucidtrading.png'),
 provider('my_funded_futures','My Funded Futures','myfundedfutures.png'),
 provider('top_one_futures','Top One Futures','toponefutures.png'),
 provider('tradeify','Tradeify','tradeify.png'),
 provider('tradovate','Tradovate','tradovate.png'),
];
const csvProvider=key=>CSV_PROVIDERS.find(p=>p.key===key)??null;
const isReportFormat=definition=>Object.values(REPORTS).some(r=>JSON.stringify([...r.headers].sort())===JSON.stringify([...(definition?.headers??[])].sort()));
// These reports use standard futures symbols (MESZ6). A new contract month has
// the same costs, so reuse a rate when every saved month of that market agrees.
const futuresRoot=symbol=>String(symbol).match(/^(.+?)[FGHJKMNQUVXZ]\d{1,2}$/)?.[1]??null;
function contractRates(rates,markets){
 const result={...rates};
 for(const market of markets){
  const root=futuresRoot(market);
  if(!root||Object.keys(rates[market]??{}).length)continue;
  const known=Object.entries(rates).filter(([other,value])=>futuresRoot(other)===root&&Object.keys(value).length).map(([,value])=>value);
  if(known.length&&known.every(v=>JSON.stringify(v)===JSON.stringify(known[0])))result[market]={...known[0]};
 }
 return result;
}
module.exports={CSV_PROVIDERS,REPORTS,csvProvider,isReportFormat,contractRates};
