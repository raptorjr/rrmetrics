// Presentation only: retain exact provider delivery IDs as select values.
const {marketRoot}=require('./marketPriceFormat');
const {friendlyContract}=require('./liveTradeHistory');
const names=Object.freeze({
 MGC:'Micro Gold',GC:'Gold',SIL:'Micro Silver',SI:'Silver',MHG:'Micro Copper',HG:'Copper',PL:'Platinum',
 MNQ:'Micro Nasdaq',NQ:'E-mini Nasdaq',MES:'Micro S&P 500',ES:'E-mini S&P 500',
 M2K:'Micro Russell',RTY:'E-mini Russell',MYM:'Micro Dow',YM:'Mini Dow',NKD:'Nikkei',
 MBT:'Micro Bitcoin',MET:'Micro Ether',
 MCL:'Micro Crude Oil',QM:'E-mini Crude Oil',CL:'Crude Oil',MNG:'Micro Natural Gas',QG:'E-mini Natural Gas',NG:'Natural Gas',RB:'Gasoline',HO:'Heating Oil',
 '6E':'Euro',E7:'E-mini Euro',M6E:'Micro Euro','6B':'British Pound',M6B:'Micro British Pound','6A':'Australian Dollar',M6A:'Micro Australian Dollar',
 '6C':'Canadian Dollar','6J':'Japanese Yen','6S':'Swiss Franc','6M':'Mexican Peso','6N':'New Zealand Dollar',
 ZT:'2-Year Note',ZF:'5-Year Note',ZN:'10-Year Note',TN:'Ultra 10-Year Note',ZB:'30-Year Bond',UB:'Ultra Bond',
 ZC:'Corn',ZW:'Wheat',ZS:'Soybeans',ZM:'Soybean Meal',ZL:'Soybean Oil',HE:'Lean Hogs',LE:'Live Cattle',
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
