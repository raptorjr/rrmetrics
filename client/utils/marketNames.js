// Presentation only: retain exact provider delivery IDs as select values.
const {marketRoot}=require('./marketPriceFormat');
const {friendlyContract}=require('./liveTradeHistory');
const names=Object.freeze({
 MGC:'Micro Gold',GC:'Gold',MNQ:'Micro Nasdaq',NQ:'E-mini Nasdaq',
 MES:'Micro S&P 500',ES:'E-mini S&P 500',EP:'E-mini S&P 500',ENQ:'E-mini Nasdaq',
 RTY:'E-mini Russell',M2K:'Micro Russell',YM:'Mini Dow',MYM:'Micro Dow',NKD:'Nikkei',
 MBT:'Micro Bitcoin',GMET:'Micro Ether',SIL:'Micro Silver',MHG:'Micro Copper',
 EU6:'Euro',M6E:'Micro Euro',BP6:'British Pound',M6B:'Micro British Pound',DA6:'Australian Dollar',M6A:'Micro Australian Dollar',CA6:'Canadian Dollar',JY6:'Japanese Yen',SF6:'Swiss Franc',
});
function marketOptionLabel(contract){
 const id=contract.contract_id,root=marketRoot(id),ticker=friendlyContract(id);
 const description=root&&Object.hasOwn(names,root)?names[root]:null;
 if(description)return ticker+' · '+description;
 // No invented description for unfamiliar instruments. Preserve the exact
 // delivery ticker and include a distinct provider name when available.
 const providerName=typeof contract.name==='string'?contract.name.trim():'';
 return providerName&&providerName!==ticker&&providerName!==root?ticker+' · '+providerName:ticker;
}
module.exports={marketOptionLabel};
