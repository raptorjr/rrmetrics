const React=require('react');
const {marketRateKeys}=require('../../utils/genericCsvPreview');
const InfoTooltip=require('../shared/InfoTooltip');

function setMarketRate(rates,market,key,value){
 return {...rates,[market]:{...(Object.hasOwn(rates,market)?rates[market]:{}),[key]:value}};
}
// Account settings and the mapping wizard share the same explicitly labelled
// rate inputs, without coupling either to the Topstep cost calculation.
function GenericCsvMarketRates({mapping,markets,rates,onChange,currency,disabled=false}){
 const keys=marketRateKeys(mapping);
 if(!keys.length)return null;
 return <section className="rounded-xl border border-border p-3 space-y-2" aria-label="Market trading costs">
  <div className="flex items-center gap-2"><h3 className="font-semibold">Market trading costs</h3><InfoTooltip label="About market rates" text="Rates are round-trip charges per completed contract/unit in the account currency. RR multiplies the rate by absolute trade quantity. Only explicitly mapped market-rate components use these values; reported CSV costs are not overwritten. Use exact source instrument symbols. Blank means review, not zero. Changes never rewrite saved trades."/></div>
  <p className="text-xs text-text-secondary">Round-trip per contract/unit{currency?' · '+currency:''}. Enter 0 for an explicitly zero cost.</p>
  {markets.length===0&&<p className="text-xs text-text-secondary">Choose an instrument mapping or import a file to discover markets.</p>}
  {markets.length>500&&<p className="text-xs text-warning">More than 500 markets. Split the export or use reported cost columns.</p>}
  {markets.length>0&&<div className="max-h-72 overflow-auto"><table className="w-full text-xs text-left"><thead className="sticky top-0 bg-bg-surface"><tr><th scope="col" className="p-2">Instrument</th>{keys.map(key=><th scope="col" className="p-2" key={key}>{key==='fees'?'Fees':'Commissions'}</th>)}</tr></thead><tbody className="divide-y divide-border">
   {markets.slice(0,500).map(market=><tr key={market}><th scope="row" className="p-2 font-medium break-all">{market}</th>{keys.map(key=><td key={key} className="p-1 min-w-0"><input aria-label={market+' '+key+' round-trip rate'} inputMode="decimal" maxLength={100} disabled={disabled} className="w-full min-w-0 rounded-lg border border-border bg-bg-input px-2 py-2 text-sm" placeholder="Requires review" value={(Object.hasOwn(rates,market)?rates[market][key]:undefined)??''} onChange={e=>onChange(market,key,e.target.value)}/></td>)}</tr>)}
  </tbody></table></div>}
 </section>;
}
module.exports={GenericCsvMarketRates,setMarketRate};
