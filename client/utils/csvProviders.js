// Providers with their own CSV import. Several can share one report format, but
// each is an independent provider to the user: own setting, row, icon and accounts.
const {TRADOVATE_HEADERS,TRADOVATE_MAPPING,convertTradovate}=require('./tradovateCsvAdapter');
const {NINJATRADER_HEADERS,NINJATRADER_MAPPING,convertNinjaTrader}=require('./ninjatraderCsvAdapter');
const REPORTS={
 tradovate:{name:'Tradovate',file:'Performance or Position History report',currency:'USD',decimal:'auto',headers:TRADOVATE_HEADERS,mapping:TRADOVATE_MAPPING,convert:convertTradovate,
  zone:'The file does not say which time zone its times use. Compare one trade with Tradovate to be sure.',
  steps:'In Tradovate, open Reports (or the account settings), choose Performance and the dates, then download the CSV. The report has no fees, so RR asks for your costs per contract.'},
 ninjatrader:{name:'NinjaTrader',file:'Trades export from Trade Performance',currency:'USD',decimal:'dot',headers:NINJATRADER_HEADERS,mapping:NINJATRADER_MAPPING,convert:convertNinjaTrader,
  zone:'NinjaTrader uses the time zone under Tools → Settings → General. Unless you changed it, that is the time zone of your computer.',
  steps:'In NinjaTrader 8, open New → Trade Performance, select one account and the dates, and click Generate. Set Display to Trades and the unit to Currency, then right-click the list and choose Export as CSV. Costs are read from the file.'},
};
const provider=(key,label,image,reports)=>({key,label,icon:'/assets/img/'+image,reports});
// Prop firms on Tradovate are also traded from NinjaTrader, so either export can
// hold the account. Each account keeps the kind of report it started with.
const BOTH=['tradovate','ninjatrader'];
// Alpha Futures left Tradovate and NinjaTrader in July 2026.
const CSV_PROVIDERS=[
 provider('apex_trader_funding','Apex Trader Funding','apex.png',BOTH),
 provider('blue_guardian','Blue Guardian Futures','blueguardian.png',BOTH),
 provider('fundednext_futures','FundedNext Futures','fundednext.png',BOTH),
 provider('lucid_trading','Lucid Trading','lucidtrading.png',BOTH),
 provider('my_funded_futures','My Funded Futures','myfundedfutures.png',BOTH),
 provider('ninjatrader','NinjaTrader','ninjatrader.jpeg',['ninjatrader','tradovate']),
 provider('top_one_futures','Top One Futures','toponefutures.png',BOTH),
 provider('tradeify','Tradeify','tradeify.png',BOTH),
 provider('tradovate','Tradovate','tradovate.png',['tradovate']),
];
const csvProvider=key=>CSV_PROVIDERS.find(p=>p.key===key)??null;
const sameHeaders=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
// Which known report a saved format belongs to, or null for a user's own mapping.
const reportOf=definition=>Object.keys(REPORTS).find(key=>sameHeaders(REPORTS[key].headers,definition?.headers??[]))??null;
const isReportFormat=definition=>reportOf(definition)!==null;
const expectedFiles=p=>p.reports.map(key=>REPORTS[key].name+' '+REPORTS[key].file).join(' or a ');
function convertReport(table){
 for(const report of Object.values(REPORTS)){const converted=report.convert(table);if(converted.report)return converted;}
 return table;
}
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
module.exports={CSV_PROVIDERS,REPORTS,csvProvider,reportOf,isReportFormat,expectedFiles,convertReport,contractRates};
